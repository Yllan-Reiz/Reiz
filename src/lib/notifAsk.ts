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
// L'iPhone n'affiche sa propre demande qu'UNE fois. Celui qui a déjà dit non ne peut plus que passer par les Réglages
// de l'iPhone : le bouton les ouvre, et le jeton est enregistré au retour dans l'app (syncPushToken dans App.tsx).
// Jamais plus d'une fois tous les 3 jours, 4 fois au plus en tout.

export type NotifAskMode = 'ask' | 'settings';
const GAP_MS = 3 * 24 * 3600 * 1000;
const MAX_TIMES = 4;
const key = (uid: string) => `reiz.notifask.${uid}`;

/** null : rien à demander (déjà activées, simulateur, demandé récemment ou trop souvent). */
export async function notifAskMode(userId: string): Promise<NotifAskMode | null> {
  if (!Device.isDevice) return null;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm || perm.status === 'granted') return null;
  const raw = await AsyncStorage.getItem(key(userId)).catch(() => null);
  const state = raw ? (JSON.parse(raw) as { at: number; times: number }) : { at: 0, times: 0 };
  if (state.times >= MAX_TIMES || Date.now() - state.at < GAP_MS) return null;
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
