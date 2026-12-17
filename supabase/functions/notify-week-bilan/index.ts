import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { T, asLang, fill } from './texts.ts';
import { fetchAll, sendExpo, forgetDeadTokens, unreadCounts, pushBlocked } from './push.ts';

// Le bilan du cercle (04/12/2026, « la semaine du cercle », temps 2). Le dimanche à 18 h, à l'heure de chacun, une
// notification dit où en est son cercle : « 7 sur 20 ont validé leur semaine. Jérémy a validé en premier. Il te
// manque 1 séance, tu as jusqu'à minuit. » La toucher ouvre le tableau de la semaine (data.type = circle_week).
//
// Le calcul est celui du tableau de l'app (src/lib/circleWeek.ts, rhythm.ts, weekly.ts), refait ici avec ce que
// CHAQUE membre a le droit de voir, pour que le chiffre de la notification soit celui qu'il lit en l'ouvrant :
//   comptent dans sa semaine : lui, et ses amis qui ont au moins une séance visible sur les 30 derniers jours
//   séances et objectifs d'un ami : publics, « amis », ou « cercle proche » s'il en fait partie ; rien entre comptes bloqués
//   quota de chacun : le plus petit « par semaine » de ses rythmes visibles en cours, 1 sans rythme, au prorata la
//     semaine où un rythme commence ou finit ; une semaine va du lundi au dimanche, à l'heure de celui qui reçoit
//   premier : celui dont la séance qui valide la semaine est la plus ancienne
// Le texte, selon ce qu'il lui reste à faire :
//   semaine validée : « Ta semaine est validée. » (ou « Tu as validé en premier. »)
//   il lui manque une séance et il n'a pas posté aujourd'hui : « Il te manque 1 séance, tu as jusqu'à minuit. »
//   il ne peut plus valider (un jour ne compte qu'une fois) : « Lundi, tout repart à zéro. »
// Rien n'est envoyé à quelqu'un qui n'a aucun ami dans la semaine, ni quand personne n'a validé et que lui-même ne
// peut plus le faire (il n'y aurait rien à lui dire).
//
// Qui reçoit : tant que OPEN_TO_ALL est à false, seulement les comptes de TESTERS. C'est le même interrupteur que
// l'app (FEATURES.circleWeek et CIRCLE_WEEK_TESTERS dans src/lib/features.ts) : on n'annonce pas le bilan à
// quelqu'un qui n'a pas le tableau. Les deux se changent ensemble. L'option Réglages des encouragements
// (users.notif_encouragement) est respectée.
//
// Passage : toutes les 10 minutes le dimanche et le lundi en UTC (tâche reiz-bilan-cercle, phase 48), ce qui couvre
// tous les fuseaux. Part pour ceux dont il est dimanche entre 18 h et 18 h 40, une seule fois par semaine
// (encouragement_log, kind week_bilan, ref bilan:<lundi>). Un envoi raté est retenté au passage suivant.
//
// Essai sans rien envoyer ni écrire : ?dry=1. Il montre ce que chacun recevrait si c'était son dimanche 18 h
// maintenant, y compris ceux qui ne recevraient rien et pourquoi. ?only=pseudo pour une seule personne.
// ?at=2026-12-06T17:05:00Z (avec dry seulement) pour se placer à une autre heure.
// « Il ne manque que toi » (07/12/2026, ?mode=last, tâche reiz-dernier-du-cercle toutes les 10 minutes, tous les jours) :
// quand tous les amis de ta semaine l'ont validée sauf toi, une notification « Il ne manque que toi. Tes 4 amis ont
// validé leur semaine. Une séance et ton cercle est au complet. » Le même calcul que le bilan, vu par toi. Conditions :
//   au moins 2 amis dans ta semaine, tous validés ; toi pas encore, et tu peux encore y arriver (un jour ne compte
//   qu'une fois) ; entre 9 h et 22 h à ton heure ; une seule fois par semaine (encouragement_log, kind last_one,
//   ref last:<lundi>), et pas après le bilan du dimanche (il le dit déjà).
// Ouvert à tous (pas d'interrupteur testeurs) : la toucher ouvre l'écran de publication (data.type = moment), pas le
// tableau de la semaine. L'option Réglages des encouragements est respectée. ?mode=last&dry=1 pour l'essai à blanc.
//
// Essai réel sur un seul téléphone, n'importe quel jour : ?only=pseudo&force=1. Le bilan part pour ce compte seul
// (s'il a le droit de le recevoir), sans attendre dimanche et sans être noté : celui de dimanche partira quand même.

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SERVICE_KEY')!);

/** Même interrupteur que FEATURES.circleWeek dans l'app. À passer à true le jour où le tableau est ouvert à tous. */
const OPEN_TO_ALL = false;
/** Même liste que CIRCLE_WEEK_TESTERS dans l'app. */
const TESTERS = ['yllan'];

const DAY = 24 * 60 * 60 * 1000;
const SEND_FROM = 18 * 60;
/** Fenêtre d'envoi en minutes : quatre passages de la tâche, donc trois nouvelles chances après un échec. */
const SEND_FOR = 40;
const KIND = 'week_bilan';
const LAST_KIND = 'last_one';
/** « Il ne manque que toi » : entre 9 h et 22 h à l'heure du membre. */
const LAST_FROM = 9 * 60;
const LAST_TO = 22 * 60;

const first = (name?: string | null) => (name || '').trim().split(' ')[0] || '';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / DAY);
const addDay = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Le jour, l'heure et minuit (en UTC) à l'heure de `tz`, Paris si le fuseau est absent ou inconnu. Comme notify-moment. */
function local(tz: string | null | undefined, at: Date) {
  for (const zone of [tz || 'Europe/Paris', 'Europe/Paris']) {
    try {
      const day = at.toLocaleDateString('en-CA', { timeZone: zone });
      const wall = new Date(at.toLocaleString('en-US', { timeZone: zone }));
      const offset = wall.getTime() - at.getTime();
      const midnight = new Date(wall); midnight.setHours(0, 0, 0, 0);
      const w = wall.getDay();
      return { day, minutes: wall.getHours() * 60 + wall.getMinutes(), dow: w === 0 ? 7 : w, midnight: midnight.getTime() - offset };
    } catch { /* fuseau inconnu */ }
  }
  throw new Error('fuseau');
}

type Goal = { user_id: string; visibility: string | null; per_week: number | null; starts_at: string | null; deadline: string | null; is_completed: boolean | null; completed_at: string | null };

/**
 * Quota de la semaine qui commence le jour `monday` (même règle que quotaFor dans src/lib/weekly.ts).
 * `mondayMs` : ce lundi à 0 h, à l'heure de celui qui reçoit.
 */
function quotaOf(goals: Goal[], monday: string, mondayMs: number): number {
  const sunday = addDay(monday, 6);
  let quota = Infinity;
  for (const g of goals) {
    if (!g.per_week || g.per_week <= 0) continue;
    const start = g.starts_at ? String(g.starts_at).slice(0, 10) : null;
    const end = g.deadline ? String(g.deadline).slice(0, 10) : null;
    if (start && start > sunday) continue; // pas encore commencé
    if (end && end < monday) continue; // échéance déjà passée
    if (g.completed_at ? new Date(g.completed_at).getTime() < mondayMs : !!g.is_completed) continue; // déjà terminé
    let need = Math.min(g.per_week, 7);
    // Semaine entamée ou écourtée : au prorata des jours où l'objectif existe, jamais moins d'une séance.
    const from = start && start > monday ? start : monday;
    const to = end && end < sunday ? end : sunday;
    const span = clamp(daysBetween(from, to) + 1, 1, 7);
    if (span < 7) need = Math.max(1, Math.min(need, Math.round((need * span) / 7)));
    quota = Math.min(quota, need);
  }
  return quota === Infinity ? 1 : quota;
}

type Bilan = {
  validated: number;
  total: number;
  /** Le premier à avoir validé (null : personne). */
  first: { me: boolean; name: string } | null;
  me: { done: number; quota: number; weekDone: boolean; left: number; postedToday: boolean };
};

/** Le texte du bilan dans la langue de la personne, ou null s'il n'y a rien à lui dire. */
function bilanText(lang: ReturnType<typeof asLang>, b: Bilan): { title: string; body: string } | null {
  const t = T[lang];
  // Un jour ne compte qu'une fois : il peut encore valider ce soir s'il lui manque une seule séance et qu'il n'a
  // pas déjà posté aujourd'hui.
  const canStill = !b.me.weekDone && b.me.left === 1 && !b.me.postedToday;
  const parts: string[] = [];
  if (b.validated === 0 || !b.first) {
    if (!canStill) return null;
    parts.push(t.weekBilanNone, t.weekBilanOneLeft);
  } else {
    const who = b.first.me ? t.weekBilanFirstYou : fill(t.weekBilanFirst, { name: b.first.name || t.someone });
    if (b.validated === b.total) {
      parts.push(fill(t.weekBilanAll, { n: b.total }), who);
    } else {
      parts.push(fill(b.validated === 1 ? t.weekBilanCountOne : t.weekBilanCount, { n: b.validated, total: b.total }), who);
      if (!b.me.weekDone) parts.push(canStill ? t.weekBilanOneLeft : t.weekBilanReset);
      else if (!b.first.me) parts.push(t.weekBilanYouDone);
    }
  }
  return { title: t.weekBilanTitle, body: parts.join(' ') };
}

// Journal noté avant l'envoi. Renvoie les identifiants des lignes, dans l'ordre des messages, ou false si le journal
// n'a pas pu être écrit (dans ce cas on n'envoie rien : mieux vaut un passage sauté qu'un doublon).
async function noteFirst(supabase: any, rows: { user_id: string; kind: string; ref: string }[], label: string): Promise<(number | string)[] | false> {
  if (rows.length === 0) return [];
  const { data, error } = await supabase.from('encouragement_log').insert(rows).select('id');
  if (error || !data || data.length !== rows.length) { console.error('journal ' + label, error?.message); return false; }
  return data.map((r: any) => r.id);
}
async function unnoteFailed(supabase: any, ids: (number | string)[]) {
  if (ids.length === 0) return;
  const { error } = await supabase.from('encouragement_log').delete().in('id', ids);
  if (error) console.error('journal : dé-noter', error.message);
}

Deno.serve(async (req) => {
  // Secret absent du projet : on refuse aussi (une fonction qui envoie des notifications ne reste jamais ouverte).
  const expected = Deno.env.get('CRON_SECRET');
  if (!expected || req.headers.get('x-cron-secret') !== expected) return new Response('Unauthorized', { status: 401 });
  const url = new URL(req.url);
  const dry = url.searchParams.get('dry') === '1';
  const only = url.searchParams.get('only');
  const at = dry ? url.searchParams.get('at') : null;
  const last = url.searchParams.get('mode') === 'last';
  // Jamais sans `only` : forcer l'envoi à tout le monde un mardi serait une erreur.
  const force = !dry && !!only && url.searchParams.get('force') === '1';
  const now = at ? new Date(at) : new Date();
  if (Number.isNaN(now.getTime())) return new Response('Paramètre at illisible', { status: 400 });

  // D'abord les membres seuls : en dehors du dimanche soir de quelqu'un, la fonction s'arrête là.
  // deno-lint-ignore no-explicit-any
  let users: any[];
  try {
    users = await fetchAll('users', (a, b) => supabase.from('users').select('id, full_name, username, push_token, language, timezone, notif_encouragement', { count: 'exact' }).order('id').range(a, b));
  } catch (e) {
    console.error('lecture impossible', e);
    return new Response(`Lecture impossible, rien n'est parti. ${e instanceof Error ? e.message : e}`, { status: 500 });
  }
  const allowed = (u: { username?: string | null }) => OPEN_TO_ALL || TESTERS.includes(String(u.username || '').toLowerCase());
  const isDue = (u: { timezone?: string | null }) => { const L = local(u.timezone, now); return L.dow === 7 && L.minutes >= SEND_FROM && L.minutes < SEND_FROM + SEND_FOR; };
  const wanted = users.filter(u => (!only || u.username === only));
  const lastHours = (u: { timezone?: string | null }) => { const L = local(u.timezone, now); return L.minutes >= LAST_FROM && L.minutes < LAST_TO; };
  const due = last
    ? wanted.filter(u => !!u.push_token && u.notif_encouragement !== false && (force || lastHours(u)))
    : wanted.filter(u => !!u.push_token && u.notif_encouragement !== false && allowed(u) && (force || isDue(u)));
  if (!dry && due.length === 0) return new Response(last ? 'Il ne manque que toi : personne à cette heure' : 'Bilan : personne à cette heure');

  const since30 = now.getTime() - 30 * DAY;
  // deno-lint-ignore no-explicit-any
  let friendRows: any[], objRows: any[], updRows: any[], closeRows: any[], blockRows: any[], logRows: any[];
  try {
    [friendRows, objRows, updRows, closeRows, blockRows, logRows] = await Promise.all([
      fetchAll('friendships', (a, b) => supabase.from('friendships').select('requester_id, receiver_id', { count: 'exact' }).eq('status', 'accepted').order('id').range(a, b)),
      fetchAll('objectives', (a, b) => supabase.from('objectives').select('id, user_id, visibility, per_week, starts_at, deadline, is_completed, completed_at', { count: 'exact' }).order('id').range(a, b)),
      // 31 jours : la semaine en cours y est toujours, et les 30 jours qui décident si un ami « est dans la semaine ».
      fetchAll('updates', (a, b) => supabase.from('updates').select('user_id, objective_id, created_at', { count: 'exact' }).gte('created_at', new Date(now.getTime() - 31 * DAY).toISOString()).order('created_at').order('id').range(a, b)),
      fetchAll('close_friends', (a, b) => supabase.from('close_friends').select('owner_id, friend_id', { count: 'exact' }).order('owner_id').order('friend_id').range(a, b)),
      fetchAll('blocks', (a, b) => supabase.from('blocks').select('blocker_id, blocked_id', { count: 'exact' }).order('blocker_id').order('blocked_id').range(a, b)),
      fetchAll('encouragement_log', (a, b) => supabase.from('encouragement_log').select('user_id, ref', { count: 'exact' }).in('kind', [KIND, LAST_KIND]).gte('sent_at', new Date(now.getTime() - 8 * DAY).toISOString()).order('id').range(a, b)),
    ]);
  } catch (e) {
    console.error('lecture impossible', e);
    return new Response(`Lecture impossible, rien n'est parti. ${e instanceof Error ? e.message : e}`, { status: 500 });
  }

  const nameOf = new Map<string, string>(users.map(u => [u.id, u.full_name]));
  const friendsOf = new Map<string, string[]>();
  friendRows.forEach(f => {
    friendsOf.set(f.requester_id, [...(friendsOf.get(f.requester_id) || []), f.receiver_id]);
    friendsOf.set(f.receiver_id, [...(friendsOf.get(f.receiver_id) || []), f.requester_id]);
  });
  const goalById = new Map<string, Goal>(objRows.map(o => [o.id, o]));
  const goalsOf = new Map<string, Goal[]>();
  objRows.forEach(o => goalsOf.set(o.user_id, [...(goalsOf.get(o.user_id) || []), o]));
  const postsOf = new Map<string, { at: number; goal: Goal | null }[]>();
  updRows.forEach(u => {
    const list = postsOf.get(u.user_id) || [];
    list.push({ at: new Date(u.created_at).getTime(), goal: u.objective_id ? goalById.get(u.objective_id) ?? null : null });
    postsOf.set(u.user_id, list);
  });
  const closeOf = new Set(closeRows.map(c => `${c.owner_id}|${c.friend_id}`));
  const blocked = new Set(blockRows.flatMap(b => [`${b.blocker_id}|${b.blocked_id}`, `${b.blocked_id}|${b.blocker_id}`]));
  const sentRefs = new Set(logRows.map(l => `${l.user_id}|${l.ref}`));

  /** Ce que `viewer` a le droit de voir d'un objectif de `owner` (mêmes règles que la base : objectives_select). */
  const seesGoal = (viewer: string, owner: string, g: Goal) =>
    viewer === owner || g.visibility === 'public' || g.visibility === 'friends' || (g.visibility === 'close' && closeOf.has(`${owner}|${viewer}`));

  /** Le bilan du cercle de `u`, vu par lui. null : aucun ami dans la semaine. */
  // deno-lint-ignore no-explicit-any
  const bilanOf = (u: any): { bilan: Bilan; monday: string; daysLeft: number } | null => {
    const L = local(u.timezone, now);
    const monday = addDay(L.day, 1 - L.dow);
    const sunday = addDay(monday, 6);
    const mondayMs = L.midnight - (L.dow - 1) * DAY;
    const dayOf = (ms: number) => local(u.timezone, new Date(ms)).day;

    const rowOf = (id: string) => {
      const mine = id === u.id;
      const hidden = !mine && blocked.has(`${u.id}|${id}`);
      // Une séance sans objectif se voit entre amis ; sinon elle suit la visibilité de son objectif.
      const posts = hidden ? [] : (postsOf.get(id) || []).filter(p => p.at <= now.getTime() && (mine || !p.goal || seesGoal(u.id, id, p.goal)));
      const inWeek = posts.map(p => ({ at: p.at, day: dayOf(p.at) })).filter(p => p.day >= monday && p.day <= sunday).sort((a, b) => a.at - b.at);
      const quota = quotaOf(hidden ? [] : (goalsOf.get(id) || []).filter(g => seesGoal(u.id, id, g)), monday, mondayMs);
      const days = new Set<string>();
      let validatedAt: number | null = null;
      for (const p of inWeek) {
        days.add(p.day);
        if (validatedAt === null && days.size >= quota) validatedAt = p.at;
      }
      return {
        id, mine, quota, done: days.size, weekDone: days.size >= quota, validatedAt,
        postedToday: days.has(L.day),
        // « Dans la semaine » : au moins une séance visible sur les 30 derniers jours (moi : toujours).
        active: mine || posts.some(p => p.at >= since30),
      };
    };

    const rows = [u.id, ...(friendsOf.get(u.id) || [])].map(rowOf).filter(r => r.active);
    if (rows.length < 2) return null;
    const me = rows[0];
    const arrived = rows.filter(r => r.weekDone).sort((a, b) => (a.validatedAt ?? Infinity) - (b.validatedAt ?? Infinity));
    const top = arrived[0];
    return {
      monday,
      bilan: {
        validated: arrived.length,
        total: rows.length,
        first: top ? { me: top.mine, name: first(nameOf.get(top.id)) } : null,
        me: { done: me.done, quota: me.quota, weekDone: me.weekDone, left: Math.max(0, me.quota - me.done), postedToday: me.postedToday },
      },
      // Jours qui peuvent encore compter cette semaine (aujourd'hui compris s'il n'a pas encore posté).
      daysLeft: (8 - L.dow) - (me.postedToday ? 1 : 0),
    };
  };

  /** « Il ne manque que toi », ou null : tous ses amis de la semaine (2 au moins) ont validé, lui non, et il le peut encore. */
  // deno-lint-ignore no-explicit-any
  const lastOneOf = (u: any, r: { bilan: Bilan; daysLeft: number }): { title: string; body: string } | null => {
    const b = r.bilan;
    const friends = b.total - 1;
    if (friends < 2 || b.me.weekDone || b.validated !== friends) return null;
    if (b.me.left <= 0 || b.me.left > r.daysLeft) return null;
    const t = T[asLang(u.language)];
    return { title: t.lastOneTitle, body: fill(b.me.left === 1 ? t.lastOneBodyOne : t.lastOneBody, { n: friends, left: b.me.left }) };
  };

  if (last) {
    if (dry) {
      const out = wanted.map(u => {
        const r = bilanOf(u);
        const msg = r ? lastOneOf(u, r) : null;
        const why = !r ? 'aucun ami dans la semaine' : !msg ? 'pas le dernier du cercle' : !u.push_token ? 'pas de notifications sur son téléphone'
          : u.notif_encouragement === false ? 'encouragements coupés' : !lastHours(u) ? 'hors 9 h - 22 h' : null;
        return { user: first(u.full_name) || u.username, pseudo: u.username, cercle: r ? `${r.bilan.validated} / ${r.bilan.total}` : null,
          lui: r ? `${r.bilan.me.done} / ${r.bilan.me.quota}` : null, recoit: !why, pourquoi_non: why, title: msg?.title ?? null, body: msg?.body ?? null };
      }).filter(x => x.cercle);
      return new Response(JSON.stringify(out, null, 2), { headers: { 'Content-Type': 'application/json' } });
    }
    const out: { userId: string; to: string; ref: string; title: string; body: string }[] = [];
    for (const u of due) {
      const r = bilanOf(u);
      if (!r) continue;
      const ref = `last:${r.monday}`;
      if (!force && (sentRefs.has(`${u.id}|${ref}`) || sentRefs.has(`${u.id}|bilan:${r.monday}`))) continue;
      const msg = lastOneOf(u, r);
      if (msg) out.push({ userId: u.id, to: u.push_token, ref, ...msg });
    }
    // Réglages du membre (phase 59) : pause ou famille coupée, pas de sonnerie.
    { const blocked = await pushBlocked(supabase, out.map(m => m.userId), 'reminders');
      for (let i = out.length - 1; i >= 0; i--) if (blocked.has(out[i].userId)) out.splice(i, 1); }
    if (out.length === 0) return new Response('Il ne manque que toi : rien à envoyer');
    const unreadLast = await unreadCounts(supabase, out.map(m => m.userId));
    // Noté AVANT l'envoi (17/12/2026) : une coupure entre les deux faisait repartir la notification au passage
    // suivant. Les envois ratés sont ensuite dé-notés, pour être retentés.
    const marks = force ? null : await noteFirst(supabase, out.map(m => ({ user_id: m.userId, kind: LAST_KIND, ref: m.ref })), 'il ne manque que toi');
    if (marks === false) return new Response('Il ne manque que toi : journal indisponible, rien envoyé', { status: 500 });
    const res = await sendExpo(out.map(m => ({ to: m.to, title: m.title, body: m.body, sound: 'default', badge: (unreadLast.get(m.userId) || 0) + 1, data: { type: 'moment', kind: 'session' } })));
    const ok = out.filter((_, i) => res[i]?.ok);
    await forgetDeadTokens(supabase, out.filter((_, i) => res[i]?.dead).map(m => m.to));
    if (marks) await unnoteFailed(supabase, marks.filter((_, i) => !res[i]?.ok));
    return new Response(`Il ne manque que toi : envoyé à ${ok.length}${out.length > ok.length ? `, ${out.length - ok.length} non partis` : ''}`);
  }

  if (dry) {
    // Jamais de jeton dans la réponse : qui recevrait quoi, et pour les autres la raison.
    const out = wanted.map(u => {
      const r = bilanOf(u);
      const msg = r ? bilanText(asLang(u.language), r.bilan) : null;
      const why = !r ? 'aucun ami dans la semaine'
        : !msg ? 'rien à dire (personne n\'a validé, et lui non plus ne peut plus)'
          : !u.push_token ? 'pas de notifications sur son téléphone'
            : u.notif_encouragement === false ? 'encouragements coupés dans ses réglages'
              : !allowed(u) ? 'interrupteur éteint (pas testeur)'
                : null;
      return {
        user: first(u.full_name) || u.username, pseudo: u.username,
        cercle: r ? `${r.bilan.validated} / ${r.bilan.total}` : null,
        lui: r ? `${r.bilan.me.done} / ${r.bilan.me.quota}` : null,
        recoit: !why, pourquoi_non: why,
        title: msg?.title ?? null, body: msg?.body ?? null,
      };
    });
    return new Response(JSON.stringify(out, null, 2), { headers: { 'Content-Type': 'application/json' } });
  }

  type Msg = { userId: string; to: string; ref: string; title: string; body: string };
  const msgs: Msg[] = [];
  for (const u of due) {
    const r = bilanOf(u);
    if (!r) continue;
    const ref = `bilan:${r.monday}`;
    if (!force && sentRefs.has(`${u.id}|${ref}`)) continue;
    const msg = bilanText(asLang(u.language), r.bilan);
    if (!msg) continue;
    msgs.push({ userId: u.id, to: u.push_token, ref, title: msg.title, body: msg.body });
  }
  // Réglages du membre (phase 59) : pause ou famille coupée, pas de sonnerie.
  { const blocked = await pushBlocked(supabase, msgs.map(m => m.userId), 'reminders');
    for (let i = msgs.length - 1; i >= 0; i--) if (blocked.has(msgs[i].userId)) msgs.splice(i, 1); }
  if (msgs.length === 0) return new Response('Bilan : rien à envoyer');

  // Pour la pastille de l'icône : les notifications non lues de ceux qui reçoivent le bilan, plus celui-ci.
  const unread = await unreadCounts(supabase, msgs.map(m => m.userId));
  // Noté avant l'envoi, puis dé-noté si l'envoi rate : un échec est retenté au passage suivant, tant que la fenêtre
  // est ouverte, et une coupure entre l'envoi et la note ne fait plus partir le bilan deux fois. Un jeton mort est effacé.
  const marks = force ? null : await noteFirst(supabase, msgs.map(m => ({ user_id: m.userId, kind: KIND, ref: m.ref })), 'bilan');
  if (marks === false) return new Response('Bilan : journal indisponible, rien envoyé', { status: 500 });
  const results = await sendExpo(msgs.map(m => ({ to: m.to, title: m.title, body: m.body, sound: 'default', badge: (unread.get(m.userId) || 0) + 1, data: { type: 'circle_week' } })));
  const sent = msgs.filter((_, i) => results[i]?.ok);
  await forgetDeadTokens(supabase, msgs.filter((_, i) => results[i]?.dead).map(m => m.to));
  if (marks) await unnoteFailed(supabase, marks.filter((_, i) => !results[i]?.ok));
  const lost = msgs.length - sent.length;
  return new Response(`Bilan envoyé à ${sent.length}${lost > 0 ? `, ${lost} non partis` : ''}`);
});
