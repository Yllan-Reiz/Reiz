import { Alert, Linking, Platform, Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { LANDING_URL, APP_STORE_URL } from '../constants';
import { track } from './track';
import { t } from '../i18n';
import { FEATURES } from './features';

// Lien d'invitation personnel (1.4, phase 35).
//   Chaque compte a un code secret : https://reiz-landing.netlify.app/invite.html?c=CODE
//   Quelqu'un qui s'inscrit avec ce lien devient ami tout de suite avec celui qui l'a invité (accept_invite).
//   Trois chemins, du plus sûr au plus souple :
//     1. l'app est installée : le lien l'ouvre (reiz://invite?c=CODE), le code est gardé jusqu'à la connexion ;
//     2. l'app vient d'être installée : la page a noté le clic, l'app le retrouve à l'inscription (claim_invite) ;
//     3. ancien lien avec le pseudo (?ref=) : simple demande d'ami, comme avant.
// Tant que la phase 35 n'est pas en base, tout retombe sur l'ancien lien : rien ne casse.

const PENDING_KEY = 'reiz.pending_invite_ref';   // ancien lien : @pseudo
const PENDING_CODE = 'reiz.pending_invite_code'; // nouveau lien : code secret
const CLAIMED_KEY = (uid: string) => `reiz.invite_claimed.${uid}`;
const CODE_KEY = (uid: string) => `reiz.invite_code.${uid}`;

// Lien de groupe (phase 52) : même adresse, même code dans l'URL. Le serveur répond avec `group` (nom, et combien
// d'autres membres il y avait à l'entrée), ou avec le statut « full » / « closed » si le groupe ne prend plus personne.
export type InviteGroup = { name: string; members: number };
export type InviteOutcome = {
  status: 'friends' | 'requested' | 'already' | 'none' | 'full' | 'closed';
  name?: string | null;
  group?: InviteGroup | null;
};

const readGroup = (d: any): InviteGroup | null =>
  FEATURES.groupLinks && d?.group && typeof d.group.name === 'string'
    ? { name: d.group.name, members: Math.max(0, Number(d.group.members) || 0) }
    : null;

// La dernière invitation honorée (amis d'office). App.tsx peut la consommer à l'entrée avant que l'accueil ne la
// demande à son tour (connexion Apple ou Google) : l'accueil la retrouve ici pour afficher son message.
let recent: { outcome: InviteOutcome; at: number } | null = null;
const remember = (o: InviteOutcome): InviteOutcome => {
  if (FEATURES.groupLinks && (o.status === 'friends' || (o.status === 'already' && o.group))) recent = { outcome: o, at: Date.now() };
  return o;
};
/** L'invitation honorée dans les 15 dernières minutes, s'il y en a une. */
export const recentInvite = (): InviteOutcome | null =>
  recent && Date.now() - recent.at < 15 * 60 * 1000 ? recent.outcome : null;

/**
 * Quelqu'un qui a déjà l'app touche un lien de groupe : une fenêtre dit ce qui s'est passé (sinon le fil se recharge
 * sans un mot). Rien pour un lien perso : son comportement ne change pas.
 */
export function groupNotice(r: InviteOutcome | null | undefined) {
  if (!FEATURES.groupLinks || !r) return;
  if (r.group && r.status === 'friends') {
    const n = r.group.members;
    Alert.alert(
      t('invite.groupJoinedTitle', { name: r.group.name }),
      n === 0 ? t('invite.groupFirst') : n === 1 ? t('invite.groupJoinedOne') : t('invite.groupJoinedMany', { n }),
    );
  } else if (r.group && r.status === 'already') {
    Alert.alert(t('invite.groupAlreadyTitle', { name: r.group.name }));
  } else if (r.status === 'full' || r.status === 'closed') {
    Alert.alert(t(r.status === 'full' ? 'invite.groupFullTitle' : 'invite.groupClosedTitle', { name: r.name || '' }), t('invite.groupNoEntry'));
  }
}

/**
 * Quelqu'un qui a déjà l'app touche un lien : une fenêtre dit ce qui vient de se passer (phase 54, 11/12/2026).
 * Lien d'un ami : « Léa et toi, vous êtes amis ». Lien de groupe : groupNotice. Avant, le fil se rechargeait sans un mot.
 */
export function inviteNotice(r: InviteOutcome | null | undefined) {
  if (!r) return;
  if (r.group || r.status === 'full' || r.status === 'closed') { groupNotice(r); return; }
  if (r.status === 'friends') {
    Alert.alert(r.name ? t('invite.friendTitle', { name: r.name }) : t('invite.friendTitleNoName'), t('invite.friendSub'));
  } else if (r.status === 'already' && r.name) {
    Alert.alert(t('invite.friendAlreadyTitle', { name: r.name }));
  }
}

const param = (url: string, key: string): string | null => {
  const m = url.match(new RegExp(`[?&]${key}=([^&#\\s]+)`, 'i'));
  if (!m) return null;
  let v = m[1];
  try { v = decodeURIComponent(v); } catch {}
  return v.replace(/^@/, '').trim() || null;
};

/** Ancien lien : le @pseudo de celui qui invite. */
export const parseInviteRef = (url: string | null | undefined): string | null => (url ? param(url, 'ref') : null);
/** Nouveau lien : le code secret. */
export const parseInviteCode = (url: string | null | undefined): string | null => {
  const c = url ? param(url, 'c') : null;
  return c && /^[a-z0-9]{6,16}$/i.test(c) ? c.toLowerCase() : null;
};

export const inviteLink = (code: string) => `${LANDING_URL}/invite.html?c=${code}`;

/** Capture un lien entrant : on garde le code (ou le pseudo), et si quelqu'un est connecté on l'honore tout de suite. */
export async function captureInviteFromUrl(url: string | null | undefined, currentUserId?: string | null): Promise<InviteOutcome | null> {
  const code = parseInviteCode(url);
  const ref = code ? null : parseInviteRef(url);
  if (!code && !ref) return null;
  try {
    if (code) await AsyncStorage.setItem(PENDING_CODE, code);
    else if (ref) await AsyncStorage.setItem(PENDING_KEY, ref);
  } catch {}
  return currentUserId ? consumePendingInvite(currentUserId) : null;
}

/**
 * Après connexion ou inscription : honore l'invitation gardée s'il y en a une. Sinon, pour un compte tout neuf,
 * cherche une seule fois si un lien a été ouvert juste avant l'installation (lien différé).
 */
// Un seul passage à la fois (l'inscription, l'entrée dans l'app et l'accueil peuvent appeler en même temps) :
// sinon « Rejoindre ce groupe ? » pouvait s'afficher deux fois.
let consuming: Promise<InviteOutcome> | null = null;
export function consumePendingInvite(currentUserId: string, createdAt?: string | null): Promise<InviteOutcome> {
  if (!consuming) consuming = consumeOnce(currentUserId, createdAt).finally(() => { consuming = null; });
  return consuming;
}

async function consumeOnce(currentUserId: string, createdAt?: string | null): Promise<InviteOutcome> {
  let code: string | null = null;
  let ref: string | null = null;
  try { [code, ref] = await Promise.all([AsyncStorage.getItem(PENDING_CODE), AsyncStorage.getItem(PENDING_KEY)]); } catch {}

  if (code) {
    const { data, error } = await supabase.rpc('accept_invite', { p_code: code, p_via: 'link' });
    // Réseau en panne : on garde le code pour réessayer. Fonction absente ou profil pas encore créé : aussi.
    if (error || data?.status === 'no_profile') return { status: 'none' };
    // Refusé pour de bon par le serveur (personne bloquée, demande déjà refusée) : on oublie le code, sinon il
    // repartirait à chaque connexion pour toujours.
    if (data?.status === 'none') { AsyncStorage.removeItem(PENDING_CODE).catch(() => {}); return { status: 'none' }; }
    AsyncStorage.multiRemove([PENDING_CODE, PENDING_KEY]).catch(() => {});
    AsyncStorage.setItem(CLAIMED_KEY(currentUserId), '1').catch(() => {});
    const known = ['friends', 'requested', 'already'].includes(data?.status)
      || (FEATURES.groupLinks && ['full', 'closed'].includes(data?.status));
    return remember({ status: known ? data.status : 'none', name: data?.name ?? null, group: readGroup(data) });
  }

  if (ref) {
    const inviterId = await idForUsername(ref);
    const inviter = inviterId ? { id: inviterId } : null;
    if (inviter && inviter.id !== currentUserId) {
      const { error } = await supabase.from('friendships').insert({ requester_id: currentUserId, receiver_id: inviter.id, status: 'pending' });
      // 23505 = demande déjà existante : invitation honorée. Toute autre erreur : on garde le pseudo pour réessayer.
      if (error && error.code !== '23505') return { status: 'none' };
    }
    AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
    return { status: inviter ? 'requested' : 'none' };
  }

  // Lien différé : une seule tentative, dans les 2 heures qui suivent la création du compte.
  const fresh = !!createdAt && Date.now() - new Date(createdAt).getTime() < 2 * 3600 * 1000;
  if (!fresh) return { status: 'none' };
  try { if (await AsyncStorage.getItem(CLAIMED_KEY(currentUserId))) return { status: 'none' }; } catch {}
  const { data, error } = await supabase.rpc('claim_invite');
  if (error || data?.status === 'no_profile') return { status: 'none' }; // profil pas encore créé, réseau, fonction absente : on réessaiera
  AsyncStorage.setItem(CLAIMED_KEY(currentUserId), '1').catch(() => {});
  // Phase 62 : un lien de groupe retrouvé au réseau (le wifi d'une école) peut être celui d'un camarade. On demande
  // avant de faire entrer, au lieu de rendre ami d'office avec tout le groupe quelqu'un qui n'a rien touché.
  if (data?.status === 'group_offer') {
    const group = readGroup(data);
    if (!group || typeof data.code !== 'string') return { status: 'none' };
    if (!(await confirmGroup(group))) { track('group_offer', { accepted: false }); return { status: 'none' }; }
    track('group_offer', { accepted: true });
    const r = await supabase.rpc('claim_group_invite', { p_code: data.code });
    if (r.error) return { status: 'none' };
    const st = r.data?.status;
    const known = st === 'friends' || st === 'already' || st === 'full' || st === 'closed';
    return remember({ status: known ? st : 'none', name: r.data?.name ?? null, group: readGroup(r.data) });
  }
  return remember({ status: data?.status === 'friends' ? 'friends' : 'none', name: data?.name ?? null, group: readGroup(data) });
}

/** « Rejoindre BDS ENSEA ? » : vrai si la personne dit oui. */
function confirmGroup(group: InviteGroup): Promise<boolean> {
  return new Promise(resolve => {
    Alert.alert(
      t('invite.groupOfferTitle', { name: group.name }),
      t('invite.groupOfferText'),
      [
        { text: t('invite.groupOfferNo'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('invite.groupOfferYes'), onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

// Le compte d'un pseudo, ou d'un ancien pseudo (phase 60 : un lien partagé avant un changement de pseudo marche encore).
async function idForUsername(raw: string): Promise<string | null> {
  const name = raw.replace(/^@/, '');
  const { data } = await supabase.from('users').select('id').eq('username', name).maybeSingle();
  if ((data as { id?: string } | null)?.id) return (data as { id: string }).id;
  const { data: old } = await supabase.from('username_history').select('user_id').eq('old_username', name)
    .order('changed_at', { ascending: false }).limit(1).maybeSingle();
  return (old as { user_id?: string } | null)?.user_id ?? null;
}

// ---- Le lien d'un profil (16/12/2026) ----
// Partager le profil de quelqu'un d'autre (un ami, un ambassadeur) : le lien au @pseudo, déjà compris par le site et
// par l'app. Pour qui n'a pas Reiz : la page propose de l'installer, puis la demande d'ami part à l'inscription.
// Pour un membre déjà connecté : l'app ouvre ce profil (voir profileFromUrl), il décide lui-même de l'ajouter.
export const profileLink = (username: string) => `${LANDING_URL}/invite.html?ref=${encodeURIComponent(username)}`;

/** Le compte derrière un lien au @pseudo (null : pas un lien de profil, ou pseudo inconnu). */
export async function profileFromUrl(url: string | null | undefined): Promise<string | null> {
  if (parseInviteCode(url)) return null;
  const ref = parseInviteRef(url);
  if (!ref) return null;
  return idForUsername(ref);
}

// ---- Mon lien ----
/** Après un changement de pseudo : le lien mémorisé est recalculé au prochain partage. */
export const forgetMyLink = () => { mine = null; };
let mine: { uid: string; link: string; personal: boolean } | null = null;

/** Mon lien d'invitation. `personal` est faux tant que la base ne donne pas de code (repli sur l'ancien lien). */
export async function myInviteLink(userId: string): Promise<{ link: string; personal: boolean }> {
  if (mine && mine.uid === userId && mine.personal) return mine;
  let code: string | null = null;
  try { code = await AsyncStorage.getItem(CODE_KEY(userId)); } catch {}
  if (!code) {
    const { data, error } = await supabase.rpc('my_invite_code');
    if (!error && typeof data === 'string' && data) {
      code = data;
      AsyncStorage.setItem(CODE_KEY(userId), code).catch(() => {});
    }
  }
  if (code) { mine = { uid: userId, link: inviteLink(code), personal: true }; return mine; }
  // Repli : l'ancien lien au pseudo (demande d'ami), ou l'App Store si même le pseudo manque.
  const { data: me } = await supabase.from('users').select('username').eq('id', userId).maybeSingle();
  mine = { uid: userId, link: me?.username ? `${LANDING_URL}/invite.html?ref=${encodeURIComponent(me.username)}` : APP_STORE_URL, personal: false };
  return mine;
}
// Déconnexion : ni le lien ni l'invitation honorée du compte précédent ne restent (audit du 16/12 : l'accueil du
// compte suivant affichait « Tu as rejoint BDS ENSEA » pendant 15 minutes).
export const resetInviteLink = () => { mine = null; recent = null; };
/** Mon lien personnel s'il est déjà chargé (Main le prépare à l'ouverture), sinon null. Pour les textes d'invitation. */
export const currentInviteLink = (): string | null => (mine?.personal ? mine.link : null);

export type InviteChannel = 'whatsapp' | 'sms' | 'share';

/**
 * Ouvre WhatsApp, Messages ou la feuille de partage du téléphone avec le message et le lien déjà écrits.
 * Rien n'est envoyé sans le geste de l'utilisateur. Renvoie vrai si le partage a été ouvert (et pas annulé, quand
 * le téléphone le dit). `from` : d'où vient le geste (welcome, feed_empty, feed, friends).
 */
export async function shareInvite(userId: string, channel: InviteChannel, from: string): Promise<boolean> {
  const { link, personal } = await myInviteLink(userId);
  const message = t('invite.linkText', { link });
  const sent = (ch: InviteChannel) => { track('invite_sent', { channel: ch, from, personal }); return true; };
  if (channel !== 'share') {
    const url = channel === 'whatsapp'
      ? `whatsapp://send?text=${encodeURIComponent(message)}`
      : `sms:${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(message)}`;
    try { await Linking.openURL(url); return sent(channel); } catch { /* app absente : feuille de partage */ }
  }
  try {
    const r = await Share.share({ message });
    if (r.action === Share.dismissedAction) return false;
    return sent('share');
  } catch { return false; }
}
