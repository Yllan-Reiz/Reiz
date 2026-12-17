import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { T, asLang, fill, names, num as fmt, unit as unitIn, type Lang } from './texts.ts';
import { fetchAll, sendExpo, forgetDeadTokens, unreadCounts, pushBlocked, checkReceipts, type PushMessage } from './push.ts';

// Le moment Reiz (phase 29, 30/10/2026) : une notification par jour, qui s'adapte à chacun. Remplace le rappel de 19 h.
//
// LE RENDEZ-VOUS (phase 55, 11/12/2026, Yllan : « il faut donner un point de rendez-vous à chacun », sans rien à
// remplir). Remplace le tirage au hasard (± 30 minutes) et le rappel de tous les jours :
//   heure : 15 minutes avant l'heure habituelle de post, sans hasard. Habituelle = ses posts du même jour de la
//     semaine s'ils tiennent dans 2 h 30, sinon ses 10 derniers posts s'ils tiennent dans 2 h 30 (sûr). Sinon le
//     créneau qu'il a choisi (matin, midi, soir), sinon la médiane quand même (pas sûr : l'app lui pose la question).
//     Moins de 3 posts : l'heure de son dernier post (comme Duolingo), 18 h 30 sans aucun post.
//   jours : ceux de ses objectifs et ceux appris (inchangé). Jours inconnus : plus tous les jours, mais quand l'écart
//     habituel entre deux séances est atteint (médiane de ses écarts, sinon 7 / séances par semaine), ou semaine en jeu.
//   salle (iPhone, rdv_arrive) : arrivé à sa salle = rendez-vous 15 minutes après, « Tu es à la salle ».
//   rdv_profile : ce que Reiz a compris, écrit une fois par jour, lu par l'app (Réglages, petite question du fil).
//   jour d'entraînement (jours de ses objectifs) : vers son heure habituelle de post (médiane des 30 derniers jours,
//     18 h sans historique), à 30 minutes près au hasard : « ⚡ Ta séance du jour »
//   1.6 (29/11/2026) : les jours et l'heure sont appris de ses vrais posts (voir « Le rythme appris » plus bas)
//   jour de repos : une heure au hasard entre 10 h et 20 h : « 🛌 Ta récup du jour »
//   toujours entre 9 h et 21 h à l'heure de la personne (users.timezone), jamais pendant les heures calmes
// Posté dans les 10 minutes : « ⚡ À l'heure » dans le fil (l'app compare à moments.at). Rien si la personne a déjà
// posté dans la journée. Toutes les 5 minutes (tâche reiz-moment) : tire les moments du jour qui manquent, envoie
// ceux dont l'heure est passée. Test sans rien envoyer ni écrire : ?dry=1 (montre aussi les moments à venir).
//
// Chantier 5 (30/10/2026) : le moment porte aussi les encouragements, qui partaient à 10 h 30 sans effet (aucun post
// dans les 2 h, « retour » sous le niveau d'un jour normal). Un jour d'entraînement, si l'une de ces situations se
// présente, elle remplace le texte taquin (option Réglages users.notif_encouragement respectée) :
//   almost   : un objectif à 75 % ou 90 %, chaque palier une fois
//   first    : compte de 1 à 14 jours sans aucun post, paliers 1, 3 et 7 jours
//   comeback : aucun post depuis 3, 7 ou 14 jours, avec au moins un jour prévu manqué
// Journal : encouragement_log. Le tap ouvre la publication sur l'objectif concerné (data.objective_id).
//
// Ordre des textes (chantier 6) : duel en cours (y compris un jour de repos), puis l'encouragement, puis la série
// en jeu (en semaines, quand le quota de la semaine est en danger), puis le texte taquin. Duel et série viennent de l'ancien rappel de 19 h.
//
// La carte du jour (15/11/2026, demande de Yllan : UNE notification signature, qui revient et fait poster). Le rappel
// du jour part en carte sur l'écran verrouillé, avec une jauge qui se vide jusqu'à minuit :
//   chaque jour où une séance est encore due cette semaine ; semaine tenue : plus rien jusqu'au lundi (skipped 'week_done')
//   titre « Ta séance du jour », sous-titre « Encore 2 séances cette semaine »
//   plus de marge (autant de séances à faire que de jours restants) : « Ta semaine se joue aujourd'hui », qui passe
//   devant l'encouragement ; avec une série d'au moins 2 semaines, l'alerte dit que la série est en jeu
// Il faut le jeton de l'iPhone (live_activity_tokens). Apple affiche l'alerte de la carte, donc pas de notification
// classique en double. Sans jeton, ou si Apple refuse : la notification classique, avec le même texte.
// live-activity-tick ferme la carte dès qu'un post arrive, et à minuit.
//
// Audit du 30/11/2026 :
//   les tables sont lues en entier, par pages (Supabase coupe à 1000 lignes) ; une lecture en échec : réponse 500,
//     rien ne part, le passage suivant réessaie
//   un objectif terminé ne compte plus dans les jours de rappel
//   réserver d'abord, envoyer ensuite : sent_at est noté AVANT l'envoi, par un update qui rend les moments qu'il a pris.
//     Si la fonction tombe en route, plus rien ne repart 5 minutes plus tard (avant : tout repartait, cartes comprises)
//   la réponse d'Expo est lue : en cas d'échec le moment est libéré et réessayé pendant 30 minutes, puis abandonné
//     (skipped 'push_failed') ; un jeton mort est effacé de users (skipped 'no_push')
//   la pastille est comptée par la base, seulement pour ceux qui reçoivent quelque chose

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SERVICE_KEY')!);

const DAY = 24 * 60 * 60 * 1000;
const DAY_CARD_MS = 15 * 60 * 1000; // durée de la carte du jour sur l'écran verrouillé
// 11/12/2026 : dès 7 h (avant : 9 h), le rendez-vous de ceux qui s'entraînent le matin.
const WINDOW_FROM = 7 * 60;
// 30/11/2026 (Yllan, séances vers 21 h 30) : jusqu'à 22 h. Avant : 20 h 50 au plus tard, 9 membres y étaient bloqués.
const WINDOW_TO = 22 * 60;
/** Sans aucun post : rendez-vous à 18 h 30 (l'heure habituelle supposée est 18 h 45, RDV_LEAD avant). */
const DEFAULT_SESSION = 18 * 60 + 45;
/** Le rendez-vous tombe 15 minutes avant l'heure habituelle de post. */
const RDV_LEAD = 15;
// La flamme (phase 56) : prévenir le 4e jour sans poster, à partir de 2 séances d'affilée. false = jamais.
const FLAME = true;
const FLAME_MIN = 2;
/** Des heures de post qui tiennent dans 2 h 30 : Reiz est sûr de l'heure. */
const STABLE_SPREAD = 150;
/** Le créneau choisi par la personne quand ses heures bougent trop : bornes et heure par défaut. */
const SLOTS: Record<string, { from: number; to: number; at: number }> = {
  morning: { from: 5 * 60, to: 11 * 60, at: 7 * 60 + 30 },
  noon: { from: 11 * 60, to: 15 * 60, at: 12 * 60 + 15 },
  evening: { from: 15 * 60, to: 23 * 60 + 59, at: 18 * 60 + 45 },
};
// Un envoi raté est réessayé à chaque passage pendant 30 minutes après l'heure prévue. Heure prévue au plus tard à
// 22 h : le dernier essai tombe avant 22 h 30 (les heures calmes des notifications d'amis commencent à minuit depuis le 01/12).
const RETRY_MS = 30 * 60 * 1000;
const BUNDLE_ID = 'com.yllan.reiz';
/** Marque d'une carte « semaine » dans live_activity_runs.author_name (les cartes du duo y mettent le prénom de l'ami). */
const WEEK_CARD = '#semaine';
let apnsJwt: { token: string; at: number } | null = null;
const b64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

// Même signature que dans send-push : la clé APNs du compte développeur, renouvelée toutes les 50 minutes.
async function apnsToken(): Promise<string | null> {
  const pem = Deno.env.get('APNS_KEY'), kid = Deno.env.get('APNS_KEY_ID'), iss = Deno.env.get('APNS_TEAM_ID');
  if (!pem || !kid || !iss) return null;
  if (apnsJwt && Date.now() - apnsJwt.at < 50 * 60 * 1000) return apnsJwt.token;
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64url(JSON.stringify({ alg: 'ES256', kid }));
  const claims = b64url(JSON.stringify({ iss, iat: Math.floor(Date.now() / 1000) }));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`)));
  apnsJwt = { token: `${head}.${claims}.${b64url(sig)}`, at: Date.now() };
  return apnsJwt.token;
}

/** Lance la carte « semaine » sur l'écran verrouillé. true = Apple l'a acceptée (l'alerte part avec la carte). */
async function startWeekCard(o: { userId: string; token: string; lang: Lang; deadline: number; title: string; subtitle: string; alertTitle: string; alertBody: string; remaining: string }): Promise<boolean> {
  try {
    const jwt = await apnsToken();
    if (!jwt) return false;
    const contentState = { title: o.title, subtitle: o.subtitle, timerEndDateInMilliseconds: o.deadline, imageName: 'reiz_logo', dynamicIslandImageName: 'reiz_logo' };
    const res = await fetch(`https://api.push.apple.com/3/device/${o.token}`, {
      method: 'POST',
      headers: { authorization: `bearer ${jwt}`, 'apns-topic': `${BUNDLE_ID}.push-type.liveactivity`, 'apns-push-type': 'liveactivity', 'apns-priority': '10', 'content-type': 'application/json' },
      body: JSON.stringify({
        aps: {
          timestamp: Math.floor(Date.now() / 1000),
          event: 'start',
          'stale-date': Math.floor(o.deadline / 1000),
          'content-state': contentState,
          'attributes-type': 'LiveActivityAttributes',
          attributes: {
            name: 'semaine', backgroundColor: '0A0A0A', titleColor: 'FFFFFF', subtitleColor: 'FFFFFFB3', progressViewTint: 'FFFFFF', progressViewLabelColor: 'FFFFFF',
            // Toucher la carte ouvre la publication (App.tsx : reiz://post).
            deepLinkUrl: 'post', timerType: 'digital', imagePosition: 'right',
            // La jauge part de maintenant et se vide jusqu'à minuit.
            startDateInMilliseconds: Date.now(), remainingLabel: o.remaining,
          },
          alert: { title: o.alertTitle, body: o.alertBody, sound: 'default' },
        },
      }),
    });
    if (res.ok) {
      await supabase.from('live_activity_runs').insert({
        update_id: crypto.randomUUID(), user_id: o.userId, deadline: new Date(o.deadline).toISOString(),
        content: contentState, author_name: WEEK_CARD, phase: 'vert', update_token: null, lang: o.lang,
      });
      return true;
    }
    const reason = (await res.json().catch(() => ({})))?.reason || res.status;
    console.error('carte semaine refusée', reason);
    if (res.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') await supabase.from('live_activity_tokens').delete().eq('user_id', o.userId);
    return false;
  } catch (e) {
    console.error('carte semaine', e);
    return false;
  }
}

/**
 * Une carte « semaine » déjà affichée aujourd'hui (lancée par un post d'ami, send-push, 07/12/2026) : on la met à jour
 * au lieu d'en lancer une seconde. Sans jeton de mise à jour : false, la notification classique prend le relais.
 */
async function updateRunningWeekCard(userId: string, o: { deadline: number; title: string; subtitle: string; alertTitle: string; alertBody: string }): Promise<boolean | null> {
  const { data: running } = await supabase.from('live_activity_runs').select('update_id, update_token')
    .eq('user_id', userId).eq('author_name', WEEK_CARD).gt('deadline', new Date().toISOString())
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!running) return null; // aucune carte : à lancer
  const r = running as { update_id: string; update_token: string | null };
  if (!r.update_token) return false;
  try {
    const jwt = await apnsToken();
    if (!jwt) return false;
    const contentState = { title: o.title, subtitle: o.subtitle, timerEndDateInMilliseconds: o.deadline, imageName: 'reiz_logo', dynamicIslandImageName: 'reiz_logo' };
    const res = await fetch(`https://api.push.apple.com/3/device/${r.update_token}`, {
      method: 'POST',
      headers: { authorization: `bearer ${jwt}`, 'apns-topic': `${BUNDLE_ID}.push-type.liveactivity`, 'apns-push-type': 'liveactivity', 'apns-priority': '10', 'content-type': 'application/json' },
      body: JSON.stringify({ aps: { timestamp: Math.floor(Date.now() / 1000), event: 'update', 'stale-date': Math.floor(o.deadline / 1000), 'content-state': contentState, alert: { title: o.alertTitle, body: o.alertBody, sound: 'default' } } }),
    });
    if (!res.ok) { console.error('carte semaine, mise à jour refusée', (await res.json().catch(() => ({})))?.reason || res.status); return false; }
    await supabase.from('live_activity_runs').update({ content: contentState }).eq('update_id', r.update_id).eq('user_id', userId);
    return true;
  } catch (e) {
    console.error('carte semaine, mise à jour', e);
    return false;
  }
}

const first = (name?: string | null) => (name || '').split(' ')[0] || '';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / DAY);
// Jour de la semaine d'un jour « AAAA-MM-JJ » : 1 = lundi ... 7 = dimanche.
const isoDowOf = (day: string) => { const w = new Date(`${day}T12:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };
// « 1 séances » → « 1 séance » (dans chaque langue).
const ONE_SESSION: Record<Lang, string> = { fr: 'séance', en: 'session', es: 'sesión', he: 'אימון' };
const unitLabel = (l: Lang, u: string, n: number) => (n === 1 && u === 'séances' ? ONE_SESSION[l] : unitIn(l, u));

/** Le jour, l'heure et minuit (en UTC) à l'heure de `tz`, Paris si le fuseau est absent ou inconnu. */
function local(tz: string | null | undefined, at = new Date()) {
  for (const zone of [tz || 'Europe/Paris', 'Europe/Paris']) {
    try {
      const day = at.toLocaleDateString('en-CA', { timeZone: zone });
      const wall = new Date(at.toLocaleString('en-US', { timeZone: zone }));
      const offset = wall.getTime() - at.getTime();
      const midnight = new Date(wall); midnight.setHours(0, 0, 0, 0);
      const w = wall.getDay();
      return { zone, day, minutes: wall.getHours() * 60 + wall.getMinutes(), dow: w === 0 ? 7 : w, midnight: midnight.getTime() - offset };
    } catch { /* fuseau inconnu */ }
  }
  throw new Error('fuseau');
}

// Un texte différent chaque jour, mais stable pour une personne dans la journée.
const pick = <X>(list: X[], seed: string) => {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
};

Deno.serve(async (req) => {
  const expected = Deno.env.get('CRON_SECRET');
  // Sans mot de passe défini, on refuse (audit du 16/12) : avant, tout le monde pouvait déclencher l'envoi.
  if (!expected || req.headers.get('x-cron-secret') !== expected) return new Response('Unauthorized', { status: 401 });
  const dry = new URL(req.url).searchParams.get('dry') === '1';
  const now = new Date();
  const since60 = new Date(now.getTime() - 60 * DAY).toISOString();
  const since14 = new Date(now.getTime() - 14 * DAY).toISOString();
  // Toutes les 5 minutes, au passage : les accusés des notifications envoyées il y a plus d'un quart d'heure, par
  // toutes les fonctions (phase 63). Les jetons des téléphones morts sont oubliés. Jamais bloquant.
  if (!dry) await checkReceipts(supabase).catch(e => console.error('accusés', e));

  // Chaque table est lue en entier, par pages de 1000 (fetchAll). Une seule lecture en échec et on s'arrête là : avec
  // une table vide à la place des posts ou des objectifs, on relancerait ceux qui ont déjà posté.
  let users: any[], objRows: any[], updRows: any[], momRows: any[], friendRows: any[], logRows: any[], duelRows: any[], cardRows: any[], rdvRows: any[];
  try {
    [users, objRows, updRows, momRows, friendRows, logRows, duelRows, cardRows, rdvRows] = await Promise.all([
      fetchAll('users', (a, b) => supabase.from('users').select('id, full_name, push_token, language, timezone, notif_encouragement, created_at', { count: 'exact' }).order('id').range(a, b)),
      fetchAll('objectives', (a, b) => supabase.from('objectives').select('id, user_id, emoji, title, current_value, target_value, unit, is_completed, training_days, per_week, starts_at, deadline, completed_at', { count: 'exact' }).order('created_at').order('id').range(a, b)),
      fetchAll('updates', (a, b) => supabase.from('updates').select('user_id, created_at, moment, objectives(visibility)', { count: 'exact' }).gte('created_at', since60).order('created_at').order('id').range(a, b)),
      fetchAll('moments', (a, b) => supabase.from('moments').select('user_id, day, kind, at, sent_at, arrived_at', { count: 'exact' }).gte('day', new Date(now.getTime() - 2 * DAY).toISOString().slice(0, 10)).order('day').order('user_id').range(a, b)),
      fetchAll('friendships', (a, b) => supabase.from('friendships').select('requester_id, receiver_id', { count: 'exact' }).eq('status', 'accepted').order('id').range(a, b)),
      fetchAll('encouragement_log', (a, b) => supabase.from('encouragement_log').select('user_id, ref', { count: 'exact' }).gte('sent_at', since14).order('id').range(a, b)),
      fetchAll('duo_challenges', (a, b) => supabase.from('duo_challenges').select('challenger_id, opponent_id, starts_at, ends_at', { count: 'exact' }).eq('status', 'active').order('id').range(a, b)),
      fetchAll('live_activity_tokens', (a, b) => supabase.from('live_activity_tokens').select('user_id, token', { count: 'exact' }).order('user_id').range(a, b)),
      fetchAll('rdv_profile', (a, b) => supabase.from('rdv_profile').select('user_id, slot, updated_day', { count: 'exact' }).order('user_id').range(a, b)),
    ]);
  } catch (e) {
    console.error('lecture impossible', e);
    return new Response(`Lecture impossible, rien n'est parti. ${e instanceof Error ? e.message : e}`, { status: 500 });
  }

  // La flamme (phase 56) : séances d'affilée et jours depuis la dernière. « Ta flamme de 23 s'éteint ce soir » le 4e
  // jour sans poster, même un jour sans séance prévue. Base pas encore à jour ou erreur : rien de changé.
  const flameOf = new Map<string, { flame: number; since: number }>();
  if (FLAME) {
    const { data: fl, error: flErr } = await supabase.rpc('flame_state_internal', { p_ids: users.map((u: any) => u.id) });
    if (flErr) console.error('flamme non lue', flErr.message);
    (fl || []).forEach((r: any) => flameOf.set(r.user_id, { flame: r.flame, since: r.days_since }));
  }
  const flameOut = (id: string) => { const f = flameOf.get(id); return !!f && f.flame >= FLAME_MIN && f.since === 4; };
  const nameOf = new Map<string, string>(users.map((u: any) => [u.id, u.full_name]));
  // Jeton de la carte sur l'écran verrouillé, pour la jauge de fin de semaine (absent : notification classique).
  const cardTokenOf = new Map<string, string>(cardRows.map((c: any) => [c.user_id, c.token]));
  const tzOf = new Map<string, string | null>(users.map((u: any) => [u.id, u.timezone]));
  const plans = new Map<string, { every: boolean; days: Set<number> }>();
  objRows.forEach((o: any) => {
    // Un objectif terminé ne demande plus de séance : ses jours n'entrent plus dans le planning des rappels (avant,
    // un rappel pouvait partir un jour de repos). Quelqu'un qui n'a QUE des objectifs terminés n'a plus de rappel.
    if (o.is_completed) return;
    const p = plans.get(o.user_id) || { every: false, days: new Set<number>() };
    if (!o.training_days || o.training_days.length === 0 || o.training_days.length >= 7) p.every = true;
    else o.training_days.forEach((d: number) => p.days.add(d));
    plans.set(o.user_id, p);
  });
  const postsOf = new Map<string, Date[]>();
  updRows.forEach((u: any) => postsOf.set(u.user_id, [...(postsOf.get(u.user_id) || []), new Date(u.created_at)]));
  const objectivesOf = new Map<string, any[]>();
  objRows.forEach((o: any) => objectivesOf.set(o.user_id, [...(objectivesOf.get(o.user_id) || []), o]));
  const refsOf = new Map<string, Set<string>>();
  logRows.forEach((l: any) => refsOf.set(l.user_id, (refsOf.get(l.user_id) || new Set<string>()).add(l.ref)));
  const moments = new Map<string, any>();
  momRows.forEach((m: any) => moments.set(`${m.user_id}|${m.day}`, m));
  const friendsOf = new Map<string, string[]>();
  friendRows.forEach((f: any) => {
    friendsOf.set(f.requester_id, [...(friendsOf.get(f.requester_id) || []), f.receiver_id]);
    friendsOf.set(f.receiver_id, [...(friendsOf.get(f.receiver_id) || []), f.requester_id]);
  });
  const postedToday = (uid: string, day: string) => (postsOf.get(uid) || []).some(d => local(tzOf.get(uid), d).day === day);

  // Score d'un duel : comme la base (duel_days), les jours de Paris avec un post visible, hors récup.
  const scoreRows = updRows;
  const duelScore = (uid: string, from: number, to: number) => new Set(scoreRows
    .filter((r: any) => r.user_id === uid && r.moment !== 'recovery' && r.objectives?.visibility !== 'private')
    .map((r: any) => new Date(r.created_at))
    .filter((d: Date) => d.getTime() >= from && d.getTime() < to)
    .map((d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }))).size;
  // Série en SEMAINES (1.4, même règle que l'app : src/lib/weekly.ts). Une semaine est réussie quand le nombre de
  // jours avec une séance atteint le quota : le plus petit « par semaine » des rythmes en cours, 1 sans rythme, au
  // prorata la semaine où un rythme commence ou finit. Les jours prévus ne cassent plus rien : ils ne servent qu'à
  // choisir les jours de rappel.
  const addDay = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const quotaOf = (goals: any[], monday: string) => {
    const sunday = addDay(monday, 6);
    let quota = Infinity;
    for (const g of goals) {
      if (!(g.per_week > 0)) continue;
      const start = g.starts_at ? String(g.starts_at).slice(0, 10) : null;
      const end = g.deadline ? String(g.deadline).slice(0, 10) : null;
      if (start && start > sunday) continue;
      if (end && end < monday) continue;
      if (g.completed_at ? String(g.completed_at).slice(0, 10) < monday : g.is_completed) continue;
      let need = Math.min(g.per_week, 7);
      const from = start && start > monday ? start : monday;
      const to = end && end < sunday ? end : sunday;
      const span = clamp(daysBetween(from, to) + 1, 1, 7);
      if (span < 7) need = Math.max(1, Math.min(need, Math.round((need * span) / 7)));
      quota = Math.min(quota, need);
    }
    return quota === Infinity ? 1 : quota;
  };
  /** Semaines réussies d'affilée jusqu'à dimanche dernier, et où en est la semaine en cours. */
  const weekOf = (u: any) => {
    const L = local(u.timezone, now);
    const days = new Set((postsOf.get(u.id) || []).map(d => local(u.timezone, d).day));
    const goals = objectivesOf.get(u.id) || [];
    const count = (monday: string) => { let n = 0; for (let i = 0; i < 7; i++) if (days.has(addDay(monday, i))) n++; return n; };
    const monday = addDay(L.day, 1 - L.dow);
    const quota = quotaOf(goals, monday);
    const left = Math.max(0, quota - count(monday));
    let weeks = 0;
    // 60 jours de posts en mémoire : 7 semaines pleines au plus.
    for (let i = 1; i <= 7; i++) { const m = addDay(monday, -7 * i); if (count(m) < quotaOf(goals, m)) break; weeks++; }
    return { weeks, left, daysLeft: 8 - L.dow };
  };

  /** L'encouragement du jour, s'il y en a un : le texte remplace le taquin, l'objectif est ouvert au tap. */
  const encouragementFor = (u: any, day: string) => {
    if (u.notif_encouragement === false) return null;
    const lang = asLang(u.language);
    const t = T[lang];
    const num = (n: number) => fmt(lang, n);
    const objectives = objectivesOf.get(u.id) || [];
    const refs = refsOf.get(u.id) || new Set<string>();
    const dow = isoDowOf(day);
    const scheduledOn = (o: any, d: number) => !o.training_days || o.training_days.length === 0 || o.training_days.length >= 7 || o.training_days.includes(d);
    const label = (o: any) => `${o.emoji || ''} ${o.title}`.trim();
    // Des amis qui ont posté ces 3 derniers jours.
    const recent = (friendsOf.get(u.id) || []).filter(id => (postsOf.get(id) || []).some(d => now.getTime() - d.getTime() <= 3 * DAY)).map(id => first(nameOf.get(id))).filter(Boolean);
    const friendLine = recent.length === 1 ? fill(t.friendsPostedOne, { a: recent[0] }) : recent.length > 1 ? fill(t.friendsPostedTwo, { a: recent[0], b: recent[1] }) : '';

    let best: { o: any; ratio: number; ref: string } | null = null;
    for (const o of objectives) {
      // Un rythme hebdo (per_week) n'a pas de « presque au but » : il se termine à l'échéance, pas en passant la cible.
      if (o.is_completed || o.per_week || !(o.target_value > 0) || !scheduledOn(o, dow)) continue;
      const ratio = (o.current_value || 0) / o.target_value;
      if (ratio < 0.75 || ratio >= 1) continue;
      const ref = `${o.id}:${ratio >= 0.9 ? 90 : 75}`;
      if (!refs.has(ref) && (!best || ratio > best.ratio)) best = { o, ratio, ref };
    }
    if (best) {
      const { o } = best;
      const left = o.target_value - (o.current_value || 0);
      const pct = o.unit === '%';
      return {
        kind: 'almost', ref: best.ref, objectiveId: o.id,
        title: `⚡ ${pct ? fill(t.almostTitlePct, { left: num(left) }) : fill(t.almostTitle, { left: num(left), unit: unitLabel(lang, o.unit, left) })}`,
        body: fill(t.almostBody, { obj: label(o), cur: num(o.current_value || 0), target: num(o.target_value), pct: pct ? ' %' : '' }),
      };
    }

    const open = objectives.filter((o: any) => !o.is_completed && scheduledOn(o, dow)).pop() || objectives[objectives.length - 1];
    if (!open) return null;
    const posts = (postsOf.get(u.id) || []).map(d => local(u.timezone, d).day).sort();
    const age = u.created_at ? daysBetween(local(u.timezone, new Date(u.created_at)).day, day) : -1;
    if (posts.length === 0 && age >= 1 && age <= 14) {
      const step = age >= 7 ? 7 : age >= 3 ? 3 : 1;
      const ref = `first:${step}`;
      if (refs.has(ref)) return null;
      const copy = step === 1 ? { title: t.first1Title, body: t.first1Body } : step === 3 ? { title: t.first3Title, body: t.first3Body } : { title: t.first7Title, body: t.first7Body };
      return { kind: 'first', ref, objectiveId: open.id, title: copy.title, body: [fill(copy.body, { obj: label(open) }), friendLine].filter(Boolean).join(' ') };
    }
    if (posts.length === 0) return null;
    const lastDay = posts[posts.length - 1];
    const gap = daysBetween(lastDay, day);
    if (![3, 7, 14].includes(gap)) return null;
    // Il faut avoir RATÉ un jour prévu depuis le dernier post (un week-end de repos n'est pas un oubli).
    let missed = 0;
    for (let k = 1; k < gap; k++) {
      const d = new Date(`${lastDay}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k);
      if (objectives.some((o: any) => scheduledOn(o, isoDowOf(d.toISOString().slice(0, 10))))) missed++;
    }
    const ref = `gap:${gap}:${lastDay}`;
    if (missed === 0 || refs.has(ref)) return null;
    return {
      kind: 'comeback', ref, objectiveId: open.id,
      title: `⚡ ${gap === 3 ? t.gap3Title : gap === 7 ? t.gap7Title : t.gap14Title}`,
      body: [fill(t.momentBack, { obj: label(open) }), friendLine].filter(Boolean).join(' '),
    };
  };

  // Le rythme appris (1.6, 29/11/2026, idée de Yllan : « si la semaine dernière j'ai fait lundi, mardi, jeudi,
  // vendredi, l'app a compris que c'était ça »). Au 29/11, 29 membres sur 50 avec un objectif n'avaient choisi aucun
  // jour : ils recevaient le moment tous les jours, même ceux où ils ne s'entraînent jamais.
  //   jours : un jour de la semaine où il a posté pendant au moins 2 des 3 dernières semaines pleines. Une seule
  //     semaine ne suffit pas : une séance déplacée une fois aurait tout changé. Un changement de rythme est donc
  //     suivi en 2 semaines.
  //   il faut assez d'historique : 4 posts ou plus sur ces 3 semaines, 2 jours appris ou plus.
  //   jours choisis dans ses objectifs : ils restent TOUS, les jours appris s'y ajoutent (il s'entraîne aussi le
  //     mercredi : rappel le mercredi). Essai sur les vrais comptes le 29/11 : remplacer aurait retiré à un membre très
  //     actif 2 de ses 4 jours choisis, ceux qu'il rate justement.
  //   aucun jour choisi (rappel tous les jours jusque-là) : seulement les jours appris, s'il y en a au moins autant que
  //     de séances à faire cette semaine. Sinon tous les jours, comme avant.
  //   heure : voir LE RENDEZ-VOUS en haut du fichier (phase 55). Avant : la médiane de ses posts de CE jour de la
  //     semaine, sinon de ses posts sur 30 jours, sinon 18 h, à 30 minutes près au hasard.
  // Les posts « récup » (jour de repos) ne comptent ni pour les jours ni pour l'heure.
  const sessionsOf = new Map<string, Date[]>();
  updRows.forEach((r: any) => {
    if (r.moment === 'recovery') return;
    sessionsOf.set(r.user_id, [...(sessionsOf.get(r.user_id) || []), new Date(r.created_at)]);
  });
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  /** Les jours de rappel de chacun, et d'où ils viennent (pour l'essai à blanc). */
  const DOW = ['', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
  const list = (s: Set<number>) => [...s].sort().map(d => DOW[d]).join(' ');
  const rhythmOf = (u: any, plan: { every: boolean; days: Set<number> }): { days: Set<number> | null; why: string } => {
    const learned = learnedDays(u);
    if (!plan.every) {
      if (!learned) return { days: plan.days, why: `objectifs ${list(plan.days)}` };
      const both = new Set([...plan.days, ...learned]);
      return { days: both, why: `objectifs ${list(plan.days)} + appris ${list(learned)}` };
    }
    if (!learned) return { days: null, why: 'tous les jours' };
    const L = local(u.timezone, now);
    const quota = quotaOf(objectivesOf.get(u.id) || [], addDay(L.day, 1 - L.dow));
    if (learned.size < quota) return { days: null, why: `tous les jours (appris ${list(learned)}, moins que ${quota} séances)` };
    return { days: learned, why: `appris ${list(learned)}` };
  };
  function learnedDays(u: any): Set<number> | null {
    const L = local(u.timezone, now);
    const monday = addDay(L.day, 1 - L.dow);
    const from = addDay(monday, -21);
    const weeksOn = new Map<number, Set<string>>();
    let n = 0;
    for (const d of sessionsOf.get(u.id) || []) {
      const p = local(u.timezone, d);
      if (p.day < from || p.day >= monday) continue;
      n++;
      const set = weeksOn.get(p.dow) || new Set<string>();
      set.add(addDay(p.day, 1 - p.dow));
      weeksOn.set(p.dow, set);
    }
    const days = new Set([...weeksOn].filter(([, weeks]) => weeks.size >= 2).map(([dow]) => dow));
    return n >= 4 && days.size >= 2 ? days : null;
  };
  // Le rendez-vous (phase 55) : ce que la personne a choisi (créneau) et le jour où son profil a été écrit.
  const slotOf = new Map<string, string | null>(rdvRows.map((r: any) => [r.user_id, r.slot]));
  const profileDayOf = new Map<string, string | null>(rdvRows.map((r: any) => [r.user_id, r.updated_day ? String(r.updated_day).slice(0, 10) : null]));
  /** Combien de minutes tient la moitié du milieu de ces heures (tout l'écart sous 5 valeurs). */
  const spreadOf = (xs: number[]) => {
    const v = [...xs].sort((a, b) => a - b);
    if (v.length < 5) return v[v.length - 1] - v[0];
    return v[Math.floor((v.length - 1) * 0.75)] - v[Math.floor((v.length - 1) * 0.25)];
  };
  /**
   * L'heure habituelle de post (le rendez-vous tombe RDV_LEAD minutes avant), d'où elle vient, et si Reiz en est sûr :
   * true = régulier ou créneau choisi, false = heures trop variables (l'app pose la question), null = trop tôt.
   */
  const habitOn = (u: any, dow: number | null): { minutes: number; sure: boolean | null; from: string } => {
    const all = (sessionsOf.get(u.id) || []).map(d => ({ at: d.getTime(), ...local(u.timezone, d) })).sort((a, b) => b.at - a.at);
    const last10 = all.slice(0, 10).map(p => p.minutes);
    const slot = SLOTS[slotOf.get(u.id) || ''] || null;
    if (dow) {
      const same = all.filter(p => p.dow === dow).slice(0, 6).map(p => p.minutes);
      if (same.length >= 2 && spreadOf(same) <= STABLE_SPREAD) return { minutes: median(same), sure: true, from: 'même jour de la semaine' };
    }
    if (last10.length >= 3) {
      if (spreadOf(last10) <= STABLE_SPREAD) return { minutes: median(last10), sure: true, from: '10 derniers posts' };
      if (slot) {
        const inSlot = all.map(p => p.minutes).filter(x => x >= slot.from && x <= slot.to).slice(0, 10);
        return { minutes: inSlot.length ? median(inSlot) : slot.at, sure: true, from: 'créneau choisi' };
      }
      return { minutes: median(last10), sure: false, from: 'heures variables' };
    }
    if (slot) return { minutes: slot.at, sure: true, from: 'créneau choisi' };
    if (all.length > 0) return { minutes: all[0].minutes, sure: null, from: 'dernier post' };
    return { minutes: DEFAULT_SESSION, sure: null, from: 'défaut' };
  };
  /**
   * Jours de séance inconnus (avant : rappel tous les jours) : signe quand l'écart habituel entre deux séances est
   * atteint (médiane des 8 derniers écarts, sinon 7 / séances par semaine), ou quand la semaine est en jeu. Sans aucun
   * post : les jours 1, 3 et 7 après l'inscription (ceux des encouragements « first »), puis une fois par semaine.
   */
  const gapDue = (u: any, L: ReturnType<typeof local>): { due: boolean; why: string } => {
    const days = [...new Set((sessionsOf.get(u.id) || []).map(d => local(u.timezone, d).day))].sort();
    const wk = weekOf(u);
    if (wk.left > 0 && wk.left >= wk.daysLeft) return { due: true, why: 'jours inconnus, semaine en jeu' };
    if (days.length === 0) {
      const age = u.created_at ? daysBetween(local(u.timezone, new Date(u.created_at)).day, L.day) : 0;
      return { due: [0, 1, 3, 7].includes(age) || (age >= 14 && age % 7 === 0), why: `aucun post, inscrit il y a ${age} j` };
    }
    const gaps = days.slice(1).map((d, i) => daysBetween(days[i], d)).slice(-8);
    const quota = quotaOf(objectivesOf.get(u.id) || [], addDay(L.day, 1 - L.dow));
    const usual = clamp(gaps.length >= 3 ? median(gaps) : Math.round(7 / Math.max(1, quota)), 1, 7);
    const since = daysBetween(days[days.length - 1], L.day);
    return { due: since >= usual, why: `jours inconnus, écart habituel ${usual} j, dernière séance il y a ${since} j` };
  };
  // Pour l'essai à blanc (?dry=1) : pourquoi ce jour et cette heure.
  const whyOf = new Map<string, string>();

  const created: any[] = [];
  const due: { m: any; u: any; L: ReturnType<typeof local> }[] = [];
  for (const u of users) {
    const plan = plans.get(u.id);
    if (!plan) continue;                                  // pas d'objectif : rien à poster
    const L = local(u.timezone);
    let m = moments.get(`${u.id}|${L.day}`);
    if (!m) {
      // Jour de repos : plus de moment (phase 31, 31/10/2026). 8 moments « récup » envoyés, 1 post derrière : on ne
      // relance que les jours d'entraînement prévus. Poster un jour off reste possible, juste pas demandé.
      const rhythm = rhythmOf(u, plan);
      // Jours inconnus (phase 55) : plus tous les jours, l'écart habituel entre deux séances.
      const gap = rhythm.days ? null : gapDue(u, L);
      const out = flameOut(u.id);
      const trains = out || (rhythm.days ? rhythm.days.has(L.dow) : gap!.due);
      if (dry) whyOf.set(u.id, `${gap ? gap.why : rhythm.why}${out ? ', flamme qui s\'éteint ce soir' : ''}`);
      if (!trains) continue;
      // Semaine déjà tenue (phase 55) : pas de rendez-vous, sauf duel en cours. Avant, il était tiré puis écarté à
      // l'envoi ; maintenant que les posts d'amis attendent le rendez-vous, ils redeviennent de simples nouvelles.
      if (!out && weekOf(u).left <= 0 && !duelRows.some((d: any) => d.challenger_id === u.id || d.opponent_id === u.id)) {
        if (dry) whyOf.set(u.id, `${whyOf.get(u.id)}, semaine déjà tenue`);
        continue;
      }
      // Le rendez-vous : 15 minutes avant son heure habituelle, toujours la même (plus de tirage au hasard).
      const habit = habitOn(u, L.dow);
      if (dry) whyOf.set(u.id, `${whyOf.get(u.id)}, heure ${habit.from}`);
      let minutes = clamp(habit.minutes - RDV_LEAD, WINDOW_FROM, WINDOW_TO);
      // Objectif créé dans la journée, heure déjà passée : dans 5 minutes si on est encore dans la fenêtre.
      if (minutes <= L.minutes) minutes = L.minutes + 5 <= WINDOW_TO ? L.minutes + 5 : -1;
      if (minutes < 0) continue;
      const at = new Date(L.midnight + minutes * 60 * 1000).toISOString();
      // learned_at : l'heure apprise, que l'arrivée à la salle peut déplacer puis rendre (rdv_arrive).
      m = { user_id: u.id, day: L.day, kind: 'session', at, learned_at: at, sent_at: null };
      created.push(m);
    }
    if (!m.sent_at && new Date(m.at).getTime() <= now.getTime()) due.push({ m, u, L });
  }

  // Ce que Reiz a compris de chacun (phase 55), écrit une fois par jour : l'app le montre dans Réglages et pose la
  // petite question « le matin, le midi, le soir » à ceux dont les heures bougent trop (sure = false). Le créneau
  // choisi (slot) n'est jamais écrit ici.
  const profiles: any[] = [];
  for (const u of users) {
    const plan = plans.get(u.id);
    if (!plan) continue;
    const L = local(u.timezone);
    if (profileDayOf.get(u.id) === L.day) continue;
    const habit = habitOn(u, null);
    const rhythm = rhythmOf(u, plan);
    profiles.push({
      user_id: u.id, minutes: clamp(habit.minutes - RDV_LEAD, WINDOW_FROM, WINDOW_TO), sure: habit.sure,
      days: rhythm.days ? [...rhythm.days].sort((a, b) => a - b) : null, source: habit.from,
      updated_day: L.day, updated_at: now.toISOString(),
    });
  }
  if (!dry && profiles.length > 0) {
    const { error } = await supabase.from('rdv_profile').upsert(profiles, { onConflict: 'user_id' });
    if (error) console.error('rdv_profile non écrit', error.message);
  }

  // Réserver d'abord, envoyer ensuite. Un update par jour local (un seul la plupart du temps) note sent_at sur les
  // moments encore libres et rend ceux qu'il a pris : deux passages qui se chevauchent ne prennent jamais le même, et
  // si la fonction tombe en route, rien ne repart 5 minutes plus tard.
  let mine = due;
  if (!dry) {
    if (created.length > 0) {
      const { error } = await supabase.from('moments').upsert(created, { onConflict: 'user_id,day', ignoreDuplicates: true });
      if (error) console.error('moments tirés non écrits', error.message);
    }
    const reservedAt = new Date().toISOString();
    const taken = new Set<string>();
    for (const day of new Set(due.map(d => d.m.day as string))) {
      const { data, error } = await supabase.from('moments').update({ sent_at: reservedAt })
        .eq('day', day).in('user_id', due.filter(d => d.m.day === day).map(d => d.u.id)).is('sent_at', null).select('user_id, day');
      if (error) { console.error('réservation impossible', error.message); continue; }
      (data || []).forEach((r: any) => taken.add(`${r.user_id}|${r.day}`));
    }
    mine = due.filter(d => taken.has(`${d.u.id}|${d.m.day}`));
  }

  const pushes: any[] = [];
  const logs: { user_id: string; kind: string; ref: string }[] = [];
  const done: { user_id: string; day: string; skipped: string | null }[] = [];
  const retry: { user_id: string; day: string }[] = [];
  /** Un envoi raté : le moment est libéré pour le prochain passage pendant 30 minutes après l'heure prévue, puis abandonné. */
  const failed = (user_id: string, day: string, at: string) => {
    if (now.getTime() - new Date(at).getTime() < RETRY_MS) retry.push({ user_id, day });
    else done.push({ user_id, day, skipped: 'push_failed' });
  };
  // Réglages du membre (phase 59) : pause ou rappels coupés, le moment du jour est passé sans rien envoyer.
  const blockedMoment = await pushBlocked(supabase, mine.map(d => d.u.id), 'reminders');
  // Le try enveloppe chaque personne : une erreur pour l'une n'emporte pas les autres, son moment sera réessayé.
  for (const { m, u, L } of mine) try {
    if (blockedMoment.has(u.id)) { done.push({ user_id: u.id, day: m.day, skipped: 'no_push' }); continue; }
    if (postedToday(u.id, L.day)) { done.push({ user_id: u.id, day: m.day, skipped: 'posted' }); continue; }
    const cardToken = cardTokenOf.get(u.id) || null;
    if (!u.push_token && !cardToken) { done.push({ user_id: u.id, day: m.day, skipped: 'no_push' }); continue; }
    const lang = asLang(u.language);
    const t = T[lang];
    const session = m.kind === 'session';
    const posted = (friendsOf.get(u.id) || []).filter(id => postedToday(id, L.day)).map(id => first(nameOf.get(id))).filter(Boolean);
    const social = posted.length === 0 ? '' : fill(posted.length > 1 ? t.momentFriends : t.momentFriendsOne, { names: names(lang, posted.slice(0, 2)) });
    const line = pick(session ? t.momentSession : t.momentRecovery, `${u.id}${m.day}`);
    const duel = duelRows.find((d: any) => d.challenger_id === u.id || d.opponent_id === u.id);
    let duelText: { title: string; body: string } | null = null;
    if (duel) {
      const other = duel.challenger_id === u.id ? duel.opponent_id : duel.challenger_id;
      const from = new Date(duel.starts_at).getTime();
      const to = new Date(duel.ends_at).getTime();
      const mine = duelScore(u.id, from, to);
      const theirs = duelScore(other, from, to);
      duelText = {
        title: fill(t.dailyDuelTitle, { who: first(nameOf.get(other)) || t.someone }),
        body: fill(mine < theirs ? t.dailyDuelBehind : mine > theirs ? t.dailyDuelAhead : t.dailyDuelTie, { mine, theirs }),
      };
    }
    // Semaine en jeu : il reste autant de séances à faire que de jours dans la semaine. Passe devant l'encouragement.
    const wk = weekOf(u);
    // Semaine tenue : plus de rappel jusqu'au lundi (un duel en cours garde le sien).
    // Arrivé à sa salle : le rendez-vous part quand même (séance en plus, il est là pour s'entraîner).
    const flameNow = flameOut(u.id) ? flameOf.get(u.id)!.flame : 0;
    if (wk.left <= 0 && !duelText && !m.arrived_at && !flameNow) { done.push({ user_id: u.id, day: m.day, skipped: 'week_done' }); continue; }
    // Arrivé à sa salle (rdv_arrive) : « Tu es à la salle. Léa et Tom ont déjà posté. Ta photo du jour ? » passe devant tout.
    const gym = m.arrived_at ? { title: t.rdvGymTitle, body: [social, t.rdvGymBody].filter(Boolean).join(' ') } : null;
    // La flamme qui s'éteint ce soir passe juste après la salle : c'est ce qu'on risque de perdre aujourd'hui.
    const flameText = !gym && flameNow ? { title: fill(t.flameOutTitle, { n: flameNow }), body: [t.flameOutBody, social].filter(Boolean).join(' ') } : null;
    const atRisk = !gym && !flameText && !duelText && session && wk.left > 0 && wk.left >= wk.daysLeft;
    const atStake = atRisk && wk.weeks >= 2;
    const enc = !gym && !flameText && !duelText && !atRisk && session ? encouragementFor(u, L.day) : null;
    // Le journal des encouragements n'est écrit que si la notification part vraiment (plus bas).
    const encLog = enc ? { user_id: u.id as string, kind: enc.kind, ref: enc.ref } : null;
    const riskText = atRisk ? {
      // Une série d'au moins 2 semaines : c'est elle qu'on annonce en jeu.
      title: atStake ? fill(t.dailyStreakTitle, { n: wk.weeks }) : t.weekRiskTitle,
      body: [wk.left === 1 ? t.weekRiskBodyOne : fill(t.weekRiskBody, { n: wk.left }), social].filter(Boolean).join(' '),
    } : null;
    const special = gym || flameText || duelText || enc || riskText;
    const title = special ? special.title : session ? t.momentSessionTitle : t.momentRecoveryTitle;
    const body = special ? special.body : [line, social].filter(Boolean).join(' ');
    // La carte du jour : 15 minutes sur l'écran verrouillé (jamais au-delà de minuit), si l'iPhone a donné son jeton et
    // qu'une séance est due. 08/12/2026 : avant, elle allait jusqu'à minuit (« 3:46:… restant », coupé et incompris).
    // Titre toujours court (« Ta séance du jour ») : la carte coupe tout ce qui dépasse une ligne ; l'alerte garde le texte complet.
    const deadline = Math.min(now.getTime() + DAY_CARD_MS, L.midnight + DAY);
    const wantsCard = session && wk.left > 0 && !!cardToken && deadline - now.getTime() > 2 * 60 * 1000;
    const card = {
      deadline,
      title: t.dayCardTitle,
      subtitle: wk.left === 1 ? t.weekCardTitleOne : fill(t.weekCardTitle, { n: wk.left }),
      alertTitle: title, alertBody: body,
    };
    // Une carte déjà affichée (post d'ami plus tôt) : mise à jour, jamais une seconde carte.
    const updated = wantsCard && !dry ? await updateRunningWeekCard(u.id, card) : null;
    const carded = updated !== null ? updated
      : wantsCard && !dry && await startWeekCard({ userId: u.id, token: cardToken!, lang, ...card, remaining: t.cardRemaining });
    const kind = gym ? 'salle' : flameText ? 'flamme' : duelText ? 'duel' : enc?.kind ?? (atRisk ? 'semaine en jeu' : m.kind);
    if (dry) pushes.push({ _who: u.full_name, _kind: `${kind}, ${wantsCard ? 'carte' : u.push_token ? 'notification' : 'rien'}, reste ${wk.left}`, title, body });
    // Carte acceptée par Apple : son alerte suffit, le moment est réglé. Sans jeton classique et sans carte : rien à envoyer.
    else if (carded) { if (encLog) logs.push(encLog); done.push({ user_id: u.id, day: m.day, skipped: null }); }
    else if (!u.push_token) done.push({ user_id: u.id, day: m.day, skipped: 'no_push' });
    // Notification classique : réglée plus bas, selon la réponse d'Expo.
    else pushes.push({
      to: u.push_token,
      title,
      body,
      sound: 'default',
      // Taper la notification ouvre directement la publication, en mode moment.
      data: { type: 'moment', kind: m.kind, ...(enc ? { objective_id: enc.objectiveId } : {}) },
      _who: u.full_name,
      _kind: kind,
      _user: u.id, _day: m.day, _at: m.at, _enc: encLog,
    });
  } catch (e) {
    console.error('moment en erreur', u.id, e);
    failed(u.id, m.day, m.at);
  }

  if (dry) {
    const soon = created.concat(momRows.filter((x: any) => !x.sent_at))
      .map((x: any) => ({ user: nameOf.get(x.user_id), kind: x.kind, at: new Date(x.at).toLocaleString('fr-FR', { timeZone: local(tzOf.get(x.user_id)).zone }), why: whyOf.get(x.user_id) }));
    // Le rythme de chacun, même ceux qui n'ont pas de moment aujourd'hui (jour de repos appris).
    const rhythm = users.filter((u: any) => plans.has(u.id)).map((u: any) => ({ user: u.full_name, days: rhythmOf(u, plans.get(u.id)!).why }));
    const rdv = profiles.map((p: any) => ({ user: nameOf.get(p.user_id), heure: `${Math.floor(p.minutes / 60)} h ${String(p.minutes % 60).padStart(2, '0')}`, sure: p.sure, from: p.source, days: p.days }));
    return new Response(JSON.stringify({ created: created.length, due: due.length, pushes: pushes.map(p => ({ user: p._who, kind: p._kind, title: p.title, body: p.body })), moments: soon, rhythm, rdv }, null, 2), { headers: { 'Content-Type': 'application/json' } });
  }
  // Envoi des notifications classiques (sendExpo ne lève jamais d'erreur), puis chaque moment est réglé selon la
  // réponse d'Expo. La pastille : les non lues de chacun, plus celle-ci (le moment n'est pas une ligne de l'Activité).
  const badge = await unreadCounts(supabase, pushes.map(p => p._user));
  const results = await sendExpo(pushes.map((p): PushMessage => ({ to: p.to, title: p.title, body: p.body, sound: p.sound, badge: (badge.get(p._user) || 0) + 1, data: p.data })));
  const dead: string[] = [];
  let sent = 0;
  pushes.forEach((p, i) => {
    const r = results[i];
    if (r?.ok) { sent++; if (p._enc) logs.push(p._enc); done.push({ user_id: p._user, day: p._day, skipped: null }); }
    // Jeton mort : effacé plus bas, le moment est écarté comme pour quelqu'un sans notifications.
    else if (r?.dead) { dead.push(p.to); done.push({ user_id: p._user, day: p._day, skipped: 'no_push' }); }
    // Échec passager (Expo en panne, réseau).
    else failed(p._user, p._day, p._at);
  });
  await forgetDeadTokens(supabase, dead);
  const wrote = (what: string, res: { error: { message: string } | null }) => { if (res.error) console.error(what, res.error.message); };
  if (logs.length > 0) wrote('journal des encouragements', await supabase.from('encouragement_log').insert(logs));
  // sent_at est déjà noté (réservation) : il reste la raison de ceux qui ont été écartés, et à libérer les échecs.
  for (const d of done) {
    if (d.skipped) wrote('moment écarté', await supabase.from('moments').update({ skipped: d.skipped }).eq('user_id', d.user_id).eq('day', d.day));
  }
  for (const r of retry) wrote('moment non libéré', await supabase.from('moments').update({ sent_at: null }).eq('user_id', r.user_id).eq('day', r.day));
  const skipped = done.filter(d => d.skipped).length;
  return new Response(`Moments : ${created.length} tirés, ${sent} notifications et ${done.length - skipped - sent} cartes envoyées, ${skipped} écartés, ${retry.length} à réessayer`);
});
