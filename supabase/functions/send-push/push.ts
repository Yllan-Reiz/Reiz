// COPIE de supabase/functions/_shared/push.ts : ne pas modifier ici (node supabase/functions/sync-push.mjs).
// Outils communs des fonctions de notifications (audit du 30/11/2026).
//   sendExpo         envoie vers Expo ET lit sa réponse : avant, un échec comptait comme envoyé
//   forgetDeadTokens oublie les jetons qu'Expo déclare morts (app supprimée, notifications coupées)
//   unreadCounts     le chiffre de la pastille, compté par la base pour ceux qui reçoivent quelque chose
//   fetchAll         lit une table en entier, par pages (Supabase coupe une lecture à 1000 lignes)
// Ce fichier est la SOURCE. Chaque fonction en garde une copie (./push.ts), parce que le déploiement d'une fonction
// n'emporte que son propre dossier. Après une modification : node supabase/functions/sync-push.mjs

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepte 100 messages par appel. */
const EXPO_BATCH = 100;
const PAGE = 1000;

export type PushMessage = { to: string; title: string; body: string; sound?: string; badge?: number; data?: Record<string, unknown> };
/** Le sort d'un message. ok : accepté par Expo. dead : jeton mort, à oublier. Sinon : échec, `error` dit pourquoi. */
export type PushOutcome = { ok: boolean; dead: boolean; error: string | null };

/**
 * Envoie les messages à Expo et rend le sort de chacun, dans le même ordre. Ne lève jamais d'erreur : une panne
 * d'Expo ou du réseau donne des échecs, que l'appelant peut réessayer plus tard.
 * Réponse d'Expo (vérifiée le 30/11/2026) : { data: [{ status: 'ok' } | { status: 'error', details: { error } }] },
 * un ticket par message dans l'ordre d'envoi ; requête refusée en bloc : { errors: [{ code, message }] }.
 */
export async function sendExpo(messages: PushMessage[]): Promise<PushOutcome[]> {
  const out: PushOutcome[] = [];
  for (let i = 0; i < messages.length; i += EXPO_BATCH) {
    const batch = messages.slice(i, i + EXPO_BATCH);
    const failAll = (error: string) => batch.forEach(() => out.push({ ok: false, dead: false, error }));
    try {
      const res = await fetch(EXPO_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
        // Sans réponse au bout de 20 secondes, on compte un échec plutôt que de bloquer toute la fonction.
        signal: AbortSignal.timeout(20000),
      });
      // deno-lint-ignore no-explicit-any
      const json: any = await res.json().catch(() => null);
      const tickets = Array.isArray(json?.data) ? json.data : null;
      if (!res.ok || !tickets) {
        const why = json?.errors?.[0]?.message || json?.errors?.[0]?.code || `HTTP ${res.status}`;
        console.error('Expo a refusé la requête', why);
        failAll(String(why));
        continue;
      }
      batch.forEach((_, k) => {
        const ticket = tickets[k];
        if (ticket?.status === 'ok') { out.push({ ok: true, dead: false, error: null }); return; }
        const code = String(ticket?.details?.error || ticket?.message || 'ticket manquant');
        if (code !== 'DeviceNotRegistered') console.error('Expo a refusé un message', code);
        out.push({ ok: false, dead: code === 'DeviceNotRegistered', error: code });
      });
    } catch (e) {
      console.error('Expo injoignable', e);
      failAll(`réseau : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

/**
 * Oublie des jetons morts. On cherche par la valeur du jeton, pas par la personne : si son téléphone vient
 * d'enregistrer un nouveau jeton, il n'est pas touché. L'app en range un neuf à sa prochaine ouverture (syncPushToken).
 */
// deno-lint-ignore no-explicit-any
export async function forgetDeadTokens(supabase: any, tokens: string[]): Promise<void> {
  for (const token of new Set(tokens.filter(Boolean))) {
    const { error } = await supabase.from('users').update({ push_token: null }).eq('push_token', token);
    if (error) console.error('jeton mort non effacé', error.message);
  }
}

/**
 * Notifications non lues de chacun, pour la pastille de l'icône. Compté par la base, personne par personne : lire la
 * table entière s'arrêtait à 1000 lignes (1498 non lues le 30/11/2026), la pastille était donc fausse.
 * Un compte qui échoue donne 0 : une pastille approximative vaut mieux qu'une notification perdue.
 */
// deno-lint-ignore no-explicit-any
export async function unreadCounts(supabase: any, userIds: string[]): Promise<Map<string, number>> {
  const pairs = await Promise.all([...new Set(userIds)].map(async (id): Promise<[string, number]> => {
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', id).is('read_at', null);
    if (error) console.error('pastille', error.message);
    return [id, count || 0];
  }));
  return new Map(pairs);
}

type Page<Row> ={ data: Row[] | null; error: { message: string } | null; count?: number | null };

/**
 * Lit TOUTES les lignes d'une requête, par pages. `page(from, to)` rend la requête bornée par .range(from, to), avec
 * select(colonnes, { count: 'exact' }) pour connaître le total et un .order() sur une colonne unique (sans ordre
 * fixe, deux pages pourraient rendre la même ligne et en oublier une autre).
 * Lève une erreur si une page échoue : l'appelant répond 500 plutôt que de travailler sur une table à moitié lue.
 */
// deno-lint-ignore no-explicit-any
export async function fetchAll<Row = any>(what: string, page: (from: number, to: number) => PromiseLike<Page<Row>>): Promise<Row[]> {
  const rows: Row[] = [];
  let total = Infinity;
  while (rows.length < total) {
    const { data, error, count } = await page(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(`${what} : ${error.message}`);
    if (!data || data.length === 0) break;
    rows.push(...data);
    // Sans total annoncé : une page incomplète est la dernière.
    total = typeof count === 'number' ? count : data.length < PAGE ? rows.length : Infinity;
  }
  return rows;
}

// ---- Réglages de notifications du membre (phase 59, 16/12/2026) ----
// Familles réglables dans l'app (Réglages, Notifications). Les « Encouragements » gardent users.notif_encouragement.
export type NotifFamily = 'reactions' | 'posts' | 'friends' | 'reminders' | 'challenges';

/** La famille d'une notification de l'Activité (send-push). null : seule la pause s'applique. */
export function familyOf(type: string): NotifFamily | null {
  if (['reaction', 'comment', 'reply', 'comment_like', 'congrats', 'tag_endorse'].includes(type)) return 'reactions';
  if (['friend_post', 'duo_tag', 'at_gym'].includes(type)) return 'posts';
  if (['friend_request', 'friend_accept', 'friend_joined', 'invite_joined'].includes(type)) return 'friends';
  if (['nudge'].includes(type)) return 'reminders';
  if (['challenge_invite', 'challenge_accept', 'challenge_result'].includes(type)) return 'challenges';
  return null;
}

/**
 * Ceux, parmi `userIds`, qui ne doivent PAS recevoir de notification sonore : notifications en pause, famille coupée,
 * ou (si `actorId`) auteur mis en sourdine. La notification reste dans l'Activité, seule la sonnerie saute.
 * Tables absentes ou illisibles : personne n'est bloqué (mieux vaut une notification de trop qu'une perdue).
 */
// deno-lint-ignore no-explicit-any
export async function pushBlocked(supabase: any, userIds: string[], family: NotifFamily | null, actorId?: string | null): Promise<Set<string>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const out = new Set<string>();
  if (ids.length === 0) return out;
  const now = Date.now();
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const { data, error } = await supabase.from('notif_settings').select('user_id, off, paused_until').in('user_id', chunk);
    if (error) { console.error('réglages de notifications illisibles', error.message); break; }
    // deno-lint-ignore no-explicit-any
    for (const r of (data || []) as any[]) {
      if (r.paused_until && new Date(r.paused_until).getTime() > now) out.add(r.user_id);
      else if (family && Array.isArray(r.off) && r.off.includes(family)) out.add(r.user_id);
    }
  }
  if (actorId && family === 'posts') {
    const { data, error } = await supabase.from('muted_users').select('user_id').eq('muted_id', actorId).in('user_id', ids);
    if (error) console.error('sourdines illisibles', error.message);
    // deno-lint-ignore no-explicit-any
    else (data || []).forEach((r: any) => out.add(r.user_id));
  }
  return out;
}
