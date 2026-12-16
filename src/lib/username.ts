// Changer son @pseudo (phase 60, 17/12/2026) : une fois tous les 30 jours, l'ancien reste réservé 30 jours et les
// anciens liens (?ref=ancien) mènent toujours au bon profil. Tout passe par change_username dans la base.
import { supabase, currentUser } from './supabase';
import { forgetMyLink } from './invites';

export type UsernameInfo = { username: string; changedAt: string | null };
export type ChangeResult =
  | { status: 'ok'; username: string; next: string }
  | { status: 'too_soon'; next: string }
  | { status: 'taken' | 'invalid' | 'same' | 'error' };

/** Mon pseudo et la date du dernier changement. null : base pas prête (la ligne de Réglages reste cachée). */
export async function loadUsernameInfo(): Promise<UsernameInfo | null> {
  const user = await currentUser();
  if (!user) return null;
  const { data, error } = await supabase.from('users').select('username, username_changed_at').eq('id', user.id).single();
  if (error || !data) return null;
  const row = data as { username: string; username_changed_at: string | null };
  return { username: row.username, changedAt: row.username_changed_at };
}

/** Prochaine date de changement possible, ou null si c'est possible maintenant. */
export function nextChange(info: UsernameInfo | null): Date | null {
  if (!info?.changedAt) return null;
  const d = new Date(new Date(info.changedAt).getTime() + 30 * 24 * 3600 * 1000);
  return d.getTime() > Date.now() ? d : null;
}

/** Même règle que la base : 3 à 20 caractères, a-z, 0-9, point, tiret bas, pas de point au bord ni deux de suite. */
export const cleanUsername = (raw: string) => raw.trim().replace(/^@+/, '').toLowerCase();
export const validUsername = (u: string) => /^[a-z0-9._]{3,20}$/.test(u) && !/^\.|\.$|\.\./.test(u);

export async function changeUsername(raw: string): Promise<ChangeResult> {
  const { data, error } = await supabase.rpc('change_username', { p_new: cleanUsername(raw) });
  if (error || !data?.status) return { status: 'error' };
  if (data.status === 'ok') { forgetMyLink(); return { status: 'ok', username: data.username, next: data.next }; }
  if (data.status === 'too_soon') return { status: 'too_soon', next: data.next };
  if (['taken', 'invalid', 'same'].includes(data.status)) return { status: data.status };
  return { status: 'error' };
}
