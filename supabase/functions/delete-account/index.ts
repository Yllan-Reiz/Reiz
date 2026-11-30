import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Suppression de compte (exigée par l'App Store, guideline 5.1.1).
// L'utilisateur authentifié supprime SON compte : on vérifie son JWT,
// puis on efface ses données avec la clé service role, et enfin le compte auth.
Deno.serve(async (req) => {
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) return new Response('Unauthorized', { status: 401 });

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SERVICE_KEY')!
  );

  // On valide le jeton de l'appelant avec la clé de service : l'utilisateur ne
  // peut supprimer que SON compte, jamais celui d'un autre.
  const { data: { user }, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !user) return new Response('Unauthorized', { status: 401 });

  const uid = user.id;

  // 1. Données applicatives (ordre : enfants avant parents)
  await admin.from('reactions').delete().eq('user_id', uid);
  await admin.from('comments').delete().eq('user_id', uid);
  await admin.from('updates').delete().eq('user_id', uid);
  await admin.from('objectives').delete().eq('user_id', uid);
  await admin.from('friendships').delete().or(`requester_id.eq.${uid},receiver_id.eq.${uid}`);
  await admin.from('blocks').delete().or(`blocker_id.eq.${uid},blocked_id.eq.${uid}`);
  await admin.from('users').delete().eq('id', uid);

  // 2. Fichiers (photos et vidéos des posts + avatar)
  // list() ne rend que 100 noms à la fois : avant l'audit du 30/11/2026, seuls les 100 premiers fichiers étaient
  // effacés. On lit toutes les pages d'abord (effacer pendant la lecture décalerait les pages et en sauterait),
  // puis on efface par lots.
  try {
    const bucket = admin.storage.from('updates');
    const PAGE = 100;
    const names: string[] = [];
    // 500 pages = 50 000 fichiers : un garde-fou contre une boucle sans fin, très au-dessus d'un vrai compte.
    for (let page = 0; page < 500; page++) {
      const { data: files, error } = await bucket.list(uid, { limit: PAGE, offset: page * PAGE, sortBy: { column: 'name', order: 'asc' } });
      if (error) throw error;
      if (!files || files.length === 0) break;
      names.push(...files.map((f) => f.name));
    }
    for (let i = 0; i < names.length; i += PAGE) {
      const { error } = await bucket.remove(names.slice(i, i + PAGE).map((name) => `${uid}/${name}`));
      if (error) console.error('fichiers non effacés', error.message);
    }
    await bucket.remove([`avatars/${uid}.jpg`]);
  } catch (e) {
    // Les fichiers orphelins ne bloquent pas la suppression du compte.
    console.error('fichiers du compte', e);
  }

  // 3. Compte d'authentification
  const { error: delErr } = await admin.auth.admin.deleteUser(uid);
  if (delErr) return new Response(JSON.stringify({ error: delErr.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });

  return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
});
