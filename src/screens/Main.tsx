import { useState, useEffect, useRef, useMemo, useCallback, startTransition } from 'react';
import { ProfileLayers, ProfileLayersHandle } from '../components/ProfileLayers';
import { loadPostFriends } from '../lib/postFriends';
import { View, Text, TouchableOpacity, ScrollView, FlatList, Image, Alert, ActivityIndicator, Animated, Easing, Pressable, RefreshControl, StyleSheet, Platform, AppState, Keyboard, BackHandler } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { HeaderBell } from '../components/HeaderBell';
import * as Haptics from 'expo-haptics';
import { supabase, currentUser, storedUserId } from '../lib/supabase';
import { loadWeekState, frError, inUnit } from '../lib/helpers';
import type { WeekState } from '../lib/weekly';
import { signMany, signAvatars, signOne } from '../lib/storage';
import { cacheGet, cacheSet, memoGet, memoSet } from '../lib/cache';
import { mark } from '../lib/perf';
import { setAppBadge } from '../lib/badge';
import { selectObjectives } from '../lib/objectives';
import { NAV_BOTTOM_MIN, navClearance, hasSchedule, daysLabel, GLASS_OBJECTIVES, GLASS_FRIENDS, QUICK_START } from '../constants';
import { Update, Objective, FeedMeta } from '../lib/types';
import { s, F } from '../styles';
import { loadFlames, setFlame } from '../lib/flames';
import { loadAmbassadors, knownAmbassadorIds, isAmbassador } from '../lib/ambassadors';
import { setMe } from '../lib/me';
import { FeedCardInFeed } from '../components/FeedCard';
import { NavTab, navLabelStyle } from '../components/NavTab';
import { GlassSurface, LIQUID_GLASS } from '../components/GlassSurface';
import { CreateObjectiveModal } from '../components/CreateObjectiveModal';
import { RaceIntroModal } from '../components/RaceIntroModal';
import { WelcomeModal, welcomePending } from '../components/WelcomeFlow';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ObjectiveDoneModal, DoneObjective } from '../components/ObjectiveDoneModal';
import { JourneyModal } from '../components/JourneyModal';
import { isRhythm, deadlinePassed, addWeeks, localDay, rhythmTarget, deadlineLabel, weeksBetween } from '../lib/goal';
import { SetupCard, setupKey, type SetupSnap } from '../components/SetupCard';
import { PendingRequestsCard } from '../components/PendingRequestsCard';
import { CircleTodayCard, circleTodayKey, circleTodayFromCache, type CircleTodaySnap } from '../components/CircleTodayCard';
import { Pane, Layer, underLayer } from '../components/Layers';
import { CircleWinsCard } from '../components/CircleWinsCard';
import { DuelBanner } from '../components/DuelCard';
import { loadDuels, proposeDuel } from '../lib/duel';
import { loadMuted, onMutedChange } from '../lib/notifSettings';
import { track } from '../lib/track';
import { FeedSkeleton } from '../components/Skeleton';
import { FriendsTab } from './FriendsTab';
import { ProfileScreen } from './ProfileScreen';
import { FriendProfileScreen } from './FriendProfileScreen';
import { ActivityScreen } from './ActivityScreen';
import { NotifNudge, type NotifNudgeReason } from '../components/NotifNudge';
import { attachDuoNames, attachReactors, deleteObjective, POST_SELECT } from '../lib/posts';
import { validatedDuoIds, answeredDuoIds } from '../lib/duo';
import { ObjectiveEditSheet } from '../components/ObjectiveEditSheet';
import { ObjectivesTab } from '../components/ObjectivesTab';
import { CircleTab } from '../components/CircleTab';
import { useCloseCircle } from '../lib/closeCircle';
import { t, unitLabel, dirIcon, isRTL } from '../i18n';
import { FEATURES, DISCOVER_MAX_FRIENDS, circleWeekOn, circleTabOn } from '../lib/features';
import { loadCircleWeek, type CircleWeek } from '../lib/circleWeek';
import { CircleWeekPill, CircleWeekBoard } from '../components/CircleWeek';
import { ChallengeCard, ChallengeBoard } from '../components/PromoChallenge';
import { RdvSlotCard, GymAskCard, GymAskModal } from '../components/RendezVous';
import { loadChallenge, type Challenge } from '../lib/challenge';
import { DiscoverFeed } from '../components/DiscoverFeed';
import { healMyBlurhashes } from '../lib/blurhash';
import { InviteCircleCard } from '../components/InviteCircleCard';
import { KnowThemCarousel } from '../components/KnowThemCarousel';
import { SoloCard } from '../components/SoloCard';
import { myInviteLink } from '../lib/invites';
import { loadFriendIds } from '../lib/circle';
import { maybeAskForUpdate } from '../lib/updatePrompt';

const PAGE_SIZE = 20;
const FEED_WINDOW_HOURS = 24;
// Essai du 19/11/2026 : avec moins de 5 amis, 24 heures laissent le fil presque toujours vide. Il montre alors la semaine.
const SMALL_CIRCLE = 5;
const SMALL_CIRCLE_HOURS = 7 * 24;

// Pastille de verre de l'onglet actif. Elle glisse d'un onglet à l'autre en
// s'étirant puis en reprenant sa forme : c'est ce qui donne l'impression de liquide.
function GlassBubble({ visible, pillWidth, anim, icon, label }: {
  visible: boolean;
  pillWidth: number;
  anim: Animated.Value;
  icon: any;
  label?: string;
}) {
  if (!visible) return null;
  const slot = (pillWidth - 12) / 2;
  // Avec le mot sous l'icône, la pastille s'élargit pour le contenir (64 au plus, jamais plus large que sa place).
  const withLabel = FEATURES.navLabels && !!label;
  const bubbleSize = withLabel ? Math.min(64, slot) : 48;
  // En hébreu la pastille part du bord droit (left devient right) : on la décale vers la gauche.
  const dir = isRTL() ? -1 : 1;
  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [dir * (6 + slot / 2 - bubbleSize / 2), dir * (6 + slot + slot / 2 - bubbleSize / 2)],
  });
  // Mi-parcours : la pastille s'allonge un peu et s'aplatit — volume conservé.
  const scaleX = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.3, 1], extrapolate: 'clamp' });
  const scaleY = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.9, 1], extrapolate: 'clamp' });
  // Seul le verre se déforme : l'icône reste nette, sinon elle a l'air étirée.
  return (
    <Animated.View pointerEvents="none" style={[s.navActiveBubble, withLabel && { width: bubbleSize, gap: 2 }, { transform: [{ translateX }] }]}>
      <Animated.View style={[StyleSheet.absoluteFillObject, { transform: [{ scaleX }, { scaleY }] }]}>
        {LIQUID_GLASS ? (
          <GlassSurface radius={24} variant="clear" tintColor="rgba(255,255,255,0.18)" style={StyleSheet.absoluteFillObject} />
        ) : (
          <View style={s.navActiveBubbleGlass} />
        )}
      </Animated.View>
      <Ionicons name={icon} size={22} color="#fff" />
      {withLabel && <Text style={[navLabelStyle, { color: '#fff' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.15}>{label}</Text>}
    </Animated.View>
  );
}

// Bouton "+" : il s'enfonce et rebondit, comme les contrôles en verre d'iOS 26.
function PostButton({ onPress }: { onPress: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  const spring = (toValue: number) =>
    Animated.spring(scale, { toValue, useNativeDriver: true, friction: 5, tension: 220 }).start();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('nav.post')}
      onPressIn={() => { spring(0.88); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); }}
      onPressOut={() => spring(1)}
    >
      <Animated.View style={[s.navPostStandalone, { transform: [{ scale }] }]}>
        <Ionicons name="add" size={30} color="#000" />
      </Animated.View>
    </Pressable>
  );
}

/** Même contenu : on garde l'ancien objet, pour que ce qui l'affiche (onglet mémorisé) ne se redessine pas. */
const sameJSON = (a: unknown, b: unknown) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };

export function Main({ onPost, navIntent, onNavIntentHandled, postedAt, covered = false }: {
  // duoWith : ouvre la publication avec cet ami déjà identifié (réponse à un duo).
  onPost: (opts?: { duoWith?: string; from?: string }) => void;
  navIntent?: string | null;
  onNavIntentHandled?: () => void;
  /** Heure de la dernière publication (App.tsx) : de retour dans le fil, on propose les notifications. */
  postedAt?: number | null;
  /** L'écran Publier est ouvert par-dessus (FEATURES.postLayer) : le fil reste monté mais se tient tranquille. */
  covered?: boolean;
}) {
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const insets = useSafeAreaInsets();
  const bottomPad = navClearance(insets.bottom);
  const [tab, setTab] = useState('feed');
  const [userId, setUserId] = useState<string | null>(null);
  const [updates, setUpdates] = useState<Update[]>([]);
  // Duos auxquels j'ai déjà répondu : un de mes posts identifie l'auteur, à moins d'1 h du sien.
  const duoDone = useMemo(() => (userId ? answeredDuoIds(updates, userId) : new Set<string>()), [updates, userId]);
  // Séances dont le duo est validé : les deux posts du binôme sont dans le fil, à moins d'1 h d'écart.
  const duoPairs = useMemo(() => validatedDuoIds(updates), [updates]);
  // Amis de ton cercle proche : une étoile à côté de leur prénom dans le fil.
  const { list: closeList } = useCloseCircle();
  const closeIds = useMemo(() => new Set((closeList || []).map(c => c.id)), [closeList]);
  const [feedMeta, setFeedMeta] = useState<Record<string, FeedMeta>>({});
  const [objectives, setObjectives] = useState<Objective[]>([]);
  // Pour l'onglet objectifs « verre » : ta photo en fond, et les jours postés de chaque objectif cette semaine.
  const [myAvatar, setMyAvatar] = useState<string | null>(null);
  const [activityByObj, setActivityByObj] = useState<Record<string, Set<string>>>({});
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [loadingObj, setLoadingObj] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  // Premier objectif d'un compte qui n'en a pas : le parcours de l'accueil (sport, trois profils, premier post),
  // pas le formulaire complet. Ouvert une fois tout seul, puis depuis la carte du fil et l'onglet Objectifs.
  const [firstObj, setFirstObj] = useState(false);
  // 1.4 : un compte sans objectif ouvre aussi la création en une phrase (plus le carrousel de sports de l'accueil).
  const openCreate = () => (objectives.length === 0 && !QUICK_START ? setFirstObj(true) : setShowCreateModal(true));
  useEffect(() => {
    if (loadingObj || objectives.length > 0 || !userId) return;
    let alive = true;
    (async () => {
      const key = `reiz.firstobj.${userId}`;
      if (await AsyncStorage.getItem(key).catch(() => '1')) return;
      // Un compte tout neuf a l'accueil complet (App.tsx) : on ne double pas.
      if (await welcomePending(await currentUser())) return;
      await AsyncStorage.setItem(key, '1').catch(() => {});
      if (alive) setTimeout(() => { if (alive) (QUICK_START ? setShowCreateModal(true) : setFirstObj(true)); }, 800);
    })().catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingObj, objectives.length === 0, userId]);
  // Objectif en cours de modification (visibilité, jours d'entraînement, suppression).
  const [editing, setEditing] = useState<Objective | null>(null);
  // 1.4 : la série se compte en semaines réussies ; `week` porte aussi la semaine en cours (2 sur 3).
  const [week, setWeek] = useState<WeekState | null>(null);
  const streak = week?.weeks ?? 0;
  // Pile de profils ouverts : depuis le profil d'un ami, on peut ouvrir celui
  // d'un de ses amis, et « retour » revient au précédent.
  // Ancienne navigation seulement (FEATURES.smoothNav éteint) : la pile des profils. Avec la navigation fluide, elle
  // vit dans ProfileLayers (18/12/2026) : ouvrir un ami ne redessine plus Main, qui apprend après coup combien de
  // profils sont ouverts (profileDepth), pour mettre le fil en pause.
  const [profileStack, setProfileStack] = useState<string[]>([]);
  const layersRef = useRef<ProfileLayersHandle>(null);
  const [profileDepth, setProfileDepth] = useState(0);
  const onProfileDepth = useCallback((n: number) => startTransition(() => setProfileDepth(n)), []);
  const clearProfiles = () => { layersRef.current?.clear(); setProfileStack([]); };
  const viewingFriendId = profileStack.length ? profileStack[profileStack.length - 1] : null;
  // Navigation fluide (30/11/2026, FEATURES.smoothNav) : les profils s'ouvrent en calque par-dessus cette page, qui
  // reste montée dessous, et les onglets déjà visités restent en mémoire. À `false`, tout ce qui suit redevient
  // l'ancien code : un profil remplace la page, un onglet est démonté dès qu'on le quitte.
  const layered = FEATURES.smoothNav;
  const openProfile = (id: string) => {
    if (id === userId) { clearProfiles(); setShowActivity(false); setTab('profile'); return; }
    // La page reste montée dessous : sans ça, le champ de recherche des Amis garderait le clavier par-dessus le profil.
    if (layered) { Keyboard.dismiss(); layersRef.current?.push(id); return; }
    setProfileStack(st => [...st, id]);
  };
  // Un profil est ouvert en calque : la page dessous est recouverte (ses vidéos et animations s'arrêtent).
  // Publier ouvert par-dessus (postLayer) compte comme un calque : vidéos arrêtées, fenêtres automatiques en attente.
  const profileOpen = (layered && profileDepth > 0) || covered;
  // Une amitié a bougé ailleurs que dans l'onglet Amis (demande acceptée dans le fil, ajout depuis un profil) :
  // l'onglet, resté monté, se relit à son prochain retour à l'écran.
  const [relationTick, setRelationTick] = useState(0);
  // Fonctions stables pour ProfileLayers (mémorisé) : elles appellent toujours la dernière version de Main, sans
  // que la pile des profils ait à se redessiner quand Main se redessine.
  const latestNav = useRef({ openProfile, onPost, relationChanged: () => {} });
  latestNav.current = {
    openProfile,
    onPost,
    relationChanged: () => { setRelationTick(k => k + 1); fetchPendingCount(); if (userId) loadFeedPage(0, userId, true); },
  };
  const stableOpenProfile = useCallback((id: string) => latestNav.current.openProfile(id), []);
  const stableDuo = useCallback((friendId: string) => latestNav.current.onPost({ duoWith: friendId }), []);
  const stableRelationChanged = useCallback(() => latestNav.current.relationChanged(), []);
  // Même principe pour les onglets mémorisés (Cercle, Amis, Profil) : remplies plus bas, une fois les fonctions
  // de Main définies.
  const latestTabs = useRef<Record<string, (...a: any[]) => void>>({});
  const tabFn = useRef<Record<string, (...a: any[]) => void>>({}).current;
  const stableTab = (key: string) => (tabFn[key] ||= (...a: any[]) => latestTabs.current[key]?.(...a));
  // Onglets déjà ouverts une fois : ils restent montés, cachés quand ce n'est pas le leur.
  const seenTabs = useRef(new Set<string>(['feed'])).current;
  // Dernier état connu des cartes du haut du fil (mémoire du téléphone), lu en même temps que le fil mémorisé.
  const [headSnap, setHeadSnap] = useState<{ today: CircleTodaySnap | null; setup: SetupSnap | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  // Fil d'activité (cœur en haut à droite) et nombre d'éléments non lus.
  const [showActivity, setShowActivity] = useState(false);
  // La semaine du cercle (FEATURES.circleWeek) : son tableau s'ouvre par-dessus le fil, comme l'Activité.
  const [showWeekBoard, setShowWeekBoard] = useState(false);
  // Le défi des promos (FEATURES.promoChallenge, 11/12/2026) : sa carte en haut du fil, son classement par-dessus.
  // Gardé en mémoire puis sur le téléphone : la carte est là dès l'ouverture, au lieu d'arriver après les posts.
  const [challenge, setChallengeRaw] = useState<Challenge | null>(() => memoGet<Challenge | null>('challenge'));
  const challengeRef = useRef(challenge);
  challengeRef.current = challenge;
  const setChallenge = (c: Challenge | null) => { memoSet('challenge', c); cacheSet('challenge', c); setChallengeRaw(c); };
  const [showChallenge, setShowChallenge] = useState(false);
  // Notification du défi (dimanche 19 h, data.type « promo_challenge ») touchée : l'heure de l'appui. Le classement
  // s'ouvre dès que le défi est relu (comme le bilan du cercle avec weekAsk).
  const [challengeAsk, setChallengeAsk] = useState(0);
  // Notification touchée (« X a commenté ») : son identifiant, pour que l'Activité ouvre le post tout de suite.
  const [openNotification, setOpenNotification] = useState<string | null>(null);
  // Navigation fluide : le fil reste monté sous les autres onglets, sous l'Activité et sous un profil. Il n'est
  // « à l'écran » que si rien ne le recouvre : c'est ce qui autorise ses vidéos et ses animations à tourner.
  // Interrupteur éteint : toujours vrai (le fil n'existe que quand on le regarde).
  const feedFocused = !layered || (tab === 'feed' && !profileOpen && !showActivity && !showWeekBoard && !showChallenge);
  // Chaque retour sur le fil : ses cartes du haut se relisent en douce (avant, elles étaient reconstruites).
  const [feedFocusKey, setFeedFocusKey] = useState(0);
  const feedWasFocused = useRef(true);
  useEffect(() => {
    if (feedFocused && !feedWasFocused.current) setFeedFocusKey(k => k + 1);
    feedWasFocused.current = feedFocused;
  }, [feedFocused]);
  // Demande de notifications au bon moment (1.6, NotifNudge) : en fermant l'Activité, ou juste après un post.
  const [notifReason, setNotifReason] = useState<NotifNudgeReason | null>(null);
  // « Tu es à ta salle là ? » en fenêtre (FEATURES.gymAskPopup) : tant qu'elle est ouverte, la demande de notifications attend.
  const [gymAskOpen, setGymAskOpen] = useState(false);
  // La page « objectif course » est à l'écran : une fenêtre à la fois.
  const [raceOpen, setRaceOpen] = useState(false);
  const askNotifs = useCallback((reason: NotifNudgeReason, delay: number) => {
    if (!FEATURES.notifAskInContext) return;
    setTimeout(() => setNotifReason(r => r ?? reason), delay);
  }, []);
  const [unreadCount, setUnreadCount] = useState(0);
  // Nb d'amis acceptés — sert à savoir si le nouvel utilisateur a déjà lancé son cercle.
  // null = pas encore chargé (évite d'afficher la carte d'activation par erreur).
  const [friendCount, setFriendCount] = useState<number | null>(null);
  // 1.3 : rappel de mise à jour quand l'App Store a plus récent (une fois par version, voir updatePrompt.ts).
  useEffect(() => { const id = setTimeout(() => { if (!coveredRef.current) maybeAskForUpdate(); }, 4000); return () => clearTimeout(id); }, []);
  // Chantier 6 : amis avec qui un défi est déjà ouvert (le bouton « Lancer un défi » des posts en duo les évite).
  const [duelBusyIds, setDuelBusyIds] = useState<Set<string> | undefined>(undefined);
  const [duelKey, setDuelKey] = useState(0);
  // Relit les rythmes finis du cercle (carte du fil) : au rafraîchissement et quand un bilan vient de clore le mien.
  const [winsKey, setWinsKey] = useState(0);
  // La semaine du cercle (03/12/2026) : la pastille de l'en-tête et son tableau. Relue à chaque retour sur le fil et
  // quand ma propre semaine avance ; le geste « tirer pour actualiser » (winsKey) relit aussi les séances des amis.
  const [myUsername, setMyUsername] = useState<string | null>(null);
  const [myName, setMyName] = useState<string | null>(null);
  const meCard = useMemo(() => ({ name: myName, avatar: myAvatar }), [myName, myAvatar]);
  const [circleWeek, setCircleWeek] = useState<CircleWeek | null>(null);
  // Onglet Cercle (FEATURES.circleTab) : la semaine du cercle s'ouvre à tous, c'est le cœur de l'onglet.
  const circleTab = circleTabOn(myUsername);
  // Widget « Ton cercle » touché avant que le pseudo soit connu (voir l'effet des navIntent).
  const wantCircle = useRef(false);
  const weekOn = circleTab || circleWeekOn(myUsername);
  // La semaine a été lue au moins une fois (réussie ou non) : l'onglet sait s'il doit attendre ou dire « vide ».
  const [weekTried, setWeekTried] = useState(false);
  // La pastille s'affiche : il y a au moins un ami dans la semaine. Sert aussi à retirer la carte jumelle de l'Activité.
  const weekPill = weekOn && !!circleWeek && circleWeek.total >= 2;
  const weekForced = useRef(0);
  // Notification du bilan (dimanche 18 h, data.type « circle_week ») touchée : l'heure de l'appui. Le tableau s'ouvre
  // dès que la semaine est lue. Un compte sans la semaine du cercle reste sur le fil (rien ne s'ouvre, rien ne casse).
  const [weekAsk, setWeekAsk] = useState(0);
  const weekAsked = useRef(0);
  useEffect(() => {
    if (!weekOn || !userId) return;
    let alive = true;
    // Relu sur le serveur après une victoire, et quand on arrive par la notification (les chiffres annoncés sont ceux de 18 h).
    const force = winsKey !== weekForced.current || (weekAsk !== 0 && weekAsk !== weekAsked.current);
    weekForced.current = winsKey;
    weekAsked.current = weekAsk;
    loadCircleWeek(userId, force).then(d => { if (alive && d) setCircleWeek(prev => (sameJSON(prev, d) ? prev : d)); }).catch(() => {}).finally(() => { if (alive) setWeekTried(true); });
    return () => { alive = false; };
  }, [weekOn, userId, winsKey, feedFocusKey, week?.done, weekAsk, circleTab && tab === 'circle']);
  // Le défi : relu à chaque retour sur le fil, au « tirer pour actualiser » et quand ma semaine avance (je viens de
  // poster). Rien pour qui n'est dans aucun groupe d'un défi : la carte n'existe pas.
  useEffect(() => {
    if (!FEATURES.promoChallenge || !userId) return;
    let alive = true;
    if (memoGet('challenge') == null) cacheGet<Challenge | null>('challenge', 7 * 24 * 3600 * 1000).then(c => { if (alive && c && memoGet('challenge') == null) setChallengeRaw(c); });
    loadChallenge().then(d => { if (alive && !sameJSON(challengeRef.current, d)) setChallenge(d); }).catch(() => {});
    return () => { alive = false; };
  }, [userId, winsKey, feedFocusKey, week?.done, challengeAsk]);
  useEffect(() => {
    if (!challengeAsk || !challenge) return;
    setChallengeAsk(0);
    // Défi arrivé trop tard (réseau lent), ou parti ailleurs entre-temps : on n'ouvre rien par surprise.
    if (Date.now() - challengeAsk > 15000 || tab !== 'feed' || showActivity || profileOpen || showWeekBoard || showChallenge) return;
    track('promo_challenge_open', { from: 'push', state: challenge.state, week: challenge.week }, 'feed');
    setShowChallenge(true);
  }, [challengeAsk, challenge]);
  useEffect(() => {
    // Onglet Cercle : la notification du bilan ouvre l'onglet, sans attendre la lecture de la semaine.
    if (weekAsk && circleTab) { setWeekAsk(0); setTab('circle'); return; }
    if (!weekAsk || !weekPill || !circleWeek) return;
    setWeekAsk(0);
    // Semaine arrivée trop tard (réseau lent), ou parti ailleurs entre-temps : on n'ouvre rien par surprise.
    if (Date.now() - weekAsk > 15000 || tab !== 'feed' || showActivity || profileOpen || showWeekBoard) return;
    track('circle_week_open', { validated: circleWeek.validated, total: circleWeek.total, days_left: circleWeek.daysLeft, from: 'push' }, 'feed');
    setShowWeekBoard(true);
  }, [weekAsk, weekPill, circleWeek]);
  // Flou du fil (15/11/2026) : rien posté depuis 7 jours, compte de plus de 3 jours. Relu à chaque chargement du fil.
  const [feedLocked, setFeedLocked] = useState(false);
  // Le fil montre 7 jours (petit cercle) : les textes « dernières 24 h » et « pour aujourd'hui » suivent.
  const [weekFeed, setWeekFeed] = useState(false);
  // Audit du 20/11/2026 : le flou relisait à part ma dernière séance, ma date d'inscription et mon nombre d'objectifs
  // (3 requêtes à chaque ouverture). Il se sert maintenant de ce que le fil lit déjà : la série (dernière séance sur
  // un an), mon profil (date d'inscription) et mes objectifs.
  const [lastPostAt, setLastPostAt] = useState<string | null | undefined>(undefined);
  const [accountSince, setAccountSince] = useState<string | null>(null);
  useEffect(() => {
    if (!FEATURES.weeklyBlur) return;
    // Dans le doute (dernière séance ou date d'inscription pas encore lues, lecture ratée), le fil reste net.
    if (lastPostAt === undefined || !accountSince || loadingObj) return;
    // Essai du 19/11/2026 : quelqu'un qui n'a aucun objectif est venu suivre un proche (« Suis-moi », dit
    // l'invitation). Il n'a rien à poster : son fil reste net et il peut réagir. Dès qu'il a un objectif, la règle joue.
    if (FEATURES.supporters && objectives.length === 0) { setFeedLocked(false); return; }
    const DAY = 24 * 3600 * 1000;
    const lastAt = lastPostAt ? new Date(lastPostAt).getTime() : 0;
    setFeedLocked(Date.now() - lastAt > 7 * DAY && Date.now() - new Date(accountSince).getTime() > 3 * DAY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastPostAt, accountSince, loadingObj, objectives.length]);
  useEffect(() => {
    if (!FEATURES.duels) return;
    loadDuels().then(list => {
      if (list) setDuelBusyIds(new Set(list.filter(d => d.status === 'active' || d.status === 'pending').map(d => d.otherId)));
    }).catch(() => {});
  }, [duelKey]);
  const challengeFromFeed = (id: string, name: string) => {
    const who = name.split(' ')[0];
    Alert.alert(t('duelCard.confirmTitle', { name: who }), t('friendProfile.duelConfirm', { name: who }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('duelCard.challenge'), onPress: async () => {
        const err = await proposeDuel(id);
        if (err) { Alert.alert(t('duelCard.duel'), err); return; }
        track('duel_propose', { from: 'feed' }, 'feed');
        setDuelKey(k => k + 1);
      } },
    ]);
  };
  // Offset réel en base (avant filtrage des posts privés) pour une pagination exacte
  const dbOffset = useRef(0);
  // Cartes dont un bout au moins est à l'écran : leurs vidéos jouent. Avant le 31/10/2026, seule la carte la plus
  // visible jouait (60 % au moins) : dès qu'on faisait défiler, la vidéo s'arrêtait et laissait un cadre gris.
  const [visibleIds, setVisibleIds] = useState<Set<string>>(new Set());
  // Toucher « Accueil » quand on est déjà sur le fil remonte tout en haut (comme Instagram).
  const feedRef = useRef<FlatList<Update>>(null);
  const viewabilityConfigCallbackPairs = useRef([{
    viewabilityConfig: { itemVisiblePercentThreshold: 1, minimumViewTime: 0 },
    onViewableItemsChanged: ({ viewableItems }: { viewableItems: { item: Update; isViewable: boolean }[] }) => {
      setVisibleIds(new Set(viewableItems.filter(v => v.isViewable).map(v => v.item.id)));
    },
  }]).current;

  const fetchPendingCount = async (uid?: string | null) => {
    const id = uid ?? userId;
    if (!id) return;
    const { count, error } = await supabase.from('friendships').select('id', { count: 'exact', head: true }).eq('receiver_id', id).eq('status', 'pending');
    if (error) return;
    setPendingCount(count || 0);
    countsRef.current = { ...countsRef.current, pending: count || 0 };
    cacheSet(`counts.${id}`, countsRef.current);
  };

  const fetchUnread = async (uid?: string | null) => {
    const id = uid ?? userId;
    if (!id) return;
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', id).is('read_at', null);
    if (error) return;
    setUnreadCount(count || 0);
    setAppBadge(count || 0);
    countsRef.current = { ...countsRef.current, unread: count || 0 };
    cacheSet(`counts.${id}`, countsRef.current);
  };

  // Le nombre d'amis vient de la liste du cercle (même requête que le fil) : une requête de moins.
  const fetchFriendCount = async (uid?: string | null) => {
    const id = uid ?? userId;
    if (!id) return;
    await fetchCircle(id, true);
  };

  // Derniers compteurs connus (demandes, non lus, amis), gardés pour l'ouverture suivante.
  const countsRef = useRef<{ pending?: number; unread?: number; friends?: number }>({});

  // Le fil est déjà à l'écran (mémoire locale ou chargement précédent) : on ne remet pas le squelette.
  const painted = useRef(false);
  // Ton cercle (toi + tes amis), gardé d'un lancement à l'autre : le fil démarre sans l'attendre.
  const circleRef = useRef<string[] | null>(null);

  const fetchCircle = async (uid: string, force = false): Promise<string[]> => {
    // Personnes distinctes : une amitié en double ne compte qu'une fois. Lecture partagée avec la carte des objectifs
    // terminés (lib/circle.ts) ; `null` : lecture ratée, on ne touche pas au nombre d'amis affiché.
    const friends = await loadFriendIds(uid, force);
    const ids = [uid, ...(friends ?? [])];
    cacheSet(`circle.${uid}`, ids);
    if (friends) { setFriendCount(ids.length - 1); cacheSet(`counts.${uid}`, { ...countsRef.current, friends: ids.length - 1 }); }
    return ids;
  };

  const emptyMeta = (): FeedMeta => ({ reactions: {}, mine: [], commentCount: 0 });

  // Charge une page du fil. L'ordre compte pour la vitesse : les posts et leurs photos s'affichent
  // d'abord ; réactions, commentaires et duos arrivent ensuite sans bloquer l'écran.
  const loadFeedPage = async (offset: number, uid: string, silent = false) => {
    if (offset === 0 && !silent && !painted.current) setLoadingFeed(true);
    if (offset > 0) setLoadingMore(true);

    // 1. Le cercle : la liste mémorisée tout de suite, vérifiée en parallèle.
    let circleIds = circleRef.current ?? await cacheGet<string[]>(`circle.${uid}`, 7 * 24 * 3600 * 1000);
    const fresh = offset === 0 ? fetchCircle(uid) : null;
    if (!circleIds && fresh) circleIds = await fresh;
    else if (fresh) {
      const known = circleIds;
      fresh.then(ids => {
        // Un ami a été ajouté ou retiré depuis : on relance une fois avec la bonne liste.
        if (known && [...ids].sort().join() !== [...known].sort().join()) { circleRef.current = ids; loadFeedPage(0, uid, true); }
      });
    }
    if (!circleIds) circleIds = [uid];
    circleRef.current = circleIds;

    // Le fil repart de zéro toutes les 24 h (fenêtre glissante) : on ne voit que
    // ce que le cercle a fait depuis hier à la même heure. L'historique complet
    // reste dans les profils.
    const weekly = FEATURES.weekFeedSmallCircle && circleIds.length - 1 < SMALL_CIRCLE;
    if (offset === 0) setWeekFeed(weekly);
    const since = new Date(Date.now() - (weekly ? SMALL_CIRCLE_HOURS : FEED_WINDOW_HOURS) * 3600 * 1000).toISOString();
    // Ambassadeurs de Reiz (01/12/2026) : leurs posts entrent dans le fil de tout le monde, amis ou non. Pour un
    // ambassadeur qui n'est pas mon ami, le serveur ne renvoie que les posts de ses objectifs réglés sur Public.
    // Ils ne comptent pas dans la taille du cercle (fenêtre du fil, nombre d'amis) : `circleIds` reste tel quel.
    const ambassadors = await knownAmbassadorIds();
    const feedIds = ambassadors.length ? [...new Set([...circleIds, ...ambassadors])] : circleIds;
    const { data, error } = await supabase
      .from('updates')
      .select(POST_SELECT)
      .in('user_id', feedIds)
      .is('archived_at', null) // phase 61 : mes posts archivés quittent mon fil aussi (ceux des autres, la base les cache)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error || !data) { setLoadingFeed(false); setLoadingMore(false); return; }

    setHasMore(data.length === PAGE_SIZE);
    dbOffset.current = offset + data.length;
    // Les posts liés à un objectif privé ne sont visibles que par leur auteur.
    // Amis en sourdine (phase 59) : leurs séances ne sont pas dans mon fil (ils restent amis, profil intact).
    const mutedIds = await loadMuted().catch(() => new Set<string>());
    const visible = (data as unknown as Update[]).filter(u => u.user_id === uid || u.objectives?.visibility !== 'private')
      .filter(u => u.user_id === uid || !mutedIds.has(u.user_id ?? ""));

    // 2. Le bucket est privé : chemins -> URLs signées. Presque toujours déjà en mémoire (voir storage.ts).
    const [signed, avatars] = await Promise.all([
      // La photo stockée, déjà allégée à l'envoi (1440 px, voir compressImage) : une seule requête pour toute la page,
      // la meilleure qualité, et pas de quota Supabase. Avant le 30/10/2026 : une requête par photo pour une version 1080 px.
      signMany(visible.map(u => u.photo_url)),
      signAvatars(visible.map(u => u.users?.avatar_url)),
    ]);
    // Lien de photo pas fabriqué (réseau faible) : la carte s'affiche sans son média ; on ne garde pas ce fil en
    // mémoire, sinon il reviendrait tel quel au prochain lancement (audit du 16/12).
    let unsigned = false;
    visible.forEach(u => {
      if (u.photo_url && !signed[u.photo_url]) unsigned = true;
      if (u.photo_url) u.photo_url = signed[u.photo_url] ?? undefined;
      if (u.users?.avatar_url) u.users.avatar_url = avatars[u.users.avatar_url] ?? undefined;
    });

    // 3. Premier affichage, sans attendre le reste. On garde les compteurs déjà connus (fil mémorisé).
    if (offset === 0) {
      setUpdates(visible);
      setFeedMeta(prev => Object.fromEntries(visible.map(u => [u.id, prev[u.id] ?? emptyMeta()])));
    } else {
      setUpdates(prev => [...prev, ...visible]);
      setFeedMeta(prev => ({ ...Object.fromEntries(visible.map(u => [u.id, emptyMeta()])), ...prev }));
    }
    painted.current = true;
    if (offset === 0) mark('fil:reseau');
    setLoadingFeed(false);
    setLoadingMore(false);

    // 4. La suite : réactions, commentaires, noms des duos, visages des réactions.
    const ids = visible.map(u => u.id);
    if (ids.length === 0) { if (offset === 0) cacheSet(`feed.${uid}`, { updates: [], meta: {} }); return; }
    // L'heure de la lecture : une réaction posée après ne sera pas effacée par cette photo un peu ancienne.
    const fetchedAt = Date.now();
    const [rRes, cRes] = await Promise.all([
      supabase.from('reactions').select('update_id, type, user_id, created_at').in('update_id', ids),
      supabase.from('comments').select('update_id').in('update_id', ids),
      attachDuoNames(visible),
    ]);
    const meta: Record<string, FeedMeta> = {};
    ids.forEach(id => { meta[id] = { ...emptyMeta(), fetchedAt }; });
    (rRes.data || []).forEach((r: any) => {
      const m = meta[r.update_id]; if (!m) return;
      m.reactions[r.type] = (m.reactions[r.type] || 0) + 1;
      if (r.user_id === uid) m.mine.push(r.type);
    });
    (cRes.data || []).forEach((c: any) => { const m = meta[c.update_id]; if (m) m.commentCount++; });
    await attachReactors(rRes.data || [], meta);
    const enriched = new Map(visible.map(u => [u.id, { ...u }]));
    setUpdates(cur => cur.map(u => enriched.get(u.id) ?? u));
    setFeedMeta(prev => ({ ...prev, ...meta }));
    if (offset === 0 && !unsigned) cacheSet(`feed.${uid}`, { updates: visible, meta });
  };

  const fetchMore = () => {
    if (!userId || !hasMore || loadingMore || loadingFeed) return;
    loadFeedPage(dbOffset.current, userId);
  };

  // Objectifs déjà affichés (mémoire locale) : pas de roue de chargement, juste une mise à jour discrète.
  const objectivesSig = useMemo(() => objectives.map(o => `${o.id}:${o.current_value}:${o.target_value}:${o.unit}:${o.visibility}:${o.is_completed ? 1 : 0}:${o.title}`).join('|'), [objectives]);
  const objectivesPainted = useRef(false);

  const fetchObjectives = async (silent = false) => {
    if (!silent && objectivesPainted.current === false) setLoadingObj(true);
    const user = await currentUser();
    if (!user) { setLoadingObj(false); return; }
    const { data, error } = await selectObjectives('id, emoji, title, current_value, target_value, unit, visibility, is_completed, completed_at', cols => supabase.from('objectives').select(cols).eq('user_id', user.id).order('created_at', { ascending: false }));
    if (!error && data) { setObjectives((data as Objective[]).map(inUnit)); mark('objectifs:reseau'); closeEndedRhythms(data as Objective[]); }
    setLoadingObj(false);
    objectivesPainted.current = true;
    // Jours postés par objectif (les pastilles de la semaine). Deux semaines de recul suffisent.
    const sinceWeek = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
    const { data: act } = await supabase.from('updates').select('objective_id, created_at').eq('user_id', user.id).gte('created_at', sinceWeek);
    const map: Record<string, Set<string>> = {};
    ((act || []) as { objective_id: string; created_at: string }[]).forEach(u => {
      if (u.objective_id) (map[u.objective_id] ||= new Set<string>()).add(new Date(u.created_at).toDateString());
    });
    setActivityByObj(map);
    if (!error && data) cacheSet(`objectives.${user.id}`, { objectives: data, activity: Object.fromEntries(Object.entries(map).map(([k, v]) => [k, [...v]])) });
  };

  // Rythme arrivé à échéance (phase 31) : clos en base, et le bilan s'ouvre une fois (« 41 séances sur 48, 85 % »).
  const [bilan, setBilan] = useState<(DoneObjective & { per_week: number; starts_at: string | null; deadline: string }) | null>(null);
  // À l'ouverture : rythme appris ou demande régulière (NotifNudge décide, 7 jours d'écart, jamais le jour de l'inscription).
  useEffect(() => {
    if (userId) askNotifs('launch', 3000);
  }, [userId, askNotifs]);
  // De retour dans le fil juste après un post : la demande arrive une fois le fil affiché.
  useEffect(() => {
    if (postedAt && Date.now() - postedAt < 15 * 1000) askNotifs('posted', 1500);
  }, [postedAt, askNotifs]);
  // Juste après un post, la flamme est relue sans attendre les 5 minutes de mémoire : c'est là que son chiffre monte.
  useEffect(() => {
    if (postedAt && Date.now() - postedAt < 15 * 1000) loadFlames(true).catch(() => {});
  }, [postedAt]);
  const [journeyId, setJourneyId] = useState<string | null>(null);
  const bilanShown = useRef(new Set<string>());
  const closeEndedRhythms = async (list: Objective[]) => {
    const ended = list.find(o => isRhythm(o) && !o.is_completed && deadlinePassed(o) && !bilanShown.current.has(o.id));
    if (!ended) return;
    bilanShown.current.add(ended.id);
    const { error } = await supabase.from('objectives').update({ is_completed: true, completed_at: new Date().toISOString() }).eq('id', ended.id);
    if (error) return;
    setObjectives(prev => prev.map(o => (o.id === ended.id ? { ...o, is_completed: true } : o)));
    setWinsKey(k => k + 1);
    setBilan({ id: ended.id, emoji: ended.emoji, title: ended.title, unit: ended.unit, target_value: ended.target_value, per_week: ended.per_week!, starts_at: ended.starts_at ?? null, deadline: ended.deadline!,
      summary: { done: ended.current_value || 0, total: ended.target_value } });
  };
  const extendBilan = async () => {
    if (!bilan) return;
    const deadline = addWeeks(localDay(), 4);
    const target = rhythmTarget(bilan.per_week, bilan.starts_at || localDay(), deadline);
    const { error } = await supabase.from('objectives').update({ deadline, target_value: target, is_completed: false, completed_at: null }).eq('id', bilan.id);
    if (error) { Alert.alert(t('common.error'), frError(error)); return; }
    setBilan(null);
    Alert.alert(bilan.title, t('goal.extended', { date: deadlineLabel(deadline) }));
    fetchObjectives(true);
  };

  // La suite d'un rythme fini (15/11/2026) : l'ancien reste dans « Atteints », un nouveau repart aujourd'hui sur la
  // même base (nom, durée, jours, visibilité), au même rythme ou une séance de plus par semaine.
  const nextBilan = async (step: 0 | 1) => {
    if (!bilan || !userId) return;
    const { data: old, error: readError } = await supabase.from('objectives').select('*').eq('id', bilan.id).single();
    if (readError || !old) { Alert.alert(t('common.error'), frError(readError)); return; }
    const today = localDay();
    const weeks = Math.min(16, weeksBetween(old.starts_at || bilan.starts_at || addWeeks(bilan.deadline, -4), bilan.deadline));
    const deadline = addWeeks(today, weeks);
    const perWeek = Math.max(1, Math.min(7, bilan.per_week + step));
    const row: Record<string, unknown> = {
      user_id: userId, title: old.title, emoji: old.emoji, unit: old.unit, visibility: old.visibility, duration_days: null,
      current_value: 0, target_value: rhythmTarget(perWeek, today, deadline), per_week: perWeek, starts_at: today, deadline,
    };
    if (old.training_days) row.training_days = old.training_days;
    if (old.category) row.category = old.category;
    const { error } = await supabase.from('objectives').insert(row);
    if (error) { Alert.alert(t('common.error'), frError(error)); return; }
    track('objective_next', { mode: step ? 'step_up' : 'restart', per_week: perWeek, weeks }, 'bilan');
    setBilan(null);
    Alert.alert(old.title, t('done.restarted', { date: deadlineLabel(deadline) }));
    fetchObjectives(true);
  };

  // Ma série de semaines. Lecture ratée (sous-sol de salle, réseau coupé) : `lastPostAt` n'est pas renseigné, et on ne
  // touche à rien. Avant le 30/11/2026, la série s'affichait à 0, la flamme s'éteignait, et ce zéro était gardé 24 h
  // dans la mémoire du téléphone.
  const applyWeek = (uid: string, w: WeekState) => {
    if (w.lastPostAt === undefined) return;
    setWeek(w); setLastPostAt(w.lastPostAt); cacheSet(`week.${uid}`, w); setFlame(uid, w.weeks >= 1);
  };

  const onRefresh = async () => {
    if (!userId) return;
    setRefreshing(true);
    setWinsKey(k => k + 1);
    loadWeekState(userId).then(w => applyWeek(userId, w), () => {});
    loadFlames(true).catch(() => {});
    loadAmbassadors(true).catch(() => {});
    fetchPendingCount();
    fetchFriendCount();
    fetchUnread();
    await Promise.all([loadFeedPage(0, userId, true), fetchObjectives(true)]);
    setRefreshing(false);
  };

  // Suppression d'objectif — supprime aussi les updates liées (au cas où la BDD n'a pas ON DELETE CASCADE)
  const handleDeleteObjective = (id: string, title: string) => {
    Alert.alert(
      t('main.deleteObjTitle'),
      t('main.deleteObjText', { title }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            // Une seule suppression : la base efface les publications en cascade, puis leurs fichiers partent du stockage.
            const error = await deleteObjective(id);
            if (error) { Alert.alert(t('common.error'), frError(error)); return; }
            fetchObjectives(true);
            if (userId) loadFeedPage(0, userId, true);
          }
        }
      ]
    );
  };

  // === Animations des 2 pilules de la nav ===
  const leftPillAnim = useRef(new Animated.Value(0)).current;   // 0=feed, 1=objectives
  const rightPillAnim = useRef(new Animated.Value(0)).current;  // 0=friends, 1=profile
  const [leftPillWidth, setLeftPillWidth] = useState(0);
  const [rightPillWidth, setRightPillWidth] = useState(0);
  const isLeftActive = tab === 'feed' || tab === 'objectives' || tab === 'circle';
  const isRightActive = tab === 'friends' || tab === 'profile';

  // Fondu-montée du contenu à chaque changement d'onglet : sans ça, l'écran
  // change d'un coup et la navigation paraît saccadée.
  const tabFade = useRef(new Animated.Value(1)).current;
  const lastCounts = useRef(0);
  const firstRender = useRef(true);

  useEffect(() => {
    const target = tab === 'feed' || tab === 'friends' ? 0 : 1;
    const anim = isLeftActive ? leftPillAnim : isRightActive ? rightPillAnim : null;
    if (anim) {
      Animated.spring(anim, { toValue: target, useNativeDriver: true, friction: 7, tension: 70 }).start();
    }
    // Pas de vibration ni d'animation au tout premier rendu : l'utilisateur
    // n'a rien touché, il vient juste d'ouvrir l'app.
    if (firstRender.current) {
      firstRender.current = false;
    } else {
      Haptics.selectionAsync().catch(() => {});
      // L'onglet quitté reste monté : un champ en cours de saisie (recherche, bio) garderait le clavier ouvert.
      if (layered) Keyboard.dismiss();
      tabFade.setValue(0);
      Animated.timing(tabFade, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }
    // Les trois compteurs (demandes, amis, non lus) ne sont relus que s'ils ont plus de 15 s :
    // changer d'onglet plusieurs fois de suite ne relance plus trois requêtes à chaque fois.
    if (Date.now() - lastCounts.current > 15000) {
      lastCounts.current = Date.now();
      fetchPendingCount();
      fetchFriendCount();
      fetchUnread();
    }
  }, [tab]);

  // Retour dans l'app (après une notif, par exemple) : on remet la pastille à jour.
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => { if (st === 'active') fetchUnread(); });
    return () => sub.remove();
  }, [userId]);

  useEffect(() => {
    (async () => {
      // Compte enregistré sur le téléphone : lu sans réseau, même si le jeton a expiré. La mémoire locale de ce
      // compte s'affiche tout de suite ; les requêtes au serveur attendent d'elles-mêmes le jeton renouvelé.
      const uid = (await storedUserId()) ?? (await currentUser())?.id;
      if (!uid) { setLoadingFeed(false); setLoadingObj(false); return; }
      setUserId(uid);
      const [cached, cachedObj, cachedStreak, cachedCounts, cachedToday, cachedSetup] = await Promise.all([
        cacheGet<{ updates: Update[]; meta: Record<string, FeedMeta> }>(`feed.${uid}`, 12 * 3600 * 1000),
        cacheGet<{ objectives: Objective[]; activity: Record<string, string[]> }>(`objectives.${uid}`, 7 * 24 * 3600 * 1000),
        cacheGet<WeekState>(`week.${uid}`, 24 * 3600 * 1000),
        cacheGet<{ pending?: number; unread?: number; friends?: number }>(`counts.${uid}`, 7 * 24 * 3600 * 1000),
        // Les cartes du haut du fil, telles qu'elles étaient la dernière fois (30/11/2026) : lues ICI, avec le fil,
        // pour arriver dans le même affichage que les posts. Avant, elles arrivaient une seconde après et poussaient
        // tout le fil vers le bas. Liens de photos valables 7 jours : on ne garde pas plus de 5 jours.
        layered ? cacheGet<CircleTodaySnap>(circleTodayKey(uid), 5 * 24 * 3600 * 1000) : null,
        layered ? cacheGet<SetupSnap>(setupKey(uid), 5 * 24 * 3600 * 1000) : null,
      ]);
      if (cachedToday || cachedSetup) setHeadSnap({ today: circleTodayFromCache(cachedToday), setup: cachedSetup });
      // Dernier fil connu : affiché tout de suite, avant même la réponse du serveur.
      if (cached && cached.updates.length > 0) {
        mark('fil:memoire');
        setUpdates(cached.updates);
        setFeedMeta(cached.meta || {});
        painted.current = true;
        setLoadingFeed(false);
      }
      if (cachedObj && !objectivesPainted.current) {
        setObjectives(cachedObj.objectives.map(inUnit));
        setActivityByObj(Object.fromEntries(Object.entries(cachedObj.activity || {}).map(([k, v]) => [k, new Set(v)])));
        objectivesPainted.current = true;
        setLoadingObj(false);
      }
      if (cachedStreak != null) { setWeek(cachedStreak); setFlame(uid, cachedStreak.weeks >= 1); }
      if (cachedCounts) {
        countsRef.current = cachedCounts;
        if (cachedCounts.pending != null) setPendingCount(cachedCounts.pending);
        if (cachedCounts.unread != null) setUnreadCount(cachedCounts.unread);
        if (cachedCounts.friends != null) setFriendCount(cachedCounts.friends);
      }
      lastCounts.current = Date.now();
      // Ta photo : celle d'origine (déjà allégée à l'envoi), sans attendre une version réduite par le serveur.
      supabase.from('users').select('avatar_url, full_name, username, created_at').eq('id', uid).single().then(async ({ data: me }) => {
        setMe({ name: me?.full_name ?? null });
        setMyName(me?.full_name ?? null); setMyUsername(me?.username ?? null);
        setAccountSince(me?.created_at ?? null);
        if (me?.avatar_url) { const url = await signOne(me.avatar_url); setMyAvatar(url); setMe({ avatar: url }); }
      });
      loadFeedPage(0, uid); // remplit aussi le nombre d'amis (liste du cercle)
      myInviteLink(uid).catch(() => {}); // lien d'invitation prêt avant le premier partage
      // Empreinte floue de mes dernières séances (fil de découverte), sans gêner l'ouverture.
      if (FEATURES.discoverFeed) setTimeout(() => { healMyBlurhashes(uid).catch(() => {}); }, 5000);
      // Les amis de « Avec qui ? », prêts avant le premier appui sur « + ».
      setTimeout(() => { loadPostFriends(uid).catch(() => {}); }, 2500);
      loadWeekState(uid).then(w => applyWeek(uid, w), () => {});
      // Les flammes de tout le cercle, à côté des photos de profil (elle remplace la série du haut du fil).
      loadFlames().catch(() => {});
      // Les ambassadeurs de Reiz (sceau à côté du nom, suggestions de l'onglet Amis, posts publics dans le fil).
      // Liste changée depuis la dernière ouverture (ou toute première lecture) : le fil se relit une fois avec eux.
      loadAmbassadors().then(changed => { if (changed) loadFeedPage(0, uid, true); }, () => {});
      fetchPendingCount(uid);
      fetchUnread(uid);
      fetchObjectives();
    })();
  }, []);

  // Un ami mis en sourdine ou réactivé (profil, Réglages) : le fil se recharge sans lui, ou avec lui.
  useEffect(() => onMutedChange(() => { if (userId) loadFeedPage(0, userId, true); }), [userId]);

  // Deep link des notifications : taper une notif ouvre le bon onglet
  useEffect(() => {
    // Écran Publier par-dessus : la destination attend le retour dans le fil (ou le fil neuf après publication).
    if (!navIntent || covered) return;
    // Lien de profil ouvert (partage d'un profil) : le fil, puis ce profil par-dessus.
    if (navIntent.startsWith('profile:')) {
      setShowActivity(false); setShowWeekBoard(false); setShowChallenge(false);
      setTab('feed');
      clearProfiles();
      const id = navIntent.slice('profile:'.length);
      if (id) openProfile(id);
      onNavIntentHandled?.();
      return;
    }
    clearProfiles();
    // Les nouveaux push envoient « activity » : on ouvre directement le fil d'activité.
    const activityIntent = navIntent === 'activity' || navIntent.startsWith('activity:');
    setShowActivity(activityIntent);
    setOpenNotification(navIntent.startsWith('activity:') ? navIntent.slice('activity:'.length) : null);
    // Bilan du cercle : le fil, puis le tableau de la semaine (voir weekAsk). Toute autre notification le referme,
    // sinon l'Activité s'ouvrait cachée dessous.
    if (navIntent === 'circle_week') setWeekAsk(Date.now());
    else { setWeekAsk(0); setShowWeekBoard(false); }
    // Défi des promos : pareil, le fil puis le classement.
    if (navIntent === 'promo_challenge') setChallengeAsk(Date.now());
    else { setChallengeAsk(0); setShowChallenge(false); }
    // Objectif atteint puis « Nouvel objectif » : l'onglet des objectifs, création ouverte.
    // Notification « fixe ton premier objectif » : sans objectif, c'est le parcours de l'accueil qui s'ouvre.
    if (navIntent === 'new_objective') { setTab('objectives'); openCreate(); onNavIntentHandled?.(); return; }
    // Widgets de l'écran d'accueil (1.9.0) : la flamme ouvre son profil, la semaine ses objectifs.
    if (navIntent === 'my_profile') { setTab('profile'); onNavIntentHandled?.(); return; }
    if (navIntent === 'my_objectives') { setTab('objectives'); onNavIntentHandled?.(); return; }
    // Le widget « Ton cercle » ouvre l'onglet Cercle là où il existe, le fil sinon.
    // Appli fermée, le pseudo n'est pas encore lu : on montre le fil et on bascule dès qu'on sait.
    if (navIntent === 'circle_tab') {
      if (circleTab) setTab('circle'); else { setTab('feed'); wantCircle.current = myUsername === null; }
      onNavIntentHandled?.(); return;
    }
    setTab(navIntent === 'friend_request' ? 'friends' : 'feed');
    onNavIntentHandled?.();
  }, [navIntent, covered]);

  const progressPct = (obj: Objective) => obj.target_value > 0 ? Math.min(Math.round((obj.current_value / obj.target_value) * 100), 100) : 0;

  // L'objectif montré à quelqu'un qui n'a pas encore d'ami : son premier rythme en cours, sinon son premier objectif.
  const soloObjective = useMemo(() => {
    const open = objectives.filter(o => !o.is_completed);
    return open.find(o => isRhythm(o)) ?? open[0] ?? null;
  }, [objectives]);

  // L'en-tête du fil (demandes, cercle du jour, défis, mise en route) ne se redessine que si ce qu'il montre change :
  // chaque arrêt du défilement redessine Main (carte active), il ne faut pas que ces quatre cartes suivent.
  const feedHeader = useMemo(() => (
              <>
              {/* 1.2 : les demandes d'ami reçues passent avant le reste, une réponse suffit à avoir un cercle. */}
              {/* Navigation fluide : la carte reste montée, elle se relit dès que le nombre de demandes change ailleurs
                  (acceptée dans l'onglet Amis, par exemple). */}
              <PendingRequestsCard userId={userId} from="feed" reloadKey={layered ? pendingCount : undefined} onChanged={() => { fetchPendingCount(); fetchFriendCount(); setRelationTick(k => k + 1); }} onSeeAll={() => setTab('friends')} />
              {/* Le défi des promos : le rendez-vous de la semaine, pour les seuls membres d'un groupe inscrit. */}
              {!!challenge && <ChallengeCard data={challenge} onOpen={() => setShowChallenge(true)} />}
              {/* Le rendez-vous (phase 55) : « Tu es à ta salle là ? » juste après un post (iPhone), et une fois
                  « Tu t'entraînes plutôt… » pour ceux dont les heures bougent trop. Rien tant que la base n'est pas prête. */}
              {FEATURES.rendezVous && !FEATURES.gymAskPopup && !!userId && <GymAskCard userId={userId} reloadKey={winsKey + feedFocusKey} />}
              {FEATURES.rendezVous && <RdvSlotCard reloadKey={feedFocusKey} />}
              {/* 1.3 : moins de 3 amis, l'invitation passe devant (elle disparaît à 3). */}
              {/* 1.4 : aucun ami, le fil n'est jamais vide : ta semaine et l'invitation en un geste. */}
              {friendCount === 0 && (
                <SoloCard
                  userId={userId}
                  week={week}
                  objective={soloObjective}
                  hasObjective={loadingObj ? null : objectives.length > 0}
                  onPost={() => onPost({ from: 'feed_empty' })}
                  onCreate={openCreate}
                />
              )}
              <InviteCircleCard userId={userId} friendCount={friendCount} />
              {/* Moment Reiz (phase 29) : qui de ton cercle a posté aujourd'hui. */}
              {/* 02/12/2026 : retirée du fil (FEATURES.feedCircleToday), le haut devenait trop chargé avec les suggestions. */}
              {FEATURES.feedCircleToday && <CircleTodayCard reloadKey={winsKey} onOpenProfile={openProfile} initial={headSnap?.today} softKey={feedFocusKey} />}
              {/* Un rythme fini dans le cercle (15/11/2026) : la carte et le parcours en images. */}
              {FEATURES.circleWins && !!userId && <CircleWinsCard userId={userId} reloadKey={winsKey} onOpenProfile={openProfile} />}
              {/* 02/12/2026 : les amis de tes amis, à ajouter d'un geste (ils n'étaient proposés que dans l'onglet Amis). */}
              {FEATURES.feedSuggestions && !!userId && <KnowThemCarousel userId={userId} reloadKey={winsKey} onOpenProfile={openProfile} />}
              {/* Défis en cours et invitations reçues : de retour dans le fil (ils restent aussi dans l'Activité). */}
              {FEATURES.duels && <DuelBanner onOpenProfile={openProfile} reloadKey={duelKey} />}
              <SetupCard
                userId={userId}
                hasObjective={loadingObj ? null : objectives.length > 0}
                friendCount={friendCount}
                onPost={() => onPost({ from: 'setup_card' })}
                onAddPhoto={() => setTab('profile')}
                onAddObjective={openCreate}
                onFindFriends={() => setTab('friends')}
                initial={headSnap?.setup}
                reloadKey={feedFocusKey}
              />
              </>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [userId, duelKey, winsKey, loadingObj, objectives.length, friendCount, onPost, week, soloObjective, headSnap, feedFocusKey, layered ? pendingCount : 0, challenge]);

  // Le bas du fil (fin de liste et fil de découverte) : même règle que l'en-tête. Avant le 30/11/2026, ses cartes
  // (jusqu'à 20 séances floutées) se redessinaient à chaque carte qui entrait ou sortait de l'écran.
  const feedFooter = useMemo(() => (
              <View style={{ minHeight: bottomPad, paddingTop: 10 }}>
                <View style={{ alignItems: 'center' }}>
                  {loadingMore ? <ActivityIndicator color="#fff" /> : null}
                  {!loadingMore && !hasMore && updates.length > 0 ? (
                    <Text style={{ color: '#8a8a8a', fontSize: 12, textAlign: 'center', paddingHorizontal: 24 }}>
                      {t(weekFeed ? 'main.feedEndWeek' : 'main.feedEnd')}
                    </Text>
                  ) : null}
                </View>
                {/* Fil de découverte (26/11/2026) : sous le fil du cercle, une fois arrivé au bout, tant qu'on a peu
                    d'amis. Rechargé avec le geste « tirer pour actualiser » (winsKey). Hors du bloc centré au-dessus :
                    centré, son texte ne revenait pas à la ligne. */}
                {FEATURES.discoverFeed && !!userId && !loadingFeed && !hasMore && friendCount !== null && (
                  // Peu d'amis : tout le monde (amis d'amis en tête). Au-delà : seulement quatre amis d'amis.
                  <DiscoverFeed userId={userId} reloadKey={winsKey} onOpenProfile={openProfile} bottomPad={bottomPad}
                    onlyMutual={friendCount >= DISCOVER_MAX_FRIENDS} />
                )}
              </View>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [bottomPad, loadingMore, hasMore, updates.length > 0, weekFeed, userId, loadingFeed, friendCount, winsKey]);

  // Ancienne navigation (interrupteur éteint) : le profil remplace toute la page, qui est démontée.
  // Android : le geste retour revient en arrière au lieu de fermer l'app (audit du 16/12). Dans l'ordre : le profil
  // ouvert, l'Activité, puis l'onglet en cours vers le fil. Le tableau de la semaine et le défi gèrent le leur ; les
  // fenêtres (Modal) aussi, par onRequestClose. Sur le fil, rien d'ouvert : l'app se ferme comme avant.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (covered) return false; // l'écran Publier par-dessus gère son retour
      if (showWeekBoard || showChallenge) return false;
      if (layered ? layersRef.current?.pop() : profileStack.length > 0 && (setProfileStack(st => st.slice(0, -1)), true)) return true;
      if (showActivity) { setShowActivity(false); setUnreadCount(0); setAppBadge(0); return true; }
      if (tab !== 'feed') { setTab('feed'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [profileStack.length, profileDepth, showActivity, tab, showWeekBoard, showChallenge, covered]);

  // Onglet Cercle : l'onglet Objectifs n'existe plus, ce qui y menait (widget, notification « Nouvel objectif »)
  // arrive sur le profil, où sont maintenant les objectifs.
  useEffect(() => { if (circleTab && tab === 'objectives') setTab('profile'); }, [circleTab, tab]);
  useEffect(() => { if (circleTab && wantCircle.current) { wantCircle.current = false; setTab('circle'); } }, [circleTab]);
  useEffect(() => { if (myUsername !== null && !circleTab) wantCircle.current = false; }, [myUsername, circleTab]);
  // Chaque onglet ouvert est compté (17/12/2026) : avant, rien ne disait combien de gens allaient dans chacun.
  useEffect(() => { track('tab_open', { tab }, tab); }, [tab]);
  latestTabs.current = {
    circleChallenge: () => { track('promo_challenge_open', { from: 'circle_tab', state: challenge?.state ?? null, week: challenge?.week ?? null }, 'circle'); setShowChallenge(true); },
    circlePost: () => onPost({ from: 'circle_tab' }),
    refresh: onRefresh,
    profileClose: () => setTab('feed'),
    profileCreate: () => (circleTab ? openCreate() : setTab('objectives')),
    profileObjChanged: () => { fetchObjectives(true); if (userId) loadFeedPage(0, userId, true); },
  };
  if (!layered && viewingFriendId) return <FriendProfileScreen key={viewingFriendId} userId={viewingFriendId} onClose={() => setProfileStack(st => st.slice(0, -1))} onOpenProfile={openProfile} onDuo={(id) => onPost({ duoWith: id })} />;
  // Onglets gardés montés : celui qu'on ouvre est noté ici, il ne sera plus démonté.
  seenTabs.add(tab);
  const tabMounted = (name: string) => (layered ? seenTabs.has(name) : tab === name);
  // Un onglet est « actif » s'il est à l'écran et que rien ne le recouvre (ni profil, ni Activité).
  const tabActive = (name: string) => tab === name && !profileOpen && !showActivity && !showWeekBoard && !showChallenge;
  // L'activité s'ouvre PAR-DESSUS la page où tu es (le fil, les objectifs, les amis...) : le verre floute cette
  // page au lieu de la remplacer par un fond à part. Elle reste montée dessous, tu la retrouves intacte en fermant.
  const activityLayer = showActivity ? (
    <ActivityScreen
      overlay
      // Un profil ouvert par-dessus : la vidéo du post ouvert s'arrête.
      covered={profileOpen}
      currentUserId={userId}
      backdropUrl={myAvatar}
      weekBoard={weekPill}
      openNotification={openNotification}
      onClose={() => { setOpenNotification(null); setShowActivity(false); setUnreadCount(0); setAppBadge(0); askNotifs('reaction', 450); }}
      onViewProfile={openProfile}
      onOpenFriends={() => { setShowActivity(false); setUnreadCount(0); setTab('friends'); }}
      onDuoReply={(authorId) => onPost({ duoWith: authorId })}
      onPost={() => { setShowActivity(false); setUnreadCount(0); onPost({ from: 'activity_tip' }); }}
    />
  ) : null;

  return (
    <View style={s.container}>
      {/* Fond noir uni sur tous les onglets (demande de Yllan, 22/10/2026) : plus de photo floutée derrière, le verre
          reste sur les cartes. Seule l'Activité garde le flou, celui de la page en dessous. */}
      <ObjectiveEditSheet
        objective={editing}
        onClose={() => setEditing(null)}
        onChanged={patch => editing && setObjectives(prev => prev.map(x => (x.id === editing.id ? { ...x, ...patch } : x)))}
        onDelete={o => handleDeleteObjective(o.id, o.title)}
      />
      {/* Objectif course (12/12/2026) : une seule fois, pour ceux qui courent déjà ; jamais par-dessus une autre fenêtre. */}
      <RaceIntroModal
        userId={userId}
        goals={objectives}
        ready={!loadingObj}
        blocked={!!(bilan || showCreateModal || firstObj || journeyId || profileOpen || notifReason || editing || gymAskOpen)}
        onCreate={() => setShowCreateModal(true)}
        onOpenChange={setRaceOpen}
      />
      <CreateObjectiveModal visible={showCreateModal} onClose={() => setShowCreateModal(false)} onCreated={() => { setShowCreateModal(false); fetchObjectives(true); }} />
      {/* `profileOpen` : ces trois fenêtres s'ouvrent toutes seules (premier objectif, bilan, notifications). Avec un
          profil en calque par-dessus, elles attendent sa fermeture, comme quand la page était démontée. */}
      <WelcomeModal visible={firstObj && !profileOpen} only="objective" onClose={changed => { setFirstObj(false); if (changed) onRefresh(); }} />
      <ObjectiveDoneModal
        objective={profileOpen ? null : bilan}
        onExtend={extendBilan}
        onNext={nextBilan}
        onJourney={() => { const id = bilan?.id ?? null; setBilan(null); setJourneyId(id); }}
        onNewObjective={() => { setBilan(null); setShowCreateModal(true); }}
        onClose={() => setBilan(null)}
      />
      <JourneyModal objectiveId={journeyId} own from="bilan" onClose={() => setJourneyId(null)} />
      {/* Jamais par-dessus le bilan d'un objectif fini ou la création d'objectif : la demande attend son tour. */}
      <NotifNudge userId={userId} reason={bilan || showCreateModal || firstObj || journeyId || profileOpen || gymAskOpen || raceOpen ? null : notifReason} onDone={() => setNotifReason(null)} />
      {/* « Tu es à ta salle là ? » au milieu de l'écran, sur le fil seulement, quand aucune autre fenêtre n'est ouverte. */}
      {FEATURES.rendezVous && FEATURES.gymAskPopup && !!userId && (
        <GymAskModal
          userId={userId}
          reloadKey={winsKey + feedFocusKey}
          blocked={!!(tab !== 'feed' || !feedFocused || bilan || showCreateModal || firstObj || journeyId || profileOpen || notifReason || editing || raceOpen)}
          onOpenChange={setGymAskOpen}
        />
      )}

      <View {...underLayer(profileOpen)} style={[s.header, { paddingTop: insets.top + 6 }, tab === 'profile' && { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 }]}>
        {/* Sur le profil, l'en-tête flotte par-dessus la photo : un fondu noir derrière
            évite que le logo se superpose au contenu quand on fait défiler. */}
        {tab === 'profile' && (
          <LinearGradient pointerEvents="none" colors={['#0a0a0a', '#0a0a0a', 'rgba(10,10,10,0)']} locations={[0, 0.62, 1]} style={[StyleSheet.absoluteFill, { bottom: -14 }]} />
        )}
        <Image source={require('../../assets/ecriture-reiz-blanc.png')} style={s.headerLogo} resizeMode="contain" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {/* La semaine du cercle : sur le fil seulement, et seulement s'il y a au moins un ami dans la semaine. */}
          {weekPill && tab === 'feed' && !!circleWeek && (
            <CircleWeekPill
              data={circleWeek}
              me={{ name: myName, avatar: myAvatar }}
              onPress={() => { track('circle_week_open', { validated: circleWeek.validated, total: circleWeek.total, days_left: circleWeek.daysLeft, from: 'pill' }, 'feed'); if (circleTab) setTab('circle'); else setShowWeekBoard(true); }}
            />
          )}
          <TouchableOpacity
            onPress={() => setShowActivity(true)}
            style={s.headerIconBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={unreadCount > 0 ? t('main.activityUnread', { n: unreadCount }) : t('main.activity')}
          >
            {/* Une cloche, plus un cœur (17/11/2026) : c'est l'endroit des notifications, pas des « j'aime ».
                En contour quand il n'y a rien ; pleine, animée et avec la pastille du nombre quand il y a du non lu. */}
            <HeaderBell count={unreadCount} paused={profileOpen} />
            {unreadCount > 0 && (
              <View style={s.headerBadge}><Text style={[s.navBadgeText, { fontSize: 11 }]} maxFontSizeMultiplier={1}>{unreadCount > 99 ? '99+' : unreadCount}</Text></View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <Animated.View
        {...underLayer(profileOpen)}
        style={{
          flex: 1,
          opacity: tabFade,
          transform: [{ translateY: tabFade.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        }}
      >
      {/* Navigation fluide : chaque onglet est dans un Pane. Monté à sa première visite, il est seulement caché
          quand on en change. Interrupteur éteint, Pane n'ajoute rien et l'onglet est démonté comme avant. */}
      {tabMounted('feed') && (
        <Pane shown={tab === 'feed'} active={tabActive('feed')}>
        <View style={{ flex: 1 }}>
          <FlatList
            ref={feedRef}
            style={s.feed}
            contentContainerStyle={s.feedContent}
            data={updates}
            extraData={closeIds}
            keyExtractor={(u) => u.id}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" colors={['#fff']} progressBackgroundColor="#1a1a1a" />}
            onEndReached={fetchMore}
            viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs}
            onEndReachedThreshold={0.6}
            // Cartes photo lourdes : on limite ce qui est monté et gardé vivant,
            // sinon le scroll accroche au bout de quelques dizaines de posts.
            initialNumToRender={4}
            maxToRenderPerBatch={5}
            windowSize={7}
            // Android seulement : sur iOS, le détachement des vues hors écran fait
            // parfois apparaître des cartes vides quand elles ont des calques absolus.
            removeClippedSubviews={Platform.OS === 'android'}
            // Le fil commence par les posts, avec au-dessus ce qui manque à ton profil (SetupCard, pour toi seul).
            // La salle, les duels et le cercle proche sont dans l'Activité (le cœur).
            ListHeaderComponent={feedHeader}
            ListEmptyComponent={
              loadingFeed ? (
                <FeedSkeleton />
              ) : (
                friendCount === 0 ? (
                  <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 13, lineHeight: 18, fontFamily: F.regular, textAlign: 'center', paddingTop: 8, paddingHorizontal: 24 }}>{t('soloCard.feedHint')}</Text>
                ) : (
                <View style={{ paddingTop: 40, alignItems: 'center' }}>
                  <Text style={{ color: '#888', fontSize: 14, fontFamily: F.bold }}>{t(weekFeed ? 'main.feedEmptyWeek' : 'main.feedEmpty')}</Text>
                  <Text style={{ color: '#8a8a8a', marginTop: 4, fontSize: 12 }}>{t('main.feedEmptySub')}</Text>
                  {/* Le texte invite à publier : le bouton le permet tout de suite (1.2). */}
                  <TouchableOpacity style={[s.emptyStateBtn, { marginTop: 16 }]} onPress={() => onPost({ from: 'feed_empty' })} accessibilityRole="button" accessibilityLabel={t('main.feedEmptyCta')}>
                    <Text style={s.emptyStateBtnText}>{t('main.feedEmptyCta')}</Text>
                  </TouchableOpacity>
                </View>
                )
              )
            }
            ListFooterComponent={feedFooter}
            renderItem={({ item, index }) => (
              <FeedCardInFeed
                u={item}
                meta={feedMeta[item.id]}
                currentUserId={userId}
                // Fil caché (autre onglet, profil ou Activité par-dessus) : plus aucune vidéo ne joue, plus aucun
                // visage ne flotte.
                isActive={feedFocused && visibleIds.has(item.id)}
                // La vidéo d'à côté reste prête dans les deux sens : ni écran noir, ni nouveau téléchargement en remontant.
                // Fil caché : seules les vidéos qui étaient à l'écran gardent leur lecteur, en pause, pour reprendre
                // là où elles en étaient au retour. Celles d'à côté sont relâchées.
                preloadVideo={feedFocused
                  ? (index > 0 && visibleIds.has(updates[index - 1].id)) || (!!updates[index + 1] && visibleIds.has(updates[index + 1].id))
                  : visibleIds.has(item.id)}
                onDuoReply={(authorId) => onPost({ duoWith: authorId })}
                onOpenProfile={openProfile}
                duelBusyIds={duelBusyIds}
                onChallenge={FEATURES.duels ? challengeFromFeed : undefined}
                duoDone={duoDone.has(item.id)}
                duoValidated={duoPairs.has(item.id)}
                closeAuthor={!!item.user_id && closeIds.has(item.user_id)}
                // Le flou « rien posté depuis 7 jours » ne touche jamais un ambassadeur : ses posts restent nets.
                locked={feedLocked && item.user_id !== userId && !isAmbassador(item.user_id)}
                onUnlock={() => onPost({ from: 'feed_blur' })}
                onDeleted={() => { setUpdates(prev => prev.filter(x => x.id !== item.id)); fetchObjectives(true); }}
                onBlocked={() => userId && loadFeedPage(0, userId, true)}
              />
            )}
          />
          <LinearGradient
            colors={['#0a0a0a', 'transparent']}
            style={s.feedTopFade}
            pointerEvents="none"
          />
        </View>
        </Pane>
      )}

      {circleTab && tabMounted('circle') && (
        <Pane shown={tab === 'circle'} active={tabActive('circle')}>
          <CircleTab
            data={circleWeek}
            loading={!weekTried}
            me={meCard}
            userId={userId}
            friendCount={friendCount}
            challenge={challenge}
            onOpenChallenge={stableTab('circleChallenge')}
            onOpenProfile={stableOpenProfile}
            onPost={stableTab('circlePost')}
            refreshing={refreshing}
            onRefresh={stableTab('refresh')}
            bottomPad={bottomPad}
          />
        </Pane>
      )}

      {tabMounted('objectives') && (
        <Pane shown={tab === 'objectives'} active={tabActive('objectives')}>
        {loadingObj ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : objectives.length === 0 ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: bottomPad }}>
            <Text style={{ color: '#888', fontSize: 14, fontFamily: F.bold, marginBottom: 20 }}>{t('main.noObjective')}</Text>
            <TouchableOpacity style={s.emptyStateBtn} onPress={openCreate}>
              <Text style={s.emptyStateBtnText}>{t('main.addObjective')}</Text>
            </TouchableOpacity>
          </View>
        ) : GLASS_OBJECTIVES ? (
          <ObjectivesTab
            objectives={objectives}
            activity={activityByObj}
            streak={streak}
            refreshing={refreshing}
            onRefresh={onRefresh}
            onAdd={openCreate}
            onUpdate={() => onPost()}
            onEdit={o => setEditing(o)}
            onDelete={o => handleDeleteObjective(o.id, o.title)}
            bottomPad={bottomPad}
          />
        ) : (
        <ScrollView
          style={s.feed}
          contentContainerStyle={s.feedPad}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" colors={['#fff']} progressBackgroundColor="#1a1a1a" />}
        >
          <View style={s.statsRow}>
            <View style={s.statPill}><Text style={s.statVal}>{objectives.length}</Text><Text style={s.statLbl}>{t('main.statActive')}</Text></View>
            <View style={s.statPill}><Text style={s.statVal}>{t('days.streakWeeks', { n: streak })}</Text><Text style={s.statLbl}>{t('main.statStreak')}</Text></View>
            <View style={s.statPill}>
              <Text style={s.statVal}>{Math.round(objectives.reduce((acc, o) => acc + progressPct(o), 0) / objectives.length)}%</Text>
              <Text style={s.statLbl}>{t('main.statAvg')}</Text>
            </View>
          </View>
          <TouchableOpacity style={s.addObjBtn} onPress={openCreate}>
            <Text style={s.addObjBtnText}>{t('main.addObjective')}</Text>
          </TouchableOpacity>
          {objectives.map((o) => {
              const pct = progressPct(o);
              return (
                // Long press pour supprimer — Pressable évite les conflits de tap avec le bouton enfant
                <Pressable
                  key={o.id}
                  style={s.objCard}
                  onLongPress={() => handleDeleteObjective(o.id, o.title)}
                >
                  <View style={s.objCardTop}>
                    <Text style={s.objCardName} numberOfLines={1}>{o.title}</Text>
                    <TouchableOpacity onPress={() => setEditing(o)} activeOpacity={0.7} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('main.editObj', { title: o.title })} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={[s.visBadge, o.visibility === 'public' && s.visBadgePublic]}>
                        <Text style={[s.visText, o.visibility === 'public' && s.visTextPublic]}>
                          {o.visibility === 'public' ? t('vis.public') : o.visibility === 'friends' ? t('vis.friends') : o.visibility === 'close' ? t('vis.close') : t('vis.private')}
                        </Text>
                      </View>
                      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: '#1e1e1e', alignItems: 'center', justifyContent: 'center' }}>
                        <Ionicons name="ellipsis-horizontal" size={16} color="#ddd" />
                      </View>
                    </TouchableOpacity>
                  </View>
                  <Text style={s.objCardSub}>{o.unit === '%' ? `${pct} %` : t('main.valueOf', { cur: o.current_value, target: o.target_value, unit: unitLabel(o.unit) })}</Text>
                  {hasSchedule(o.training_days) && <Text style={[s.objCardSub, { marginTop: 2 }]}>{o.per_week ? '🔔' : '📅'} {daysLabel(o.training_days, true)}</Text>}
                  <View style={s.objProgressRow}>
                    <View style={s.objProgressBg}>
                      <View style={[s.objProgressFill, { width: `${pct}%` as any }]} />
                    </View>
                    <Text style={s.objPct}>{o.unit === '%' ? `${pct}%` : `${o.current_value}/${o.target_value}`}</Text>
                  </View>
                  <TouchableOpacity style={s.updateBtn} onPress={() => onPost()}>
                    <Text style={s.updateBtnText}>{t('main.addUpdate')}</Text>
                  </TouchableOpacity>
                </Pressable>
              );
            })
          }
          {/* Hint suppression */}
          <Text style={{ color: '#8a8a8a', fontSize: 11, textAlign: 'center', marginBottom: 8 }}>
            {t('main.objHint')}
          </Text>
          <View style={{ height: bottomPad }} />
        </ScrollView>
        )}
        </Pane>
      )}

      {tabMounted('friends') && (
        <Pane shown={tab === 'friends'} active={tabActive('friends')}>
          {/* `syncKey` : le nombre d'amis ou une amitié a bougé ailleurs, l'onglet se relit à son retour à l'écran. */}
          <FriendsTab onViewProfile={stableOpenProfile} onPendingCount={setPendingCount} syncKey={layered ? `${friendCount}:${relationTick}` : undefined} />
        </Pane>
      )}

      {tabMounted('profile') && (
        <Pane shown={tab === 'profile'} active={tabActive('profile')}>
        <ProfileScreen
          circleTab={circleTab}
          onViewProfile={stableOpenProfile}
          onClose={stableTab('profileClose')}
          streak={streak}
          onCreateObjective={stableTab('profileCreate')}
          // Mes objectifs ont changé dans l'onglet Objectifs : le profil, resté monté, se relit à son retour.
          // Une empreinte (pas le tableau lui-même) : relire les mêmes objectifs ne recharge plus tout le profil.
          syncKey={layered ? objectivesSig : undefined}
          onObjectivesChanged={stableTab('profileObjChanged')}
        />
        </Pane>
      )}
      </Animated.View>

      <View {...underLayer(profileOpen)} style={[s.bottomNavSplit, { bottom: Math.max(insets.bottom, NAV_BOTTOM_MIN) }]}>
        {/* === Pilule gauche : Feed + Objectifs === */}
        <View style={s.navPill} onLayout={e => setLeftPillWidth(e.nativeEvent.layout.width)}>
          <GlassSurface radius={36} style={s.bottomNavGlass} pointerEvents="none" />
          <GlassBubble
            visible={isLeftActive && leftPillWidth > 0}
            pillWidth={leftPillWidth}
            anim={leftPillAnim}
            icon={tab === 'feed' ? 'home' : circleTab ? 'podium' : 'apps'}
            label={tab === 'feed' ? t('nav.home') : circleTab ? t('nav.circle') : t('nav.objectives')}
          />
          <NavTab icon="home" label={t('nav.home')} active={tab === 'feed'} onPress={() => (tab === 'feed' ? feedRef.current?.scrollToOffset({ offset: 0, animated: true }) : setTab('feed'))} />
          {circleTab
            ? <NavTab icon="podium" label={t('nav.circle')} active={tab === 'circle'} onPress={() => setTab('circle')} />
            : <NavTab icon="apps" label={t('nav.objectives')} active={tab === 'objectives'} onPress={() => setTab('objectives')} />}
        </View>

        {/* === Bouton + central, isolé === */}
        <PostButton onPress={() => onPost()} />

        {/* === Pilule droite : Amis + Profil === */}
        <View style={s.navPill} onLayout={e => setRightPillWidth(e.nativeEvent.layout.width)}>
          <GlassSurface radius={36} style={s.bottomNavGlass} pointerEvents="none" />
          <GlassBubble
            visible={isRightActive && rightPillWidth > 0}
            pillWidth={rightPillWidth}
            anim={rightPillAnim}
            icon={tab === 'friends' ? 'person-add' : 'person'}
            label={tab === 'friends' ? t('nav.friends') : t('nav.profile')}
          />
          <NavTab icon="person-add" label={t('nav.friends')} active={tab === 'friends'} onPress={() => setTab('friends')} badge={pendingCount} />
          <NavTab icon="person" label={t('nav.profile')} active={tab === 'profile'} onPress={() => setTab('profile')} />
        </View>
      </View>
      {activityLayer}
      {weekOn && showWeekBoard && !!circleWeek && (
        <CircleWeekBoard data={circleWeek} me={{ name: myName, avatar: myAvatar }} onClose={() => setShowWeekBoard(false)} onOpenProfile={openProfile} onPost={() => { setShowWeekBoard(false); onPost({ from: 'circle_week' }); }} />
      )}
      {showChallenge && !!challenge && (
        <ChallengeBoard data={challenge} onClose={() => setShowChallenge(false)} onPost={() => { setShowChallenge(false); onPost({ from: 'promo_challenge' }); }} />
      )}
      {/* Navigation fluide : les profils en calque, par-dessus tout le reste (Activité comprise). Toute la pile reste
          montée : en revenant du profil d'un ami d'ami, on retrouve le premier profil là où on l'avait laissé. */}
      {layered && (
        <ProfileLayers ref={layersRef} onDepth={onProfileDepth} onOpenProfile={stableOpenProfile} onDuo={stableDuo} onRelationChanged={stableRelationChanged} />
      )}
    </View>
  );
}
