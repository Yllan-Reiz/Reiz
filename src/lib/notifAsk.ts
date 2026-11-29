import { Linking } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { registerForPushNotifications } from './notifications';

// Demander les notifications au moment où elles ont un sens (1.6, 29/11/2026, demande de Yllan). Au 29/11, 27 membres
// sur 69 n'avaient pas de jeton : ni rappel, ni « Léa a réagi ». L'accueil pose la question une fois ; ici on la
// repose quand elle se comprend toute seule :
//   un ami vient de réagir ou de commenter (en fermant l'Activité) : « La prochaine fois, sache-le tout de suite »
//   tu viens de poster : « Tes amis vont réagir »
// 1.6, 2e passe (29/11, Yllan : « que ce soit un mélange des deux ») : aux moments clés s'ajoutent deux demandes à
// l'ouverture de l'app, une fois la première semaine passée :
//   le rythme appris (les jours où il poste vraiment, même règle que notify-moment) : « Reiz a compris ton rythme :
//     lundi, mardi et jeudi, vers 18 h. Active les notifications pour ton rappel ces jours-là. » C'est le moment où la
//     demande a le plus de sens, puisque le rappel est fait pour lui.
//   sinon, une demande régulière, plus espacée (7 jours).
// L'iPhone n'affiche sa propre demande qu'UNE fois. Celui qui a déjà dit non ne peut plus que passer par les Réglages
// de l'iPhone : le bouton les ouvre, et le jeton est enregistré au retour dans l'app (syncPushToken dans App.tsx).
// Moments clés : jamais deux demandes en moins de 2 jours. Ouverture : 7 jours depuis la dernière demande, quelle qu'elle
// soit. 8 demandes au plus en tout (environ deux mois), puis plus rien.

export type NotifAskMode = 'ask' | 'settings';
export type NotifAskKind = 'moment' | 'launch';
const DAY_MS = 24 * 3600 * 1000;
const GAP_MS: Record<NotifAskKind, number> = { moment: 2 * DAY_MS, launch: 7 * DAY_MS };
const MAX_TIMES = 8;
const key = (uid: string) => `reiz.notifask.${uid}`;

/** null : rien à demander (déjà activées, simulateur, demandé récemment ou trop souvent). */
export async function notifAskMode(userId: string, kind: NotifAskKind = 'moment'): Promise<NotifAskMode | null> {
  if (!Device.isDevice) return null;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm || perm.status === 'granted') return null;
  const raw = await AsyncStorage.getItem(key(userId)).catch(() => null);
  const state = raw ? (JSON.parse(raw) as { at: number; times: number }) : { at: 0, times: 0 };
  if (state.times >= MAX_TIMES || Date.now() - state.at < GAP_MS[kind]) return null;
  return perm.canAskAgain ? 'ask' : 'settings';
}

export async function markNotifAsked(userId: string) {
  const raw = await AsyncStorage.getItem(key(userId)).catch(() => null);
  const state = raw ? (JSON.parse(raw) as { at: number; times: number }) : { at: 0, times: 0 };
  await AsyncStorage.setItem(key(userId), JSON.stringify({ at: Date.now(), times: state.times + 1 })).catch(() => {});
}

/** true : activées tout de suite. Mode Réglages : l'app s'ouvre dans les Réglages, le jeton suit au retour. */
export async function enableNotifs(userId: string, mode: NotifAskMode): Promise<boolean> {
  if (mode === 'settings') { Linking.openSettings().catch(() => {}); return false; }
  const res = await Notifications.requestPermissionsAsync().catch(() => null);
  if (res?.status !== 'granted') return false;
  await registerForPushNotifications(userId).catch(() => {});
  return true;
}

/** Au retour dans l'app : activées depuis les Réglages de l'iPhone, on range le jeton sans rien demander. */
let synced: string | null = null;
export async function syncPushToken(userId: string) {
  if (!Device.isDevice || synced === userId) return;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (perm?.status !== 'granted') return;
  const { data } = await supabase.from('users').select('push_token').eq('id', userId).maybeSingle();
  if (!data?.push_token) await registerForPushNotifications(userId).catch(() => {});
  synced = userId;
}

/** Le dernier ami qui a réagi ou commenté un de tes posts ces 14 derniers jours (pour la phrase de la demande). */
export async function lastReactor(userId: string): Promise<string | null> {
  const since = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  const { data } = await supabase
    .from('notifications')
    .select('type, actor:users!notifications_actor_id_fkey(full_name)')
    .eq('recipient_id', userId)
    .in('type', ['reaction', 'comment', 'reply'])
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1);
  const row = (data || [])[0] as unknown as { actor?: { full_name?: string } | null } | undefined;
  if (!row) return null;
  return (row.actor?.full_name || '').split(' ')[0] || '';
}

/** Le rythme appris sur ses propres posts (même règle que le serveur, notify-moment) : les jours de la semaine postés
 *  pendant au moins 2 des 3 dernières semaines pleines (4 posts au moins, 2 jours au moins), et l'heure habituelle
 *  (médiane de ses posts sur 30 jours, 3 au moins). null : pas encore assez d'historique. */
export async function learnedRhythm(userId: string): Promise<{ days: number[]; minutes: number | null } | null> {
  const now = new Date();
  const monday = new Date(now); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const from = new Date(monday); from.setDate(from.getDate() - 21);
  const since = new Date(Math.min(from.getTime(), now.getTime() - 30 * DAY_MS)).toISOString();
  const { data } = await supabase.from('updates').select('created_at, moment').eq('user_id', userId).gte('created_at', since);
  const posts = ((data || []) as { created_at: string; moment: string | null }[]).filter(p => p.moment !== 'recovery').map(p => new Date(p.created_at));
  const weeksOn = new Map<number, Set<number>>();
  let n = 0;
  for (const d of posts) {
    if (d < from || d >= monday) continue;
    n++;
    const dow = ((d.getDay() + 6) % 7) + 1;
    const wk = Math.floor((d.getTime() - from.getTime()) / (7 * DAY_MS));
    weeksOn.set(dow, (weeksOn.get(dow) || new Set<number>()).add(wk));
  }
  const days = [...weeksOn].filter(([, w]) => w.size >= 2).map(([dow]) => dow).sort((a, b) => a - b);
  if (n < 4 || days.length < 2) return null;
  const mins = posts.filter(d => now.getTime() - d.getTime() <= 30 * DAY_MS).map(d => d.getHours() * 60 + d.getMinutes()).sort((a, b) => a - b);
  return { days, minutes: mins.length >= 3 ? mins[Math.floor(mins.length / 2)] : null };
}
