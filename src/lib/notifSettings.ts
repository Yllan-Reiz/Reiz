// Sourdine d'un ami et réglages des notifications (phase 59, 16/12/2026).
// Comparatif des réseaux : Instagram et Strava permettent de mettre un ami en sourdine sans le retirer, Strava et
// Instagram règlent les notifications une par une, Instagram a un « mode calme ». La base (muted_users,
// notif_settings) est lue par les fonctions d'envoi : ici, l'app lit et écrit ces réglages.
// Tables absentes (phase 59 pas encore appliquée) : tout renvoie null ou un ensemble vide, les lignes de Réglages et
// du menu restent cachées, rien ne casse.
import { supabase, currentUser } from './supabase';

export type NotifFamily = 'reactions' | 'posts' | 'friends' | 'reminders' | 'challenges';
export const NOTIF_FAMILIES: { key: NotifFamily; icon: string }[] = [
  { key: 'reactions', icon: 'heart-outline' },
  { key: 'posts', icon: 'barbell-outline' },
  { key: 'friends', icon: 'person-add-outline' },
  { key: 'reminders', icon: 'alarm-outline' },
  { key: 'challenges', icon: 'trophy-outline' },
];

// ---- Sourdine ----
let muted: { uid: string; ids: Set<string> } | null = null;
let mutedReady = false; // vrai : la table répond
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(fn => fn());
export const onMutedChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Les amis que j'ai mis en sourdine (mémoire, puis base). Vide si la table manque. */
export async function loadMuted(force = false): Promise<Set<string>> {
  const user = await currentUser();
  if (!user) return new Set();
  if (!force && muted && muted.uid === user.id) return muted.ids;
  const { data, error } = await supabase.from('muted_users').select('muted_id').eq('user_id', user.id);
  if (error) { mutedReady = false; return muted?.uid === user.id ? muted.ids : new Set(); }
  mutedReady = true;
  muted = { uid: user.id, ids: new Set((data || []).map((r: { muted_id: string }) => r.muted_id)) };
  return muted.ids;
}
export const muteAvailable = () => mutedReady;
export const isMuted = (id: string) => !!muted?.ids.has(id);

/** Met en sourdine (ou retire). Rend false si la base a refusé. */
export async function setMuted(id: string, on: boolean): Promise<boolean> {
  const user = await currentUser();
  if (!user || id === user.id) return false;
  const { error } = on
    ? await supabase.from('muted_users').upsert({ user_id: user.id, muted_id: id }, { onConflict: 'user_id,muted_id', ignoreDuplicates: true })
    : await supabase.from('muted_users').delete().eq('user_id', user.id).eq('muted_id', id);
  if (error) return false;
  if (!muted || muted.uid !== user.id) muted = { uid: user.id, ids: new Set() };
  if (on) muted.ids.add(id); else muted.ids.delete(id);
  emit();
  return true;
}

// ---- Notifications par famille et pause ----
export type NotifPrefs = { off: NotifFamily[]; pausedUntil: string | null };

/** Mes réglages de notifications. null : table absente ou illisible (les lignes de Réglages restent cachées). */
export async function loadNotifPrefs(): Promise<NotifPrefs | null> {
  const user = await currentUser();
  if (!user) return null;
  const { data, error } = await supabase.from('notif_settings').select('off, paused_until').eq('user_id', user.id).maybeSingle();
  if (error) return null;
  const row = data as { off?: string[]; paused_until?: string | null } | null;
  return { off: (row?.off || []) as NotifFamily[], pausedUntil: row?.paused_until ?? null };
}

export async function saveNotifPrefs(p: NotifPrefs): Promise<boolean> {
  const user = await currentUser();
  if (!user) return false;
  const { error } = await supabase.from('notif_settings').upsert(
    { user_id: user.id, off: p.off, paused_until: p.pausedUntil, updated_at: new Date().toISOString() },
    { onConflict: 'user_id' },
  );
  return !error;
}

/** La pause encore en cours (date de fin), ou null. */
export const activePause = (p: NotifPrefs | null): Date | null => {
  if (!p?.pausedUntil) return null;
  const d = new Date(p.pausedUntil);
  return d.getTime() > Date.now() ? d : null;
};
