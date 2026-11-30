import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Balai du stockage (30/11/2026).
//
// Pourquoi : jusqu'au 30/11/2026, supprimer un post ou un objectif laissait sa photo ou sa vidéo dans le bucket
// « updates » pour toujours (36 fichiers, 92 Mo ce jour-là). L'app efface maintenant elle-même ses fichiers, mais un
// téléphone qui perd le réseau au mauvais moment, une vidéo préparée puis abandonnée, ou une suppression de compte
// interrompue peuvent encore en laisser. Ce balai passe une fois par semaine et efface ce qui ne sert plus à rien.
//
// La règle (écrite dans la fonction SQL public.storage_orphans, voir supabase/phase43-balai-stockage.sql) :
//   - un fichier est « orphelin » si aucun post (updates.photo_url) ni aucun profil (users.avatar_url) ne le cite ;
//   - jamais un fichier de moins de 24 heures : une vidéo est envoyée en avance, avant que son post existe ;
//   - jamais une photo de profil (avatars/<id>.jpg) tant que son propriétaire existe.
//
// Les sécurités :
//   - le secret des tâches planifiées est OBLIGATOIRE (dans les autres fonctions il est facultatif) : celle-ci efface ;
//   - sans « apply »: true dans le corps de la requête, elle ne supprime rien et répond seulement ce qu'elle ferait ;
//   - juste avant d'effacer un fichier, elle redemande aux tables s'il est toujours inutilisé (deuxième contrôle,
//     indépendant de la liste SQL). Au moindre doute ou à la moindre erreur, le fichier est gardé ;
//   - passage automatique : au-delà de MAX_AUTO fichiers d'un coup, elle ne supprime rien et le signale. Tant de
//     fichiers orphelins en une semaine serait le signe d'un problème, à regarder à la main ;
//   - l'effacement passe par l'API du stockage (Supabase interdit de toucher à la table storage.objects).
//
// Corps de la requête (JSON) :
//   {}                                  simulation : la liste de ce qui serait effacé
//   { "apply": true }                   efface tous les orphelins (le passage de chaque semaine)
//   { "apply": true, "paths": [...] }   efface uniquement ces fichiers-là, s'ils sont toujours orphelins

const BUCKET = 'updates';
const MAX_AUTO = 50;
const BATCH = 20;

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SERVICE_KEY')!);

type Orphan = { path: string; size_bytes: number | null; created_at: string };
type Note = { path: string; raison: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const likeSafe = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Deuxième contrôle, juste avant d'effacer : le fichier est-il encore utilisé ? Renvoie la raison de le garder, ou
 * null s'il peut partir. La recherche est large exprès (« la valeur contient ce chemin ») : elle couvre le chemin
 * simple comme les anciennes adresses complètes. Une erreur de lecture = on garde.
 */
async function reasonToKeep(path: string): Promise<string | null> {
  const pattern = `%${likeSafe(path)}%`;

  const posts = await admin.from('updates').select('id', { count: 'exact', head: true }).like('photo_url', pattern);
  if (posts.error || posts.count === null) return 'vérification impossible (posts)';
  if (posts.count > 0) return 'utilisé par un post';

  const avatars = await admin.from('users').select('id', { count: 'exact', head: true }).like('avatar_url', pattern);
  if (avatars.error || avatars.count === null) return 'vérification impossible (profils)';
  if (avatars.count > 0) return 'utilisé comme photo de profil';

  if (path.startsWith('avatars/')) {
    const uid = path.slice('avatars/'.length).replace(/\.[^.]*$/, '');
    if (UUID.test(uid)) {
      const owner = await admin.from('users').select('id', { count: 'exact', head: true }).eq('id', uid);
      if (owner.error || owner.count === null) return 'vérification impossible (propriétaire)';
      if (owner.count > 0) return 'son propriétaire existe encore';
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  const expected = Deno.env.get('CRON_SECRET');
  if (!expected || req.headers.get('x-cron-secret') !== expected) {
    return new Response('Unauthorized', { status: 401 });
  }

  let body: { apply?: unknown; paths?: unknown } = {};
  try { body = (await req.json()) ?? {}; } catch { body = {}; }
  const apply = body.apply === true;
  const only = Array.isArray(body.paths)
    ? [...new Set(body.paths.filter((p): p is string => typeof p === 'string' && p.length > 0))]
    : null;

  // 1. Les candidats, calculés dans la base (même règle que l'audit du 30/11/2026).
  const { data, error } = await admin.rpc('storage_orphans');
  if (error) return json({ ok: false, erreur: `liste des orphelins : ${error.message}` }, 500);
  const candidates = (data ?? []) as Orphan[];

  // 2. Liste imposée (nettoyage validé à la main) ou passage automatique avec son plafond.
  let targets = candidates;
  const refused: Note[] = [];
  if (only) {
    const byPath = new Map(candidates.map((c) => [c.path, c]));
    targets = [];
    for (const p of only) {
      const c = byPath.get(p);
      if (c) targets.push(c);
      else refused.push({ path: p, raison: "pas orphelin, trop récent ou introuvable" });
    }
  } else if (candidates.length > MAX_AUTO) {
    console.log(`storage-cleanup: ${candidates.length} orphelins, plafond ${MAX_AUTO} dépassé, rien supprimé`);
    return json({
      ok: false,
      applique: false,
      erreur: `${candidates.length} fichiers orphelins d'un coup (plafond ${MAX_AUTO}) : rien supprimé, à vérifier à la main`,
      candidats: candidates,
    }, 409);
  }

  // 3. Par petits lots : deuxième contrôle fichier par fichier, puis effacement par l'API du stockage.
  const done: Orphan[] = [];
  const kept: Note[] = [];
  const failed: Note[] = [];
  for (let i = 0; i < targets.length; i += BATCH) {
    const batch = targets.slice(i, i + BATCH);
    const reasons = await Promise.all(batch.map((f) => reasonToKeep(f.path).catch(() => 'vérification impossible')));
    const clear: Orphan[] = [];
    batch.forEach((f, k) => { if (reasons[k]) kept.push({ path: f.path, raison: reasons[k]! }); else clear.push(f); });
    if (clear.length === 0) continue;
    if (!apply) { done.push(...clear); continue; }

    const { data: removed, error: rmError } = await admin.storage.from(BUCKET).remove(clear.map((f) => f.path));
    if (rmError) {
      failed.push(...clear.map((f) => ({ path: f.path, raison: rmError.message })));
      continue;
    }
    const gone = new Set((removed ?? []).map((r: { name: string }) => r.name));
    clear.forEach((f) => {
      if (gone.has(f.path)) done.push(f);
      else failed.push({ path: f.path, raison: "le stockage n'a pas confirmé l'effacement" });
    });
  }

  const bytes = done.reduce((sum, f) => sum + (f.size_bytes ?? 0), 0);
  console.log(`storage-cleanup: ${apply ? 'effacés' : 'simulation'} ${done.length} fichiers, ${bytes} octets, ` +
    `${kept.length} gardés, ${failed.length} échecs, ${refused.length} refusés`);

  return json({
    ok: failed.length === 0,
    applique: apply,
    orphelins_trouves: candidates.length,
    [apply ? 'supprimes' : 'a_supprimer']: done.map((f) => f.path),
    nombre: done.length,
    octets: bytes,
    gardes: kept,
    echecs: failed,
    refuses: refused,
  });
});
