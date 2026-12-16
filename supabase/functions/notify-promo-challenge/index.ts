import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { T, asLang, fill, type Lang } from './texts.ts';
import { fetchAll, sendExpo, forgetDeadTokens, unreadCounts, pushBlocked } from './push.ts';

// Le défi des promos, le dimanche soir (11/12/2026, phase 53). Demande de Yllan : « il faut le rendez-vous ».
// Le dimanche à 19 h (heure de Paris), chaque membre d'un défi en cours reçoit la place de sa promo, juste avant la
// fin de la semaine, et ce qu'il manque pour passer devant celle d'au-dessus :
//   « Défi BDS ENSEA » / « Ta promo est 2e de la semaine 2. Encore 3 séances avant minuit pour passer devant ENSEA 2A. »
// La dernière semaine du défi, c'est le classement général (celui qui désigne le gagnant) :
//   « Dernier soir du défi : ta promo est 2e au général. Encore 4 séances avant minuit pour passer devant ENSEA 3A. »
// La toucher ouvre le classement (data.type = promo_challenge).
//
// Les chiffres viennent de la base (challenge_push_list, qui appelle challenge_board_for) : exactement ceux que la
// personne lit en ouvrant le classement. Le classement (moyenne par membre, places partagées, « encore n séances »)
// est celui de l'app, recopié de src/lib/challenge.ts (rankGroups, toPass) : les deux se changent ensemble.
// Une seule promesse tenable : « encore n séances » n'est écrit que si les membres de la promo qui n'ont pas encore
// posté aujourd'hui sont au moins n (chacun ne peut plus ajouter qu'une séance ce soir). Sinon : « Lundi, tout repart
// à zéro. » (ou « Le résultat tombe à minuit. » le dernier soir).
//
// Qui reçoit : les membres d'un groupe rangé dans un défi en cours, qui ont les notifications sur leur téléphone et
// n'ont pas coupé les encouragements (users.notif_encouragement). Une fois par semaine du défi (encouragement_log,
// kind promo_week, ref promo:<défi>:w<semaine>). Un envoi raté est retenté au passage suivant de la tâche.
//
// Passage : tâche reiz-defi-promos, toutes les 10 minutes le dimanche de 17 h à 18 h 50 UTC (phase 53). La fonction
// ne fait rien en dehors du dimanche 19 h 00 à 19 h 40 à Paris, sans même lire la base.
//
// Essai sans rien envoyer ni écrire : ?dry=1 (avec ?at=2027-01-17T18:05:00Z pour se placer à un autre moment). La
// réponse dit ce que chacun recevrait, et pour les autres pourquoi rien. ?only=pseudo pour une seule personne.
// Essai réel sur un seul téléphone, n'importe quel jour : ?only=pseudo&force=1 (non noté au journal).

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SERVICE_KEY')!);

/** Dimanche 19 h, heure de Paris : il reste la soirée pour une dernière séance. */
const SEND_FROM = 19 * 60;
/** Fenêtre d'envoi en minutes : quatre passages de la tâche. */
const SEND_FOR = 40;
const KIND = 'promo_week';
const DAY = 24 * 60 * 60 * 1000;

type Group = { id: string; name: string; members: number; week: number; total: number; today: number };
export type Board = {
  challenge: string; state: string; name: string; weeks: number; week: number;
  my_group: string; my_today: boolean; groups: Group[];
};
type Ranked = Group & { value: number; avg: number; rank: number; mine: boolean };

/** Jour de la semaine (1 lundi ... 7 dimanche) et minutes depuis minuit, à Paris. */
function paris(at: Date) {
  const wall = new Date(at.toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  const d = wall.getDay();
  return { dow: d === 0 ? 7 : d, minutes: wall.getHours() * 60 + wall.getMinutes() };
}

/** Comme rankGroups dans src/lib/challenge.ts : moyenne par membre, deux promos à égalité partagent la place. */
export function rankGroups(b: Board, by: 'week' | 'total'): Ranked[] {
  const rows = b.groups.map(g => {
    const value = Number(g[by]) || 0;
    const members = Number(g.members) || 0;
    return { ...g, members, today: Number(g.today) || 0, value, avg: members > 0 ? value / members : 0, mine: g.id === b.my_group, rank: 0 };
  });
  rows.sort((a, c) => c.avg - a.avg || c.value - a.value || a.name.localeCompare(c.name));
  rows.forEach((r, i) => { r.rank = i > 0 && r.avg === rows[i - 1].avg ? rows[i - 1].rank : i + 1; });
  return rows;
}

/** Comme toPass dans src/lib/challenge.ts : ce qu'il manque pour passer devant la promo juste au-dessus. */
export function toPass(rows: Ranked[]): { need: number; ahead: Ranked } | null {
  const me = rows.find(r => r.mine);
  if (!me || me.rank === 1 || me.members === 0) return null;
  const ahead = [...rows].reverse().find(r => r.avg > me.avg);
  if (!ahead || ahead.members === 0) return null;
  const need = Math.floor((ahead.value * me.members) / ahead.members) - me.value + 1;
  return { need: Math.max(1, need), ahead };
}

/** 2e (français), 2nd (anglais), 2.ª (espagnol, « la promoción »), 2 (hébreu : « במקום 2 »). */
function ordinal(l: Lang, n: number): string {
  if (l === 'fr') return n === 1 ? '1re' : `${n}e`;
  if (l === 'es') return `${n}.ª`;
  if (l === 'he') return String(n);
  let rule = 'other';
  try { rule = new Intl.PluralRules('en', { type: 'ordinal' }).select(n); } catch { /* « th » partout */ }
  return `${n}${({ one: 'st', two: 'nd', few: 'rd' } as Record<string, string>)[rule] ?? 'th'}`;
}

/** Le texte, dans la langue de la personne. null : sa promo n'est pas dans le classement (rien de sûr à dire). */
export function promoText(l: Lang, b: Board): { title: string; body: string } | null {
  const t = T[l];
  const last = b.week >= b.weeks;
  const rows = rankGroups(b, last ? 'total' : 'week');
  const me = rows.find(r => r.mine);
  if (!me || me.members === 0) return null;
  const tied = rows.filter(r => r.rank === me.rank).length > 1;
  // Membres de ma promo qui peuvent encore ajouter une séance ce soir.
  const room = Math.max(0, me.members - me.today);
  const parts: string[] = [];
  if (rows.every(r => r.value === 0)) {
    parts.push(t.promoNobody);
  } else if (me.rank === 1) {
    parts.push(fill(last ? (tied ? t.promoEndTied : t.promoEndFirst) : (tied ? t.promoWeekTied : t.promoWeekFirst), { week: b.week }));
    parts.push(b.my_today ? t.promoHold : t.promoYourTurn);
  } else {
    parts.push(fill(last ? t.promoEndRank : t.promoWeekRank, { rank: ordinal(l, me.rank), week: b.week }));
    const pass = toPass(rows);
    if (pass && pass.need <= room) parts.push(fill(pass.need === 1 ? t.promoPassOne : t.promoPass, { n: pass.need, ahead: pass.ahead.name }));
    else parts.push(last ? t.promoFinal : t.promoReset);
  }
  return { title: fill(t.promoTitle, { name: b.name }), body: parts.join(' ') };
}

Deno.serve(async (req) => {
  // Secret absent du projet : on refuse aussi (une fonction qui envoie des notifications ne reste jamais ouverte).
  const expected = Deno.env.get('CRON_SECRET');
  if (!expected || req.headers.get('x-cron-secret') !== expected) return new Response('Unauthorized', { status: 401 });
  const url = new URL(req.url);
  const dry = url.searchParams.get('dry') === '1';
  const only = url.searchParams.get('only');
  const at = dry ? url.searchParams.get('at') : null;
  // Jamais sans `only` : forcer l'envoi à tout le monde un mardi serait une erreur.
  const force = !dry && !!only && url.searchParams.get('force') === '1';
  const now = at ? new Date(at) : new Date();
  if (Number.isNaN(now.getTime())) return new Response('Paramètre at illisible', { status: 400 });

  const P = paris(now);
  const due = P.dow === 7 && P.minutes >= SEND_FROM && P.minutes < SEND_FROM + SEND_FOR;
  if (!dry && !force && !due) return new Response("Défi : pas l'heure");

  const { data, error } = await supabase.rpc('challenge_push_list', { p_at: now.toISOString() });
  if (error) {
    console.error('challenge_push_list', error.message);
    return new Response(`Lecture impossible, rien n'est parti. ${error.message}`, { status: 500 });
  }
  const list = (Array.isArray(data) ? data : []) as { user_id: string; board: Board }[];
  if (list.length === 0) return new Response(dry ? '[]' : 'Défi : aucun défi en cours', dry ? { headers: { 'Content-Type': 'application/json' } } : undefined);

  // Les comptes des membres, et ce qui est déjà parti cette semaine.
  // deno-lint-ignore no-explicit-any
  let users: any[] = [], logRows: any[];
  try {
    const ids = [...new Set(list.map(x => x.user_id))];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      users.push(...await fetchAll('users', (a, b) => supabase.from('users').select('id, full_name, username, push_token, language, notif_encouragement', { count: 'exact' }).in('id', chunk).order('id').range(a, b)));
    }
    logRows = await fetchAll('encouragement_log', (a, b) => supabase.from('encouragement_log').select('user_id, ref', { count: 'exact' }).eq('kind', KIND).gte('sent_at', new Date(now.getTime() - 8 * DAY).toISOString()).order('id').range(a, b));
  } catch (e) {
    console.error('lecture impossible', e);
    return new Response(`Lecture impossible, rien n'est parti. ${e instanceof Error ? e.message : e}`, { status: 500 });
  }
  if (only) users = users.filter(u => u.username === only);
  const userOf = new Map(users.map(u => [u.id, u]));
  const sentRefs = new Set(logRows.map(l => `${l.user_id}|${l.ref}`));
  const refOf = (b: Board) => `promo:${b.challenge}:w${b.week}`;
  const first = (name?: string | null) => (name || '').trim().split(' ')[0] || '';

  if (dry) {
    // Jamais de jeton dans la réponse : qui recevrait quoi, et pour les autres la raison.
    const out = list.filter(x => userOf.has(x.user_id)).map(x => {
      const u = userOf.get(x.user_id);
      const msg = promoText(asLang(u.language), x.board);
      const mine = x.board.groups.find(g => g.id === x.board.my_group);
      const why = !msg ? 'sa promo est vide'
        : !u.push_token ? 'pas de notifications sur son téléphone'
          : u.notif_encouragement === false ? 'encouragements coupés dans ses réglages'
            : sentRefs.has(`${u.id}|${refOf(x.board)}`) ? 'déjà reçue cette semaine'
              : null;
      return {
        user: first(u.full_name) || u.username, pseudo: u.username, promo: mine?.name ?? null,
        semaine: `${x.board.week} / ${x.board.weeks}`, recoit: !why, pourquoi_non: why,
        title: msg?.title ?? null, body: msg?.body ?? null,
      };
    });
    return new Response(JSON.stringify(out, null, 2), { headers: { 'Content-Type': 'application/json' } });
  }

  type Msg = { userId: string; to: string; ref: string; title: string; body: string };
  const msgs: Msg[] = [];
  for (const x of list) {
    const u = userOf.get(x.user_id);
    if (!u || !u.push_token || u.notif_encouragement === false) continue;
    const ref = refOf(x.board);
    if (!force && sentRefs.has(`${u.id}|${ref}`)) continue;
    const msg = promoText(asLang(u.language), x.board);
    if (!msg) continue;
    msgs.push({ userId: u.id, to: u.push_token, ref, ...msg });
  }
  // Réglages du membre (phase 59) : pause ou famille coupée, pas de sonnerie.
  { const blocked = await pushBlocked(supabase, msgs.map(m => m.userId), 'challenges');
    for (let i = msgs.length - 1; i >= 0; i--) if (blocked.has(msgs[i].userId)) msgs.splice(i, 1); }
  if (msgs.length === 0) return new Response('Défi : rien à envoyer');

  // Pour la pastille de l'icône : les notifications non lues, plus celle-ci.
  const unread = await unreadCounts(supabase, msgs.map(m => m.userId));
  const results = await sendExpo(msgs.map(m => ({ to: m.to, title: m.title, body: m.body, sound: 'default', badge: (unread.get(m.userId) || 0) + 1, data: { type: 'promo_challenge' } })));
  // Seuls les envois vraiment partis sont notés : un échec sera retenté au passage suivant. Un jeton mort est effacé.
  const sent = msgs.filter((_, i) => results[i]?.ok);
  await forgetDeadTokens(supabase, msgs.filter((_, i) => results[i]?.dead).map(m => m.to));
  if (sent.length > 0 && !force) {
    const { error: logError } = await supabase.from('encouragement_log').insert(sent.map(m => ({ user_id: m.userId, kind: KIND, ref: m.ref })));
    if (logError) console.error('journal du défi', logError.message);
  }
  const lost = msgs.length - sent.length;
  return new Response(`Défi envoyé à ${sent.length}${lost > 0 ? `, ${lost} non partis` : ''}`);
});
