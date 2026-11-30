import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { supabase } from './supabase';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function registerForPushNotifications(userId: string) {
  if (!Device.isDevice) return;
  const { status: existing } = await Notifications.getPermissionsAsync();
  const { status } = existing === 'granted' ? { status: existing } : await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    });
  }
  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId: '69071c24-329f-4426-b10b-8b5fbe280564' })).data;
    await supabase.from('users').update({ push_token: token }).eq('id', userId);
  } catch (_) {}
}

/**
 * À la déconnexion (audit du 30/11/2026) : ce téléphone ne doit plus recevoir les notifications du compte qu'on quitte.
 * Avant, le jeton restait rangé sur le serveur : le téléphone déconnecté continuait d'afficher « Léa a réagi », les
 * extraits de commentaires et « Ta séance du jour » de ce compte, jusqu'à ce qu'un autre compte s'y connecte.
 * Deux secondes au plus : sans réseau, la déconnexion n'attend pas. Le jeton est rangé de nouveau à la reconnexion.
 */
export async function forgetPushToken(): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const uid = session?.user?.id;
    if (!uid) return;
    await Promise.race([
      supabase.from('users').update({ push_token: null }).eq('id', uid).then(() => {}, () => {}),
      new Promise<void>(resolve => setTimeout(resolve, 2000)),
    ]);
  } catch {}
}
