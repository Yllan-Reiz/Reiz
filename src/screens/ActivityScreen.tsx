import { useState, useEffect, useRef } from 'react';
import { cacheGet, cacheSet } from '../lib/cache';
import { View, Text, TouchableOpacity, FlatList, Image, ActivityIndicator, RefreshControl, ScrollView, Alert, Animated, Easing, StyleSheet } from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { signMany, signAvatars, isVideo } from '../lib/storage';
import { ActivityItem, Update, FeedMeta } from '../lib/types';
import { s, F } from '../styles';
import { GUTTER, hasSchedule, daysLabel } from '../constants';
import { FeedCard } from '../components/FeedCard';
import { GlassCard, ANDROID_BLUR_METHOD } from '../components/GlassSurface';
import { GlassBackdrop, GlassIconButton } from '../components/ProfileSections';
import { Faces, CloseCircleCard } from '../components/CloseCircleCard';
import { PresenceCard } from '../components/PresenceCard';
import { DuelBanner, ChallengeFriendButton } from '../components/DuelCard';
import { VideoPoster } from '../components/VideoPoster';
import { CircleRhythmCard } from '../components/CircleRhythmCard';
import { loadCircleRhythm } from '../lib/rhythm';
import { ActivityTip, tipOfTheDay } from '../components/ActivityTip';
import { loadPost } from '../lib/posts';
import { loadDuels, Duel } from '../lib/duel';
import { setAppBadge } from '../lib/badge';
import { gifIdOf } from '../lib/giphy';
import { placeLabel, localizeDuelResult } from '../lib/helpers';
import { t, tp, dirIcon } from '../i18n';
import { CachedImage } from '../components/CachedImage';
import { FlameBadge } from '../components/FlameBadge';
import { FEATURES } from '../lib/features';
import { Layer } from '../components/Layers';

type Row = ActivityItem & {
  updates?: { photo_url?: string | null; objectives?: { emoji?: string; title?: string } | null } | null;
  objectives?: { emoji?: string; title?: string; training_days?: number[] | null } | null;
};

// Une entrée du centre d'activité : une notification, ou plusieurs réactions au même post regroupées
// (« Eden, Axel et 3 autres ont réagi »). `rows[0]` est la plus récente.
type Entry = { key: string; group: boolean; rows: Row[] };

function groupRows(rows: Row[]): Entry[] {
  const out: Entry[] = [];
  const index = new Map<string, Entry>();
  rows.forEach(r => {
    const gk = r.type === 'reaction' && r.update_id ? `r:${r.update_id}` : r.type === 'comment_like' && r.comment_id ? `l:${r.comment_id}` : null;
    if (gk && index.has(gk)) { index.get(gk)!.rows.push(r); return; }
    const e: Entry = { key: gk ?? r.id, group: !!gk, rows: [r] };
    if (gk) index.set(gk, e);
    out.push(e);
  });
  return out;
}

const clip = (txt: string, n = 70) => (txt.length > n ? txt.slice(0, n - 1) + '…' : txt);

/** « Eden », « Eden et Axel », « Eden, Axel et 3 autres ». */
function whoLabel(rows: Row[]): { text: string; many: boolean } {
  const names = [...new Set(rows.map(r => r.actor?.full_name || t('activity.someone')))];
  if (names.length === 1) return { text: names[0], many: false };
  if (names.length === 2) return { text: t('common.andJoin', { list: names[0], last: names[1] }), many: true };
  return { text: tp('activity.andOthers', names.length - 2, { a: names[0], b: names[1] }), many: true };
}

/** Une phrase courte (l'action) et une ligne de contexte, pour que chaque ligne se lise en une seconde. */
function copyOf(e: Entry): { who: string; action: string; context?: string } {
  const n = e.rows[0];
  const { text: who, many } = whoLabel(e.rows);
  const post = n.updates?.objectives;
  const postLabel = post?.title ? post.title.trim() : undefined;
  // Un commentaire GIF est enregistré comme un lien : on écrit « GIF » à la place.
  const quote = n.preview ? (gifIdOf(n.preview) ? 'GIF' : t('activity.quote', { text: clip(n.preview) })) : undefined;
  // Le verbe s'accorde : « Eden a réagi », « Eden et Axel ont réagi ».
  const count = many ? 2 : 1;
  switch (n.type) {
    case 'reaction': {
      const emojis = [...new Set(e.rows.map(r => r.emoji).filter(Boolean))].slice(0, 4).join('');
      return { who, action: tp('activity.reacted', count, { emojis }).replace(/\s+/g, ' '), context: postLabel };
    }
    case 'comment_like': return { who, action: tp('activity.likedComment', count), context: quote };
    case 'comment': return { who, action: t('activity.commented'), context: quote };
    case 'reply': return { who, action: t('activity.replied'), context: quote };
    // Depuis la phase 65, la relance peut porter un message : on le montre à la place de la phrase de toujours.
    case 'nudge': return { who, action: tp('activity.nudged', count), context: quote ?? t('activity.nudgedSub') };
    // L'ami que j'ai relancé vient de poster : un toucher ouvre sa séance.
    case 'nudge_answered': return { who, action: t('activity.nudgeAnswered'), context: postLabel };
    // Félicitations pour un objectif tenu (phase 41, carte « Objectif terminé » du fil).
    case 'congrats': return { who, action: t('activity.congrats', { emoji: n.emoji || '👏' }), context: n.objectives?.title ? n.objectives.title.trim() : undefined };
    case 'friend_post': {
      // La légende n'est ajoutée que si elle apporte quelque chose (souvent elle reprend le nom de l'objectif).
      const caption = n.preview && n.preview.trim().toLowerCase() !== (post?.title || '').trim().toLowerCase() ? clip(n.preview, 50) : '';
      return { who, action: t('activity.posted'), context: [postLabel, caption].filter(Boolean).join('  ') || undefined };
    }
    case 'tag_endorse': return { who, action: t('activity.endorsed'), context: n.preview || undefined };
    case 'at_gym': return { who, action: t('activity.atGym', { place: placeLabel(n.preview) }), context: t('activity.atGymSub') };
    case 'duo_tag': return { who, action: t('activity.duoTag'), context: postLabel };
    case 'invite_joined': return { who, action: t('activity.inviteJoined'), context: t('activity.inviteJoinedSub') };
    case 'friend_accept': return { who, action: t('activity.accepted'), context: t('activity.acceptedSub') };
    // 02/12/2026 (phase 46) : un nouvel inscrit lié à l'un de mes amis. Un toucher ouvre son profil, avec « Ajouter ».
    case 'friend_joined': return { who, action: t('activity.friendJoined'), context: n.preview ? t('activity.friendJoinedSub', { friend: n.preview }) : t('activity.friendJoinedSubNoFriend') };
    case 'challenge_accept': return { who, action: t('activity.challengeAccepted'), context: t('activity.challengeAcceptedSub') };
    case 'challenge_result': return { who, action: t('activity.challengeDone'), context: localizeDuelResult(n.preview) || undefined };
    case 'new_objective': {
      const days = hasSchedule(n.objectives?.training_days) ? t('activity.trains', { days: daysLabel(n.objectives?.training_days, true) }) : undefined;
      return { who, action: t('activity.newObjective'), context: [n.objectives?.title ? n.objectives.title.trim() : '', days].filter(Boolean).join('  ') || undefined };
    }
    default: return { who, action: '' };
  }
}

// Petite pastille d'icône posée sur la photo : on repère le type d'un coup d'œil.
const ICON: Record<string, any> = {
  nudge: 'flash', nudge_answered: 'flame', reaction: 'heart', comment_like: 'heart', comment: 'chatbubble', reply: 'chatbubble', friend_post: 'camera', tag_endorse: 'ribbon',
  at_gym: 'location', duo_tag: 'people', friend_accept: 'checkmark', invite_joined: 'person-add', friend_joined: 'person-add', challenge_accept: 'flash', challenge_result: 'trophy', new_objective: 'flag', congrats: 'trophy',
};

/** « à l'instant », « 12 min », « 3 h », « 2 j » : court, pour ne pas encombrer la ligne. */
function shortAgo(iso: string) {
  const sec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (sec < 60) return t('activity.agoNow');
  if (sec < 3600) return t('activity.agoMin', { n: Math.floor(sec / 60) });
  if (sec < 86400) return t('activity.agoH', { n: Math.floor(sec / 3600) });
  return t('activity.agoD', { n: Math.floor(sec / 86400) });
}

function sectionOf(iso: string) {
  const d = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (d >= today) return t('activity.today');
  if (Date.now() - d.getTime() < 7 * 24 * 3600 * 1000) return t('activity.thisWeek');
  return t('activity.earlier');
}

function Avatar({ id, ...p }: { id?: string | null; url?: string | null; name: string; size: number }) {
  // En haut à droite : le bas de la photo porte déjà la pastille du type d'activité.
  return <View><AvatarPhoto {...p} /><FlameBadge userId={id} size={p.size} corner="top" /></View>;
}

function AvatarPhoto({ url, name, size }: { url?: string | null; name: string; size: number }) {
  return url
    ? <CachedImage uri={url} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#222' }} />
    : <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: size * 0.4, fontFamily: F.bold }}>{name.charAt(0).toUpperCase()}</Text></View>;
}

// Une ligne compacte, sans carte : visage, une phrase, le contexte en petit, la vignette du post à droite.
function ActivityRow({ e, onPress, onAvatar }: { e: Entry; onPress: () => void; onAvatar: () => void }) {
  const n = e.rows[0];
  const c = copyOf(e);
  const unread = e.rows.some(r => !r.read_at);
  const thumb = n.updates?.photo_url;
  const faces = e.rows.slice(0, 3);
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: unread ? '#fff' : 'transparent', marginRight: -4 }} />
      {faces.length > 1 ? (
        <View style={{ width: 44, height: 44 }}>
          {faces.slice(0, 2).map((r, i) => (
            <View key={r.id} style={{ position: 'absolute', left: i * 12, top: i * 12, borderRadius: 17, borderWidth: 2, borderColor: '#111' }}>
              <Avatar id={r.actor_id} url={r.actor?.avatar_url} name={r.actor?.full_name || '?'} size={30} />
            </View>
          ))}
        </View>
      ) : (
        <TouchableOpacity onPress={onAvatar} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
          <View>
            <Avatar id={n.actor_id} url={n.actor?.avatar_url} name={n.actor?.full_name || '?'} size={44} />
            {!!ICON[n.type] && (
              <View style={{ position: 'absolute', right: -3, bottom: -3, width: 19, height: 19, borderRadius: 10, backgroundColor: '#fff', borderWidth: 2, borderColor: '#111', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={ICON[n.type]} size={9} color="#000" />
              </View>
            )}
          </View>
        </TouchableOpacity>
      )}

      <View style={{ flex: 1 }}>
        <Text style={{ color: '#fff', fontSize: 14, lineHeight: 19, fontFamily: F.regular }} numberOfLines={2}>
          <Text style={{ fontFamily: F.bold }}>{c.who}</Text> {c.action} <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12 }}>{shortAgo(n.created_at)}</Text>
        </Text>
        {!!c.context && <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12.5, lineHeight: 17, fontFamily: F.regular, marginTop: 1 }} numberOfLines={1}>{c.context}</Text>}
      </View>

      {thumb && isVideo(thumb) ? (
        <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <VideoPoster uri={thumb} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
          <Ionicons name="play" size={15} color="#ddd" />
        </View>
      ) : thumb ? (
        <CachedImage uri={thumb} style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: '#1a1a1a' }} />
      ) : null}
    </TouchableOpacity>
  );
}

/** Ce qui attend une réponse (demandes d'ami, défis reçus) : en tête, bien visible. */
function ActionCard({ icon, title, sub, button, faces, onPress }: { icon: any; title: string; sub?: string; button: string; faces?: { id: string; full_name: string; avatar_url: string | null }[]; onPress: () => void }) {
  return (
    <GlassCard radius={22} style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 14, paddingRight: 12 }}>
        {faces && faces.length > 0
          ? <Faces people={faces} size={38} />
          : <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={18} color="#fff" /></View>}
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#fff', fontSize: 15, fontFamily: F.bold }} numberOfLines={1}>{title}</Text>
          {!!sub && <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontFamily: F.regular, marginTop: 1 }} numberOfLines={1}>{sub}</Text>}
        </View>
        <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={{ height: 34, borderRadius: 17, paddingHorizontal: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#000', fontSize: 13, fontFamily: F.extrabold }}>{button}</Text>
        </TouchableOpacity>
      </View>
    </GlassCard>
  );
}

export function ActivityScreen({ overlay, covered, currentUserId, backdropUrl, onClose, onViewProfile, onOpenFriends, onDuoReply, onPost, weekBoard, openNotification }: {
  /** Notification touchée : son post s'ouvre directement (commentaire, réaction, réponse). */
  openNotification?: string | null;
  /** true : s'affiche par-dessus la page en cours (floutée) au lieu d'un fond à part. */
  overlay?: boolean;
  /** Navigation fluide : un profil est ouvert par-dessus l'Activité, qui reste montée. La vidéo du post s'arrête. */
  covered?: boolean;
  currentUserId: string | null;
  /** Ta photo de profil, pour le fond de verre. */
  backdropUrl?: string | null;
  onClose: () => void;
  onViewProfile: (id: string) => void;
  onOpenFriends: () => void;
  onDuoReply?: (authorId: string) => void;
  /** Astuce du jour : ouvre la publication (« Poster à deux »). */
  onPost?: () => void;
  /** La semaine du cercle est affichée dans l'en-tête du fil : sa carte jumelle d'ici (« Ton cercle cette semaine ») s'efface. */
  weekBoard?: boolean;
}) {
  const tip = FEATURES.activityTips ? tipOfTheDay() : null;
  // Quelqu'un du cercle décroche : la carte du cercle (et son bouton « Relancer ») passe devant l'astuce du jour.
  const [someoneToNudge, setSomeoneToNudge] = useState(false);
  useEffect(() => {
    if (!FEATURES.manualNudges) return;
    let alive = true;
    loadCircleRhythm().then(r => { if (alive) setSomeoneToNudge(!!r && r.toNudge.length > 0); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const insets = useSafeAreaInsets();
  // Apparition en fondu (le flou de la page dessous monte doucement).
  const appear = useRef(new Animated.Value(overlay ? 0 : 1)).current;
  useEffect(() => { if (overlay) Animated.timing(appear, { toValue: 1, duration: 220, easing: Easing.bezier(0.23, 1, 0.32, 1), useNativeDriver: true }).start(); }, [overlay, appear]);
  const [items, setItems] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [openPost, setOpenPost] = useState<{ u: Update; meta: FeedMeta; comments: boolean } | null>(null);
  const [openingPost, setOpeningPost] = useState(false);
  // Ce qui attend une réponse : demandes d'ami reçues et défis reçus.
  const [requests, setRequests] = useState<{ id: string; full_name: string; avatar_url: string | null }[]>([]);
  const [duelInvites, setDuelInvites] = useState<Duel[]>([]);
  // Change à chaque tirage vers le bas : la régularité du cercle se recalcule.
  const [rhythmKey, setRhythmKey] = useState(0);

  // L'Activité s'affiche d'abord depuis la mémoire du téléphone, comme le fil et le profil (audit du 30/11/2026) :
  // avant, la roue tournait à chaque ouverture, le temps de quatre ou cinq allers-retours à la suite.
  const painted = useRef(false);
  const load = async (silent = false) => {
    if (!currentUserId) return;
    if (silent) setRhythmKey(k => k + 1);
    if (!silent && !painted.current) setLoading(true);
    const { data, error } = await supabase
      .from('notifications')
      .select('id, type, created_at, read_at, actor_id, update_id, comment_id, objective_id, emoji, preview, actor:users!notifications_actor_id_fkey(full_name, avatar_url), updates(photo_url, objectives(emoji, title)), objectives(emoji, title)')
      .eq('recipient_id', currentUserId)
      .order('created_at', { ascending: false })
      .limit(60);
    if (!error && data) {
      const rows = data as unknown as Row[];
      // Visages et vignettes de 44 pt : versions réduites, mises en mémoire.
      const [avatars, thumbs] = await Promise.all([
        signAvatars(rows.map(r => r.actor?.avatar_url)),
        signMany(rows.map(r => r.updates?.photo_url), { width: 200 }),
      ]);
      rows.forEach(r => {
        if (r.actor?.avatar_url) r.actor.avatar_url = avatars[r.actor.avatar_url] ?? null;
        if (r.updates?.photo_url) r.updates.photo_url = thumbs[r.updates.photo_url] ?? null;
      });
      // Jours d'entraînement des nouveaux objectifs : requête à part, ignorée tant que la base ne les connaît pas.
      const objIds = [...new Set(rows.filter(r => r.type === 'new_objective' && r.objective_id).map(r => r.objective_id as string))];
      if (objIds.length > 0) {
        const { data: days } = await supabase.from('objectives').select('id, training_days').in('id', objIds);
        const byId = new Map((days || []).map((d: any) => [d.id, d.training_days as number[] | null]));
        rows.forEach(r => { if (r.type === 'new_objective' && r.objectives && r.objective_id) r.objectives.training_days = byId.get(r.objective_id) ?? null; });
      }
      // Les demandes d'ami et les invitations de défi vivent en tête de page (« À traiter »), tant qu'elles
      // attendent une réponse : on ne les répète pas dans la liste.
      const list = rows.filter(r => r.type !== 'friend_request' && r.type !== 'challenge_invite');
      setItems(list);
      // Les lignes sont là : plus de roue, les demandes d'ami du haut de page arrivent juste après.
      painted.current = true;
      setLoading(false);
      const [pend, duels] = await Promise.all([
        supabase.from('friendships')
          .select('requester:users!friendships_requester_id_fkey(id, full_name, avatar_url)')
          .eq('receiver_id', currentUserId).eq('status', 'pending'),
        FEATURES.duels ? loadDuels() : Promise.resolve(null),
      ]);
      const reqs = ((pend.data || []) as any[]).map(f => f.requester).filter(Boolean);
      const signed = await signAvatars(reqs.map((r: any) => r.avatar_url));
      const pendingList = reqs.map((r: any) => ({ id: r.id, full_name: r.full_name, avatar_url: r.avatar_url ? signed[r.avatar_url] ?? null : null }));
      setRequests(pendingList);
      // Tout est marqué lu en ouvrant : la copie gardée l'est aussi, sinon la prochaine ouverture rallumerait les points.
      const now = new Date().toISOString();
      cacheSet(`activity.${currentUserId}`, { items: list.map(r => (r.read_at ? r : { ...r, read_at: now })), requests: pendingList });
      setDuelInvites((duels || []).filter(d => d.status === 'pending' && !d.sentByMe));
      // Ouvrir le fil vaut lecture : la pastille rouge du cœur disparaît.
      if (rows.some(r => !r.read_at)) {
        supabase.from('notifications').update({ read_at: new Date().toISOString() })
          .eq('recipient_id', currentUserId).is('read_at', null).then(() => {});
        setAppBadge(0);
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!currentUserId) return;
    let alive = true;
    cacheGet<{ items: Row[]; requests: { id: string; full_name: string; avatar_url: string | null }[] }>(`activity.${currentUserId}`, 12 * 3600 * 1000).then(saved => {
      if (!alive || !saved || painted.current) return;
      painted.current = true;
      setItems(saved.items || []);
      setRequests(saved.requests || []);
      setLoading(false);
    });
    load();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  // Navigation fluide (30/11/2026, FEATURES.smoothNav) : le post s'ouvre en calque par-dessus la liste, qui reste
  // montée dessous et garde sa position. À `false` : l'ancien code, le post remplace la liste (qui repart du haut).
  const layered = FEATURES.smoothNav;
  // Un post est en train de s'ouvrir : un deuxième appui rapide ne le charge pas une seconde fois.
  const opening = useRef(false);

  // Rouvre le post concerné, avec ses réactions et son compteur de commentaires.
  const showPost = async (updateId: string, comments: boolean) => {
    if (layered && opening.current) return;
    opening.current = true;
    setOpeningPost(true);
    const res = await loadPost(updateId, currentUserId).finally(() => { opening.current = false; });
    setOpeningPost(false);
    if (!res) { Alert.alert(t('activity.postNotFound'), t('activity.postNotFoundText')); return; }
    setOpenPost({ ...res, comments });
  };

  // Arrivé par une notification : on retrouve son post et on l'ouvre, comme un appui dans la liste.
  const openedNotif = useRef<string | null>(null);
  useEffect(() => {
    if (!openNotification || !currentUserId || openedNotif.current === openNotification) return;
    openedNotif.current = openNotification;
    supabase.from('notifications').select('type, update_id').eq('id', openNotification).maybeSingle().then(({ data }) => {
      if (data?.update_id) showPost(data.update_id, ['comment', 'reply', 'comment_like'].includes(data.type));
    }, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNotification, currentUserId]);

  const onPressItem = (n: Row) => {
    if (n.update_id) return showPost(n.update_id, ['comment', 'reply', 'comment_like'].includes(n.type));
    if (n.actor_id) return onViewProfile(n.actor_id);
  };

  // Le post ouvert : le même contenu dans les deux navigations, seul ce qui l'entoure change.
  const postBody = openPost ? (
    <>
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        <TouchableOpacity style={s.backBtn} onPress={() => setOpenPost(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={t('common.back')}>
          <Ionicons name={dirIcon('chevron-back')} size={20} color="#888" />
        </TouchableOpacity>
        <Text style={s.headerTitle}>{t('activity.post')}</Text>
        <View style={{ width: 34 }} />
      </View>
      <ScrollView style={s.feed} contentContainerStyle={[s.feedPad, { paddingBottom: 40 + insets.bottom }]}>
        <FeedCard
          u={openPost.u}
          meta={openPost.meta}
          currentUserId={currentUserId}
          openCommentsOnMount={openPost.comments}
          // Un profil ouvert par-dessus (toucher l'auteur du post) : la vidéo s'arrête, elle reprend au retour.
          isActive={!covered}
          onDuoReply={onDuoReply}
          onOpenProfile={onViewProfile}
          onDeleted={() => { setOpenPost(null); load(true); }}
          onBlocked={() => { setOpenPost(null); load(true); }}
        />
      </ScrollView>
    </>
  ) : null;

  if (!layered && postBody) {
    return (
      // En calque, le post couvre tout l'écran comme la liste : sinon il se place sous la page restée montée dessous.
      <View style={[s.container, overlay && { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 20 }]}>
        {postBody}
      </View>
    );
  }

  // Regroupe les réactions d'un même post, puis aplatit la liste avec des intertitres « Aujourd'hui / Cette semaine / Plus tôt ».
  const entries = groupRows(items);
  const rows: ({ kind: 'section'; title: string } | { kind: 'entry'; e: Entry })[] = [];
  let current = '';
  entries.forEach(e => {
    const sec = sectionOf(e.rows[0].created_at);
    if (sec !== current) { rows.push({ kind: 'section', title: sec }); current = sec; }
    rows.push({ kind: 'entry', e });
  });
  const fresh = items.filter(n => !n.read_at).length;
  const nothing = entries.length === 0 && requests.length === 0 && duelInvites.length === 0;

  const top = (
    <View>
      <View style={{ paddingTop: 2, paddingBottom: 14 }}>
        <Text style={{ color: '#fff', fontSize: 28, fontFamily: F.black, letterSpacing: -0.8 }}>{t('main.activity')}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, fontFamily: F.regular, marginTop: 2 }}>
          {requests.length + duelInvites.length > 0 ? t('activity.toHandle', { n: requests.length + duelInvites.length }) : fresh > 0 ? tp('activity.fresh', fresh) : t('activity.upToDate')}
        </Text>
      </View>
      {requests.length > 0 && (
        <ActionCard
          icon="person-add"
          title={requests.length === 1 ? t('activity.wantsToJoin', { name: requests[0].full_name }) : t('activity.requests', { n: requests.length })}
          sub={requests.length === 1 ? t('activity.acceptToFollow') : whoLabel(requests.map(r => ({ actor: { full_name: r.full_name } } as Row))).text}
          button={t('activity.see')}
          faces={requests}
          onPress={onOpenFriends}
        />
      )}
      {duelInvites.map(d => (
        <ActionCard
          key={d.id}
          icon="flash"
          title={t('activity.challengesYou', { name: d.otherName.split(' ')[0] })}
          sub={t('activity.weekDuel')}
          button={t('activity.answer')}
          faces={[{ id: d.otherId, full_name: d.otherName, avatar_url: d.otherAvatar }]}
          onPress={() => onViewProfile(d.otherId)}
        />
      ))}
      {/* Ce qui était en haut du fil : le cercle, la salle, les duels. Compact, avant les notifications. */}
      {/* Avec la semaine du cercle (pastille de l'en-tête), la carte du cercle ferait doublon : il reste l'astuce du jour. */}
      {tip && (weekBoard || !someoneToNudge)
        ? <ActivityTip tip={tip} onAction={a => (a === 'friends' ? onOpenFriends() : onPost?.())} />
        : weekBoard ? null : <CircleRhythmCard onOpenProfile={onViewProfile} reloadKey={rhythmKey} />}
      <PresenceCard compact />
      {FEATURES.duels && <DuelBanner onOpenProfile={onViewProfile} reloadKey={rhythmKey} />}
      {FEATURES.duels && <ChallengeFriendButton onSent={() => setRhythmKey(k => k + 1)} />}
      <CloseCircleCard onOpenProfile={onViewProfile} />
    </View>
  );

  return (
    <Animated.View style={[s.container, overlay && { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'transparent', opacity: appear, zIndex: 20 }]}>
      {overlay ? (
        <>
          <BlurView intensity={70} tint="dark" experimentalBlurMethod={ANDROID_BLUR_METHOD} style={StyleSheet.absoluteFill} />
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,10,10,0.38)' }]} />
        </>
      ) : <GlassBackdrop avatarUrl={backdropUrl ?? null} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingTop: insets.top + 8, paddingBottom: 8 }}>
        <GlassIconButton icon="chevron-back" label={t('common.back')} onPress={onClose} />
        {openingPost && <ActivityIndicator color="#fff" size="small" />}
      </View>

      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>
      ) : (
        <FlatList
          data={rows}
          // Avant le 30/11/2026, la clé contenait la position de la ligne : une seule notification nouvelle décalait
          // toutes les positions, et React reconstruisait toutes les lignes. Chaque intertitre n'apparaît qu'une fois
          // et chaque entrée a déjà une clé unique (la notification, ou le post dont les réactions sont regroupées).
          keyExtractor={(r, i) => (layered ? (r.kind === 'section' ? `s-${r.title}` : r.e.key) : (r.kind === 'section' ? `s-${r.title}` : r.e.key) + i)}
          contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: 48 + insets.bottom }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(true); setRefreshing(false); }} tintColor="#fff" colors={['#fff']} progressBackgroundColor="#1a1a1a" />}
          ListHeaderComponent={top}
          ListEmptyComponent={nothing ? (
            <GlassCard radius={28} style={{ marginTop: 6 }}>
              <View style={{ padding: 24, alignItems: 'center' }}>
                <Text style={{ color: '#fff', fontSize: 20, fontFamily: F.black }}>{t('activity.emptyTitle')}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, lineHeight: 20, marginTop: 6, textAlign: 'center' }}>
                  {t('activity.emptyText')}
                </Text>
              </View>
            </GlassCard>
          ) : null}
          renderItem={({ item: r }) => {
            if (r.kind === 'section') {
              return <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, fontFamily: F.bold, letterSpacing: 1.5, marginTop: 18, marginBottom: 4 }}>{r.title.toUpperCase()}</Text>;
            }
            const n = r.e.rows[0];
            return <ActivityRow e={r.e} onPress={() => onPressItem(n)} onAvatar={() => n.actor_id && onViewProfile(n.actor_id)} />;
          }}
        />
      )}
      {/* Navigation fluide : le post en calque par-dessus la liste, qui garde sa position de défilement. */}
      {layered && postBody && openPost && (
        <Layer key={openPost.u.id} zIndex={21}>
          <View style={s.container}>{postBody}</View>
        </Layer>
      )}
    </Animated.View>
  );
}
