import { supabase } from './supabase';
import { signAvatars } from './storage';
import { memoClear, memoGet, memoSet } from './cache';

// Amis proposés dans « Avec qui ? » sur l'écran Publier.
// Avant, l'écran les lisait en cinq allers-retours à la suite, après les objectifs : la rangée
// arrivait une à deux secondes plus tard et poussait tout vers le bas. Maintenant la liste est
// gardée en mémoire (préparée dès le fil) et l'écran l'affiche tout de suite, puis la rafraîchit.

export type PostFriend = { id: string; full_name: string; avatar_url?: string | null };
export type PostFriends = { uid: string; friends: PostFriend[]; closeIds: string[] };

const KEY = 'postFriends';
let pending: Promise<PostFriends> | null = null;

/** Ce qu'on avait la dernière fois pour ce compte, ou null. */
export function postFriendsNow(uid?: string | null): PostFriends | null {
  const v = memoGet<PostFriends>(KEY);
  return v && (!uid || v.uid === uid) ? v : null;
}

/** Relit la liste (un seul chargement à la fois) et la garde en mémoire. */
export function loadPostFriends(uid: string): Promise<PostFriends> {
  if (pending) return pending;
  pending = (async () => {
    const [fr, cf] = await Promise.all([
      supabase.from('friendships').select('requester_id, receiver_id')
        .or(`requester_id.eq.${uid},receiver_id.eq.${uid}`).eq('status', 'accepted'),
      supabase.from('close_friends').select('friend_id').eq('owner_id', uid),
    ]);
    if (fr.error) throw fr.error;
    const ids = (fr.data || []).map(f => (f.requester_id === uid ? f.receiver_id : f.requester_id));
    let friends: PostFriend[] = [];
    if (ids.length > 0) {
      const { data: us, error } = await supabase.from('users').select('id, full_name, avatar_url').in('id', ids).order('full_name');
      if (error) throw error;
      friends = (us || []) as PostFriend[];
      const signed = await signAvatars(friends.map(u => u.avatar_url));
      friends.forEach(u => { if (u.avatar_url) u.avatar_url = signed[u.avatar_url] ?? null; });
    }
    const value: PostFriends = { uid, friends, closeIds: (cf.data || []).map((c: any) => c.friend_id) };
    memoSet(KEY, value);
    return value;
  })().finally(() => { pending = null; });
  return pending;
}

export function forgetPostFriends() { memoClear(KEY); }
