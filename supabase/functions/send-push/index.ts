import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { T, asLang, fill, num, unit, locale, isDefaultPlace, duelResult, names as nameList, type Lang } from './texts.ts';
import { sendExpo, forgetDeadTokens, pushBlocked, familyOf } from './push.ts';

// Point d'envoi unique des notifications push.
// Chaque événement social (réaction, commentaire, post d'un ami...) est d'abord
// écrit dans la table `notifications` par un trigger SQL. Le webhook de cette
// table appelle ensuite cette fonction, qui rédige le texte et envoie le push.
// L'anti-doublon est fait en base (dedupe_key unique) : liker, enlever puis
// reliker le même post ne crée pas de nouvelle ligne, donc pas de nouveau push.
//
// Audit du 30/11/2026 : la réponse d'Expo est lue. Notification vraiment partie : la ligne reçoit pushed_at
// (colonne de la phase 44). Jeton mort : il est effacé de users. Autre refus : réponse 502, rien n'est noté.

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SERVICE_KEY')!
);

// Délai pendant lequel on ne renvoie pas de push pour la même personne sur le
// même post (plusieurs emojis d'affilée = une seule alerte).
const THROTTLE_MIN = 10;

// Moins de notifications, et des meilleures (chantier 4 du 30/10/2026, d'après le back-office : 4 par jour en
// moyenne, un record à 36, 1 sur 5 la nuit, près d'un « X a posté » sur 3 moins d'une heure après le précédent).
// La ligne reste toujours dans l'Activité et compte dans la pastille : seule la sonnerie est retenue.
//   heures calmes  minuit à 7 h 30 à l'heure de celui qui reçoit (users.timezone), sauf le duo (une heure pour poster)
//   regroupement   un post d'ami moins de 45 min après un autre QUI A SONNÉ ne sonne pas ; le suivant dit « et 2 autres posts »
//   plafond        au-delà de 8 notifications dans sa journée, posts d'amis, réactions et « à la salle » ne sonnent plus
//                  (commentaires, réponses, demandes d'ami, défis et duos sonnent toujours)
// 01/12/2026 (Yllan) : les heures calmes commencent à minuit. Avant : 22 h 30. 24 h = minuit, la condition
// « minutes >= QUIET_FROM » ne vaut donc jamais : seul le créneau de minuit à QUIET_TO reste silencieux.
const QUIET_FROM = 24 * 60;
const QUIET_TO = 7 * 60 + 30;
const FRIEND_POST_GAP_MIN = 45;
// Deux amis qui postent presque en même temps : le premier n'a pas encore fini de sonner quand le second arrive.
const FRIEND_POST_RACE_SEC = 10;
const DAILY_CAP = 8;
const CAPPED_TYPES = ['friend_post', 'reaction', 'comment_like', 'at_gym', 'tag_endorse', 'friend_accept', 'friend_joined'];

/** Minutes depuis minuit et minuit en UTC, à l'heure de `tz` (Paris si le fuseau est absent ou inconnu). */
function localClock(tz?: string | null) {
  const now = new Date();
  for (const zone of [tz || 'Europe/Paris', 'Europe/Paris']) {
    try {
      const local = new Date(now.toLocaleString('en-US', { timeZone: zone }));
      const offset = local.getTime() - now.getTime();
      const midnight = new Date(local); midnight.setHours(0, 0, 0, 0);
      const pad = (x: number) => String(x).padStart(2, '0');
      const day = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`;
      return { minutes: local.getHours() * 60 + local.getMinutes(), midnightISO: new Date(midnight.getTime() - offset).toISOString(), day };
    } catch { /* fuseau inconnu : Paris */ }
  }
  return { minutes: 12 * 60, midnightISO: now.toISOString(), day: now.toISOString().slice(0, 10) };
}

const clip = (t: string | null | undefined, n = 60) => {
  if (!t) return '';
  const one = t.replace(/\s+/g, ' ').trim();
  return one.length > n ? one.substring(0, n - 1) + '…' : one;
};

// ---------- Activité en direct du duo (iOS 17.2 et plus) ----------
// Quand un ami t'identifie dans sa séance, Apple affiche sur ton écran verrouillé et dans la Dynamic Island une carte
// « Hugo t'attend 🤝 » avec le compte à rebours de l'heure du duo. Le serveur l'envoie directement à Apple (APNs),
// avec le jeton « push-to-start » de l'iPhone (table live_activity_tokens) et la clé APNs du compte développeur
// (secrets APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID). Sans clé ou sans jeton : la notification classique, comme avant.
const BUNDLE_ID = 'com.yllan.reiz';
const DUO_WINDOW_MS = 60 * 60 * 1000;
let apnsJwt: { token: string; at: number } | null = null;

const b64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function apnsToken(): Promise<string | null> {
  const pem = Deno.env.get('APNS_KEY'), kid = Deno.env.get('APNS_KEY_ID'), iss = Deno.env.get('APNS_TEAM_ID');
  if (!pem || !kid || !iss) return null;
  // Apple accepte un même jeton pendant une heure : on le refait toutes les 50 minutes.
  if (apnsJwt && Date.now() - apnsJwt.at < 50 * 60 * 1000) return apnsJwt.token;
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64url(JSON.stringify({ alg: 'ES256', kid }));
  const claims = b64url(JSON.stringify({ iss, iat: Math.floor(Date.now() / 1000) }));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`)));
  apnsJwt = { token: `${head}.${claims}.${b64url(sig)}`, at: Date.now() };
  return apnsJwt.token;
}

type DuoExtras = { updateId: string; countLabel?: string; initials: string[]; moreCount: number };

/** Lance la carte du duo sur l'iPhone de l'ami identifié. true = Apple l'a acceptée (pas besoin de la notification classique). */
async function startDuoActivity(lang: Lang, timeZone: string, recipientId: string, actorId: string, name: string, objLabel: string, postedAt: string, extras: DuoExtras): Promise<boolean> {
  try {
    const { data } = await supabase.from('live_activity_tokens').select('token').eq('user_id', recipientId).maybeSingle();
    if (!data?.token) return false;
    const deadline = new Date(postedAt).getTime() + DUO_WINDOW_MS;
    if (!Number.isFinite(deadline) || deadline - Date.now() < 2 * 60 * 1000) return false; // moins de 2 min : pas de carte
    const jwt = await apnsToken();
    if (!jwt) return false;
    const first = name.split(' ')[0];
    const t = T[lang];
    const contentState = {
      title: fill(t.cardTitle, { first }),
      subtitle: objLabel || t.cardSubtitle,
      timerEndDateInMilliseconds: deadline,
      imageName: 'reiz_logo',
      dynamicIslandImageName: 'reiz_logo',
    };
    // L'heure du post (« 18:42 »), à l'heure de celui qui reçoit la carte, en haut à droite.
    const timeLabel = new Intl.DateTimeFormat(locale(lang), { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(postedAt));
    const payload = {
      aps: {
        timestamp: Math.floor(Date.now() / 1000),
        event: 'start',
        'stale-date': Math.floor(deadline / 1000),
        'content-state': contentState,
        'attributes-type': 'LiveActivityAttributes',
        attributes: {
          name: 'duo',
          backgroundColor: '0A0A0A',
          titleColor: 'FFFFFF',
          subtitleColor: 'FFFFFFB3',
          progressViewTint: 'FFFFFF',
          progressViewLabelColor: 'FFFFFF',
          deepLinkUrl: `duo/${actorId}`,
          timerType: 'digital',
          imagePosition: 'right',
          // Ajouts Reiz, lus par la carte (plugins/live-activity/LiveActivityWidget.swift).
          startDateInMilliseconds: new Date(postedAt).getTime(),
          countLabel: extras.countLabel,
          initials: extras.initials,
          moreCount: extras.moreCount,
          timeLabel,
          // « restant » à côté du compte à rebours, dans la langue de celui qui reçoit (carte de la version 1.1).
          remainingLabel: t.cardRemaining,
        },
        alert: {
          title: fill(t.duoTagTitle, { name: first }),
          body: objLabel ? fill(t.cardAlertBodyObj, { obj: objLabel }) : t.cardAlertBody,
          sound: 'default',
        },
      },
    };
    const res = await fetch(`https://api.push.apple.com/3/device/${data.token}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${jwt}`,
        'apns-topic': `${BUNDLE_ID}.push-type.liveactivity`,
        'apns-push-type': 'liveactivity',
        'apns-priority': '10',
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      // Suivi de la carte : live-activity-tick la fera passer à l'orange puis au rouge, et la fermera.
      await supabase.from('live_activity_runs').upsert({
        update_id: extras.updateId, user_id: recipientId, deadline: new Date(deadline).toISOString(),
        content: contentState, author_name: name, phase: 'vert', update_token: null, lang,
      }, { onConflict: 'update_id,user_id' });
      return true;
    }
    const reason = (await res.json().catch(() => ({})))?.reason || res.status;
    console.error('live activity refusée', reason);
    // Jeton périmé (app supprimée, autre iPhone) : on l'oublie.
    if (res.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') {
      await supabase.from('live_activity_tokens').delete().eq('user_id', recipientId);
    }
    return false;
  } catch (e) {
    console.error('live activity', e);
    return false;
  }
}

/**
 * Les amis qui ont posté aujourd'hui (celui qui vient de poster en premier), si celui qui reçoit n'a pas encore posté
 * et que sa séance est attendue aujourd'hui : notify-moment a tiré son rappel du jour (table moments), et sa semaine
 * n'est pas déjà faite. Sinon null : la notification garde son texte habituel (« Léa a posté : ... »).
 */
async function circlePostedToday(recipientId: string, actorId: string | null, actorName: string,
  clock: { midnightISO: string; day: string }): Promise<string[] | null> {
  const { data: moment } = await supabase.from('moments').select('skipped')
    .eq('user_id', recipientId).eq('day', clock.day).limit(1).maybeSingle();
  if (!moment || (moment as any).skipped === 'week_done') return null;
  const { count: mine, error } = await supabase.from('updates').select('id', { count: 'exact', head: true })
    .eq('user_id', recipientId).gte('created_at', clock.midnightISO);
  if (error || (mine || 0) > 0) return null;
  const { data: rows } = await supabase.from('notifications').select('actor_id, created_at')
    .eq('recipient_id', recipientId).eq('type', 'friend_post').gte('created_at', clock.midnightISO)
    .order('created_at', { ascending: false }).limit(50);
  const others = [...new Set(((rows || []) as { actor_id: string | null }[]).map(r => r.actor_id).filter(id => id && id !== actorId))] as string[];
  const { data: people } = others.length
    ? await supabase.from('users').select('id, full_name').in('id', others)
    : { data: [] as { id: string; full_name: string }[] };
  const first = (full?: string | null) => (full || '').trim().split(/\s+/)[0] || '';
  const list = [first(actorName) || actorName, ...others.map(id => first((people || []).find((p: any) => p.id === id)?.full_name))].filter(Boolean);
  return list.length ? list : null;
}

/**
 * Le rendez-vous (phase 55, 11/12/2026). Yllan : la notification « Et toi ? » partait à l'heure de l'AMI (sa mère le
 * midi, lui le soir), et chaque nouveau post d'ami la relançait. Maintenant, pour celui qui reçoit :
 *   jour de séance, avant son rendez-vous (notify-moment pas encore parti) : silence. Le post est gardé dans
 *     l'Activité et le rendez-vous dira « Léa et Tom ont déjà posté ».
 *   après son rendez-vous, s'il n'a pas posté : le PREMIER post d'ami sonne (« Hugo vient de poster. Et toi ? »), les
 *     suivants mettent la carte à jour sans son et sans relancer son compte à rebours.
 *   il a posté, jour sans séance, semaine faite : la simple nouvelle « Léa a posté », comme avant.
 * false = la règle d'avant (« Léa a posté aujourd'hui. Et toi ? » à chaque post), code intact (circlePostedToday).
 */
const RENDEZ_VOUS = true;

type RdvState = { mode: 'plain' } | { mode: 'hold' } | { mode: 'after'; first: boolean; names: string[] };

/** Où en est celui qui reçoit par rapport à son rendez-vous du jour (voir RENDEZ_VOUS). */
async function rdvState(recipientId: string, notificationId: string, actorId: string | null, actorName: string,
  clock: { midnightISO: string; day: string }): Promise<RdvState> {
  const { data: moment, error: momentError } = await supabase.from('moments').select('sent_at, skipped, at')
    .eq('user_id', recipientId).eq('day', clock.day).limit(1).maybeSingle();
  if (momentError || !moment || (moment as any).skipped === 'week_done') return { mode: 'plain' };
  const { count: mine, error } = await supabase.from('updates').select('id', { count: 'exact', head: true })
    .eq('user_id', recipientId).gte('created_at', clock.midnightISO);
  if (error || (mine || 0) > 0) return { mode: 'plain' };
  const sentAt = (moment as any).sent_at as string | null;
  // Retenu seulement si le rendez-vous doit encore partir (30 minutes de marge pour le passage de notify-moment). Audit
  // du 16/12 : un rendez-vous que notify-moment ne traite pas (plus aucun objectif en cours) n'avait jamais de sent_at,
  // et plus aucun post d'ami ne sonnait chez cette personne jusqu'à minuit.
  if (!sentAt) {
    const at = Date.parse((moment as any).at ?? '');
    return Number.isFinite(at) && at > Date.now() - 30 * 60 * 1000 ? { mode: 'hold' } : { mode: 'plain' };
  }
  const { count: rang } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
    .eq('recipient_id', recipientId).eq('type', 'friend_post').neq('id', notificationId).gte('pushed_at', sentAt);
  const names = await friendsPostedToday(recipientId, actorId, actorName, clock);
  return { mode: 'after', first: (rang || 0) === 0, names: names.length ? names : [actorName] };
}

/** Les prénoms des amis qui ont posté aujourd'hui, celui qui vient de poster en premier. */
async function friendsPostedToday(recipientId: string, actorId: string | null, actorName: string, clock: { midnightISO: string }): Promise<string[]> {
  const { data: rows } = await supabase.from('notifications').select('actor_id, created_at')
    .eq('recipient_id', recipientId).eq('type', 'friend_post').gte('created_at', clock.midnightISO)
    .order('created_at', { ascending: false }).limit(50);
  const others = [...new Set(((rows || []) as { actor_id: string | null }[]).map(r => r.actor_id).filter(id => id && id !== actorId))] as string[];
  const { data: people } = others.length
    ? await supabase.from('users').select('id, full_name').in('id', others)
    : { data: [] as { id: string; full_name: string }[] };
  const first = (full?: string | null) => (full || '').trim().split(/\s+/)[0] || '';
  return [first(actorName) || actorName, ...others.map(id => first((people || []).find((p: any) => p.id === id)?.full_name))].filter(Boolean);
}

/** Marque d'une carte « semaine » dans live_activity_runs.author_name (la même que notify-moment). */
const WEEK_CARD = '#semaine';
/** Durée de la carte « ton cercle a posté ». */
const CIRCLE_CARD_MS = 15 * 60 * 1000;

/**
 * La carte « ton cercle a posté » sur l'écran verrouillé, avec un compte à rebours de 15 minutes (07/12/2026, Yllan :
 * « jusqu'à minuit c'est trop long »), jamais au-delà de minuit à l'heure de celui qui reçoit.
 *   déjà une carte affichée (rappel du jour ou post d'ami précédent) : on la met à jour avec le nouveau texte et
 *     l'alerte, si l'iPhone a rendu son jeton de mise à jour ; sinon la notification classique (jamais deux cartes).
 *     Le compte à rebours repart pour 15 minutes, sauf celui du rappel du jour, qui garde son minuit.
 *   aucune carte : on en lance une avec le jeton « push-to-start » (live_activity_tokens)
 * Rend 'start' ou 'update' si Apple a accepté, null sinon.
 */
async function circleCard(lang: Lang, recipientId: string, clock: { midnightISO: string }, alertTitle: string, alertBody: string, cardTitle: string, quiet = false): Promise<'start' | 'update' | null> {
  try {
    const midnight = new Date(clock.midnightISO).getTime() + 24 * 3600 * 1000;
    let deadline = Math.min(Date.now() + CIRCLE_CARD_MS, midnight);
    if (deadline - Date.now() < 2 * 60 * 1000) return null; // moins de 2 minutes avant minuit : pas de carte
    const t = T[lang];
    const alert = { title: alertTitle, body: alertBody, sound: 'default' };
    const { data: running } = await supabase.from('live_activity_runs').select('update_id, update_token, deadline')
      .eq('user_id', recipientId).eq('author_name', WEEK_CARD).gt('deadline', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    const jwt = await apnsToken();
    if (!jwt) return null;
    const apns = (device: string, aps: Record<string, unknown>) => fetch(`https://api.push.apple.com/3/device/${device}`, {
      method: 'POST',
      headers: { authorization: `bearer ${jwt}`, 'apns-topic': `${BUNDLE_ID}.push-type.liveactivity`, 'apns-push-type': 'liveactivity', 'apns-priority': '10', 'content-type': 'application/json' },
      body: JSON.stringify({ aps }),
    });
    if (running) {
      const r = running as { update_id: string; update_token: string | null; deadline: string };
      if (!r.update_token) return null;
      // Discret (phase 55) : le compte à rebours ne repart pas, et rien ne sonne.
      deadline = quiet ? new Date(r.deadline).getTime() : Math.max(deadline, new Date(r.deadline).getTime());
      const contentState = { title: cardTitle, subtitle: t.circleCardSubtitle, timerEndDateInMilliseconds: deadline, imageName: 'reiz_logo', dynamicIslandImageName: 'reiz_logo' };
      const res = await apns(r.update_token, { timestamp: Math.floor(Date.now() / 1000), event: 'update', 'stale-date': Math.floor(deadline / 1000), 'content-state': contentState, ...(quiet ? {} : { alert }) });
      if (!res.ok) { console.error('carte cercle, mise à jour refusée', (await res.json().catch(() => ({})))?.reason || res.status); return null; }
      await supabase.from('live_activity_runs').update({ content: contentState, deadline: new Date(deadline).toISOString() }).eq('update_id', r.update_id).eq('user_id', recipientId);
      return 'update';
    }
    if (quiet) return null; // discret : jamais de nouvelle carte
    const contentState = { title: cardTitle, subtitle: t.circleCardSubtitle, timerEndDateInMilliseconds: deadline, imageName: 'reiz_logo', dynamicIslandImageName: 'reiz_logo' };
    const { data: tok } = await supabase.from('live_activity_tokens').select('token').eq('user_id', recipientId).maybeSingle();
    if (!tok?.token) return null;
    const res = await apns(tok.token, {
      timestamp: Math.floor(Date.now() / 1000),
      event: 'start',
      'stale-date': Math.floor(deadline / 1000),
      'content-state': contentState,
      'attributes-type': 'LiveActivityAttributes',
      attributes: {
        name: 'semaine', backgroundColor: '0A0A0A', titleColor: 'FFFFFF', subtitleColor: 'FFFFFFB3', progressViewTint: 'FFFFFF', progressViewLabelColor: 'FFFFFF',
        // Toucher la carte ouvre la publication (App.tsx : reiz://post). La jauge se vide jusqu'à minuit.
        deepLinkUrl: 'post', timerType: 'digital', imagePosition: 'right',
        startDateInMilliseconds: Date.now(), remainingLabel: t.cardRemaining,
      },
      alert,
    });
    if (!res.ok) {
      const reason = (await res.json().catch(() => ({})))?.reason || res.status;
      console.error('carte cercle refusée', reason);
      if (res.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') await supabase.from('live_activity_tokens').delete().eq('user_id', recipientId);
      return null;
    }
    // Même suivi que la carte du jour : live-activity-tick la ferme dès que la personne a posté, et à minuit.
    await supabase.from('live_activity_runs').insert({
      update_id: crypto.randomUUID(), user_id: recipientId, deadline: new Date(deadline).toISOString(),
      content: contentState, author_name: WEEK_CARD, phase: 'vert', update_token: null, lang,
    });
    return 'start';
  } catch (e) {
    console.error('carte cercle', e);
    return null;
  }
}

Deno.serve(async (req) => {
  const expected = Deno.env.get('WEBHOOK_SECRET');
  // Sans mot de passe défini, on refuse (audit du 16/12) : avant, tout le monde pouvait déclencher l'envoi.
  if (!expected || req.headers.get('x-webhook-secret') !== expected) {
    return new Response('Unauthorized', { status: 401 });
  }

  const payload = await req.json();
  const n = payload.record;
  if (!n?.recipient_id) return new Response('ok');

  // Les nouveaux objectifs vont dans le fil d'activité seulement : un push à
  // chaque objectif créé ferait trop de bruit.
  if (n.type === 'new_objective') return new Response('skip');

  // Anti-rafale : une personne qui réagit avec 5 emojis en 10 secondes = 1 push.
  if (['reaction', 'comment_like', 'comment', 'reply'].includes(n.type)) {
    const since = new Date(Date.now() - THROTTLE_MIN * 60 * 1000).toISOString();
    let q = supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_id', n.recipient_id)
      .eq('actor_id', n.actor_id)
      .eq('type', n.type)
      // Seulement les lignes ANTÉRIEURES : deux réactions quasi simultanées ne
      // doivent pas s'annuler mutuellement (sinon zéro push au lieu d'un).
      .lt('created_at', n.created_at)
      .gte('created_at', since);
    q = n.update_id ? q.eq('update_id', n.update_id) : q;
    const { count } = await q;
    if ((count || 0) > 0) return new Response('throttled');
  }

  const [recipientRes, actorRes, updateRes] = await Promise.all([
    supabase.from('users').select('push_token, language, timezone').eq('id', n.recipient_id).single(),
    n.actor_id
      ? supabase.from('users').select('full_name').eq('id', n.actor_id).single()
      : Promise.resolve({ data: null }),
    n.update_id
      ? supabase.from('updates').select('caption, progress_value, created_at, with_user_ids, objective_id, objectives(emoji, title, unit, target_value)').eq('id', n.update_id).single()
      : Promise.resolve({ data: null }),
  ]);

  const token = recipientRes.data?.push_token;
  // Le duo peut passer par l'Activité en direct même sans jeton de notification classique.
  if (!token && n.type !== 'duo_tag') return new Response('no token');
  // Réglages du membre (phase 59) : pause, famille coupée, auteur en sourdine. La ligne reste dans l'Activité.
  if ((await pushBlocked(supabase, [n.recipient_id], familyOf(n.type), n.actor_id)).size > 0) return new Response('settings');

  // Duo : celui qui reçoit a déjà posté en identifiant l'auteur, à moins d'1 h ? Ce n'est plus « poste la tienne »,
  // c'est le duo qui se valide : pas de compte à rebours, un simple message (qui respecte les heures calmes).
  let duoAnswered = false;
  const taggedAt = (updateRes.data as any)?.created_at;
  if (n.type === 'duo_tag' && n.actor_id && taggedAt) {
    const at = new Date(taggedAt).getTime();
    const { count } = await supabase.from('updates').select('id', { count: 'exact', head: true })
      .eq('user_id', n.recipient_id).contains('with_user_ids', [n.actor_id])
      .gte('created_at', new Date(at - 3600 * 1000).toISOString()).lte('created_at', new Date(at + 3600 * 1000).toISOString());
    duoAnswered = (count || 0) > 0;
    if (duoAnswered && !token) return new Response('no token');
  }

  // Heures calmes, regroupement des posts d'amis, plafond du jour (voir en haut du fichier).
  const clock = localClock((recipientRes.data as any)?.timezone);
  if ((n.type !== 'duo_tag' || duoAnswered) && (clock.minutes >= QUIET_FROM || clock.minutes < QUIET_TO)) return new Response('quiet');
  let morePosts = 0;
  // Le rendez-vous de celui qui reçoit (phase 55) : gardé pour lui, premier après lui, ou simple nouvelle.
  const rdv: RdvState | null = RENDEZ_VOUS && n.type === 'friend_post'
    ? await rdvState(n.recipient_id, n.id, n.actor_id, (actorRes.data as any)?.full_name || '', clock)
    : null;
  if (rdv?.mode === 'hold') return new Response('held for rendez-vous');
  if (rdv?.mode === 'after' && !rdv.first) {
    // Déjà prévenu depuis son rendez-vous : la carte se met à jour sans son, la notification reste dans l'Activité.
    const lang0 = asLang((recipientRes.data as any)?.language);
    const card = await circleCard(lang0, n.recipient_id, clock, '', '', fill(rdv.names.length > 1 ? T[lang0].circleCardTitle : T[lang0].circleCardTitleOne, { names: nameList(lang0, rdv.names) }), true);
    return new Response(`after rendez-vous, quiet${card ? ' card update' : ''}`);
  }
  if (n.type === 'friend_post') {
    // Regroupement : on compare au dernier post d'ami qui a VRAIMENT sonné (notifications.pushed_at, phase 44).
    // Avant, toute ligne friend_post des 45 dernières minutes comptait, sonnée ou non : la fenêtre glissait de post
    // silencieux en post silencieux, et sur cinq posts espacés de 35 minutes seul le premier sonnait.
    const at = new Date(n.created_at).getTime();
    const rang = await supabase.from('notifications').select('id', { count: 'exact', head: true })
      .eq('recipient_id', n.recipient_id).eq('type', 'friend_post').neq('id', n.id)
      .gte('pushed_at', new Date(at - FRIEND_POST_GAP_MIN * 60 * 1000).toISOString());
    // Et un post arrivé dans les 10 secondes d'avant (deux amis en même temps : le premier est encore en train de
    // sonner). Si la colonne pushed_at n'existe pas encore (phase 44 pas appliquée), on retombe sur l'ancienne règle.
    if (rang.error) console.error('pushed_at illisible, ancienne règle de regroupement', rang.error.message);
    const justBefore = rang.error ? FRIEND_POST_GAP_MIN * 60 * 1000 : FRIEND_POST_RACE_SEC * 1000;
    const { count: recentPosts } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
      .eq('recipient_id', n.recipient_id).eq('type', 'friend_post').lt('created_at', n.created_at)
      .gte('created_at', new Date(at - justBefore).toISOString());
    if ((rang.count || 0) > 0 || (recentPosts || 0) > 0) return new Response('grouped');
    // Les posts d'amis restés sans sonnerie (et non lus) depuis 3 h : annoncés avec celui-ci.
    const { count: waiting } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
      .eq('recipient_id', n.recipient_id).eq('type', 'friend_post').is('read_at', null).lt('created_at', n.created_at)
      .gte('created_at', new Date(new Date(n.created_at).getTime() - 3 * 3600 * 1000).toISOString());
    morePosts = waiting || 0;
  }
  // Le premier post d'ami après le rendez-vous sonne même si le plafond du jour est atteint (une fois par jour au plus).
  if (CAPPED_TYPES.includes(n.type) && rdv?.mode !== 'after') {
    // Les lignes du jour (sonnées ou non) : le plafond est donc atteint un peu plus tôt, jamais plus tard.
    const { count: today } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
      .eq('recipient_id', n.recipient_id).neq('type', 'new_objective').lt('created_at', n.created_at).gte('created_at', clock.midnightISO);
    if ((today || 0) >= DAILY_CAP) return new Response('capped');
  }

  // Pastille rouge de l'icône : le nombre de notifications non lues, celle-ci comprise (elle est déjà écrite en base).
  const { count: unread } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', n.recipient_id)
    .is('read_at', null);

  // Langue de celui qui reçoit (vide = français, comptes d'avant la version 1.1).
  const lang = asLang((recipientRes.data as any)?.language);
  const t = T[lang];
  const name = (actorRes.data as any)?.full_name || t.someone;
  const upd = updateRes.data as any;
  const obj = upd?.objectives;
  const objLabel = obj ? `${obj.emoji || ''} ${obj.title}`.trim() : '';
  const onPost = objLabel ? fill(t.onPostObj, { obj: objLabel }) : t.onPost;

  // Progression lisible : « 3 / 4 séances » plutôt qu'un pourcentage abstrait.
  let progress = '';
  if (upd && obj) {
    const pct = Math.min(Number(upd.progress_value) || 0, 100);
    progress = obj.unit && obj.unit !== '%' && obj.target_value
      ? `${num(lang, (pct / 100) * obj.target_value)} / ${num(lang, obj.target_value)} ${unit(lang, obj.unit)}`
      : `${pct} %`;
  }

  let title = '';
  let body = '';
  // Amis qui ont posté aujourd'hui, quand celui qui reçoit n'a pas encore posté un jour de séance (friend_post).
  let circle: string[] | null = null;
  // Un commentaire GIF est enregistré comme « [GIF] lien » : la notification dit juste « GIF ».
  const said = (p?: string | null) => (/^\[GIF\] https:\/\//.test(p || '') ? t.gif : fill(t.quote, { text: clip(p, 90) }));
  switch (n.type) {
    case 'reaction':
      title = fill(t.reactionTitle, { name, emoji: n.emoji || '' }).trim();
      body = upd?.caption ? fill(t.reactionBodyCaption, { post: onPost, caption: clip(upd.caption, 50) }) : fill(t.reactionBody, { post: onPost });
      break;
    case 'comment':
      title = fill(t.commentTitle, { name, post: onPost });
      body = said(n.preview);
      break;
    case 'reply':
      title = fill(t.replyTitle, { name });
      body = said(n.preview);
      break;
    case 'comment_like':
      title = fill(t.commentLikeTitle, { name });
      body = said(n.preview);
      break;
    case 'nudge':
      // Un ami te relance (fonction nudge_friend, une fois par jour au plus).
      // Depuis la phase 65, la relance peut porter un message (phrase toute prête ou écrite à la main) : c'est lui qu'on lit.
      title = fill(t.nudgeTitle, { name });
      body = n.preview ? fill(t.quote, { text: clip(n.preview, 120) }) : t.nudgeBody;
      break;
    case 'nudge_answered':
      // Phase 65 : l'ami que tu as relancé vient de poster (dans les 48 heures). Le toucher ouvre sa séance.
      title = fill(t.nudgeAnsweredTitle, { name });
      body = t.nudgeAnsweredBody;
      break;
    case 'congrats': {
      // Un ami te félicite pour un objectif tenu (phase 41, fonction congratulate_win, une fois par objectif et par ami).
      const { data: won } = n.objective_id
        ? await supabase.from('objectives').select('emoji, title').eq('id', n.objective_id).maybeSingle()
        : { data: null };
      const wonLabel = won ? `${(won as any).emoji || ''} ${(won as any).title}`.trim() : '';
      title = fill(t.congratsTitle, { name, emoji: n.emoji || '👏' }).trim();
      body = wonLabel ? fill(t.congratsBody, { obj: wonLabel }) : t.congratsBodyNoObj;
      break;
    }
    case 'friend_post': {
      // Le post qui fait franchir la cible (100 %, alors que le post d'avant sur cet objectif était en dessous) :
      // « 🏆 Léa a atteint son objectif ». Même type friend_post : les versions installées l'affichent comme avant.
      let reached = false;
      if (upd?.objective_id && Number(upd.progress_value) >= 100) {
        const { data: prev } = await supabase.from('updates').select('progress_value')
          .eq('objective_id', upd.objective_id).lt('created_at', upd.created_at)
          .order('created_at', { ascending: false }).limit(1).maybeSingle();
        reached = !prev || Number((prev as any).progress_value) < 100;
      }
      if (reached) {
        title = fill(t.objectiveDoneTitle, { name });
        body = objLabel ? fill(t.objectiveDoneBody, { obj: objLabel }) : t.objectiveDoneBodyNoObj;
        break;
      }
      title = objLabel ? fill(t.friendPostTitleObj, { name, obj: objLabel }) : fill(t.friendPostTitle, { name });
      body = [progress, upd?.caption ? fill(t.quote, { text: clip(upd.caption, 60) }) : ''].filter(Boolean).join('  ') || t.friendPostBody;
      if (morePosts > 0) body = `${body} ${morePosts === 1 ? t.friendPostMoreOne : fill(t.friendPostMore, { n: morePosts })}`;
      // 07/12/2026 (Yllan) : celui qui n'a pas encore posté un jour où sa séance est attendue reçoit, à la place,
      // « Léa et Tom ont posté aujourd'hui. Et toi ? ». Pas de notification en plus : c'est la même, mieux tournée.
      if (rdv) {
        // Phase 55 : seulement le premier post d'ami après son rendez-vous (les autres cas sont réglés plus haut).
        if (rdv.mode === 'after') {
          circle = rdv.names;
          title = fill(t.circleAfterTitle, { name: rdv.names[0] });
          body = t.circleAfterBody;
        }
        break;
      }
      circle = await circlePostedToday(n.recipient_id, n.actor_id, name, clock);
      if (circle) {
        title = fill(circle.length > 1 ? t.circlePosted : t.circlePostedOne, { names: nameList(lang, circle) });
        body = t.circlePostedBody;
      }
      break;
    }
    case 'duo_tag':
      title = duoAnswered ? fill(t.duoDoneTitle, { name }) : fill(t.duoTagTitle, { name });
      body = duoAnswered ? t.duoDoneBody : objLabel ? fill(t.duoTagBodyObj, { obj: objLabel }) : t.duoTagBody;
      break;
    case 'at_gym':
      // n.preview = nom du lieu choisi par la personne (« Basic-Fit »). Jamais de coordonnées.
      // Lieu par défaut (« la salle ») écrit dans la langue de celui qui prévient : réécrit dans celle de celui qui reçoit.
      title = n.preview && !isDefaultPlace(n.preview) ? fill(t.atGymTitlePlace, { name, place: clip(n.preview, 40) }) : fill(t.atGymTitle, { name });
      body = fill(t.atGymBody, { first: name.split(' ')[0] });
      break;
    case 'tag_endorse':
      title = fill(t.tagEndorseTitle, { name });
      body = n.preview ? fill(t.tagEndorseBodyTag, { tag: clip(n.preview, 40) }) : t.tagEndorseBody;
      break;
    case 'friend_request':
      // preview = 'remind' : relance envoyée depuis l'app par celui qui attend (friend_request_remind, phase 30).
      if (n.preview === 'remind') { title = fill(t.friendWaitTitle, { name }); body = t.friendWaitBody; break; }
      title = fill(t.friendRequestTitle, { name });
      body = t.friendRequestBody;
      break;
    // 1.4 : quelqu'un s'est inscrit avec mon lien d'invitation, nous voilà amis.
    case 'invite_joined':
      title = fill(t.inviteJoinedTitle, { name });
      body = t.inviteJoinedBody;
      break;
    case 'friend_accept':
      title = fill(t.friendAcceptTitle, { name });
      body = t.friendAcceptBody;
      break;
    // 02/12/2026 (phase 46) : un nouvel inscrit vient de se lier à l'un de mes amis. preview = prénom de cet ami.
    case 'friend_joined':
      title = fill(t.friendJoinedTitle, { name });
      body = n.preview ? fill(t.friendJoinedBody, { friend: clip(n.preview, 30) }) : t.friendJoinedBodyNoFriend;
      break;
    case 'challenge_invite':
      title = fill(t.challengeInviteTitle, { name });
      body = t.challengeInviteBody;
      break;
    case 'challenge_accept':
      title = fill(t.challengeAcceptTitle, { name });
      body = t.challengeAcceptBody;
      break;
    case 'challenge_result': {
      // n.preview = « Victoire 5 à 3 », « Défaite 3 à 5 » ou « Égalité 4 à 4 », déjà écrit du point de vue du destinataire.
      const res = duelResult(lang, n.preview);
      const icon = res?.kind === 'win' ? '🏆' : res?.kind === 'draw' ? '🤝' : '💪';
      title = fill(t.challengeResultTitle, { icon, name });
      body = res?.text || n.preview || t.challengeResultBody;
      break;
    }
    default:
      return new Response('unknown type');
  }

  // Duo : la carte avec compte à rebours remplace la notification classique (elle a sa propre alerte).
  if (n.type === 'duo_tag' && !duoAnswered && n.actor_id && upd?.created_at) {
    // Les visages de la séance : l'auteur, puis les autres amis identifiés (sans toi). Initiales, pas de photos :
    // une carte d'Activité en direct ne peut pas télécharger d'image.
    const others = ((upd.with_user_ids || []) as string[]).filter(id => id !== n.recipient_id);
    const { data: people } = others.length
      ? await supabase.from('users').select('id, full_name').in('id', others)
      : { data: [] as { id: string; full_name: string }[] };
    const names = [name, ...others.map(id => (people || []).find(p => p.id === id)?.full_name).filter(Boolean) as string[]];
    const initials = names.slice(0, 3).map(x => (x.trim()[0] || '?').toUpperCase());
    // « 3/4 » : la progression de l'auteur sur cet objectif.
    let countLabel: string | undefined;
    if (obj) {
      const pct = Math.min(Number(upd.progress_value) || 0, 100);
      countLabel = obj.unit && obj.unit !== '%' && obj.target_value
        ? `${num(lang, (pct / 100) * obj.target_value)}/${num(lang, obj.target_value)}`
        : `${pct}%`;
    }
    if (await startDuoActivity(lang, (recipientRes.data as any)?.timezone || 'Europe/Paris', n.recipient_id, n.actor_id, name, objLabel, upd.created_at,
        { updateId: n.update_id, countLabel, initials, moreCount: Math.max(0, names.length - 3) })) {
      await markPushed(n.id);
      return new Response('live activity');
    }
  }
  // 07/12/2026 (Yllan : « je la veux réactive ») : « Léa et Hugo ont posté » part en carte sur l'écran verrouillé,
  // avec la jauge jusqu'à minuit, comme la carte du jour. Sans jeton de carte : la notification classique ci-dessous.
  if (circle) {
    const card = await circleCard(lang, n.recipient_id, clock, title, body, fill(circle.length > 1 ? t.circleCardTitle : t.circleCardTitleOne, { names: nameList(lang, circle) }));
    if (card) { await markPushed(n.id); return new Response(`circle card ${card}`); }
  }
  if (!token) return new Response('no token');

  const [sent] = await sendExpo([{
    to: token,
    title,
    body,
    sound: 'default',
    badge: unread || 1,
    // `type` garde la compatibilité avec le deep link des builds déjà installés.
    data: { type: n.type === 'friend_request' ? 'friend_request' : 'activity', notificationId: n.id },
  }]);
  // Jeton mort (app supprimée, notifications coupées) : on l'oublie, l'app en rangera un neuf à sa prochaine ouverture.
  if (sent.dead) {
    await forgetDeadTokens(supabase, [token]);
    return new Response('dead token');
  }
  // Expo en panne ou message refusé : rien n'a sonné, on ne note rien. La ligne reste dans l'Activité.
  if (!sent.ok) {
    console.error('push non parti', n.type, sent.error);
    return new Response(`push failed: ${sent.error}`, { status: 502 });
  }
  await markPushed(n.id);
  return new Response('sent');
});

/** Note que cette notification a vraiment sonné (regroupement des posts d'amis, voir plus haut). */
async function markPushed(id: string) {
  const { error } = await supabase.from('notifications').update({ pushed_at: new Date().toISOString() }).eq('id', id);
  if (error) console.error('pushed_at non noté', error.message);
}
