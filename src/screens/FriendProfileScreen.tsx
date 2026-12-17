import { useState, useEffect, useRef } from 'react';
import { personSeed } from '../lib/people';
import { memoGet, memoSet } from '../lib/cache';
import { usePioneer } from '../lib/pioneers';
import { View, Text, TouchableOpacity, Animated, Alert, ActivityIndicator, Modal, Share, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase, currentUser } from '../lib/supabase';
import { calculateStreak, timeAgo, frError, inUnit } from '../lib/helpers';
import { signOne } from '../lib/storage';
import { GUTTER, HEATMAP_MAX_DAYS } from '../constants';
import { Update, Objective, FeedMeta } from '../lib/types';
import { JourneyModal } from '../components/JourneyModal';
import { ProfileHero, ProfileBackdrop, GlassIconButton, StatBubble, AboutBubble, BadgesSection, GoalCards, HistoryCarousel, AchievedList, SectionHeader, DuoBubble, computeBadges, isCompleted } from '../components/ProfileSections';
import { PostViewer } from '../components/PostViewer';
import { ShareProfileSheet } from '../components/ShareProfileSheet';
import { ProfileTags } from '../components/ProfileTags';
import { SportBadge } from '../components/SportBadge';
import { PeopleListModal } from '../components/PeopleListModal';
import { loadProfilePosts, loadPost } from '../lib/posts';
import { selectObjectives } from '../lib/objectives';
import { loadDuoStats, DuoStats } from '../lib/duo';
import { Duel, loadDuels, proposeDuel, answerDuel, withdrawDuel } from '../lib/duel';
import { DuelCard } from '../components/DuelCard';
import { s, F } from '../styles';
import { FlameInline } from '../components/FlameBadge';
import { WithSeal, AmbassadorPill } from '../components/Ambassador';
import { useAmbassador } from '../lib/ambassadors';
import { MonthCalendar } from '../components/MonthCalendar';
import { choose } from '../lib/choose';
import { t, tp, formatDate } from '../i18n';
import { FEATURES } from '../lib/features';
import { FlameMark, FlameSheet } from '../components/FlameCount';
import { flameTier, useFlameCount } from '../lib/flameCount';
import { track } from '../lib/track';
import { profileLink } from '../lib/invites';
import { loadMuted, muteAvailable, isMuted, setMuted } from '../lib/notifSettings';
import { clipboard } from '../components/InviteCard';

/** Ce qu'on garde en mémoire d'un profil déjà ouvert, pour le rouvrir sans attendre. */
type Snapshot = {
  profile: any; avatarUrl: string | null; objectives: Objective[]; recentUpdates: Update[]; friendCount: number; streak: number;
  relation: { kind: 'friends' | 'sent' | 'received' | 'none'; id?: string }; duo: DuoStats | null; activity: Record<string, string[]>;
};

export function FriendProfileScreen({ userId, onClose, onOpenProfile, onDuo, onRelationChanged }: {
  userId: string;
  onClose: () => void;
  onOpenProfile?: (id: string) => void;
  onDuo?: (friendId: string) => void;
  /** Navigation fluide : une demande vient d'être envoyée ou acceptée, ou la personne bloquée. La page restée montée
   *  dessous (l'onglet Amis) se relira à son retour à l'écran. */
  onRelationChanged?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const ambassador = useAmbassador(userId);
  const snap = useRef(memoGet<Snapshot>(`friendProfile:${userId}`)).current;
  const seed = useRef(personSeed(userId)).current;
  const [profile, setProfile] = useState<any>(snap?.profile ?? (seed ? { full_name: seed.full_name, username: seed.username } : null));
  const [objectives, setObjectives] = useState<Objective[]>(snap?.objectives ?? []);
  // Objectif atteint dont le parcours est ouvert (1.2).
  const [journeyId, setJourneyId] = useState<string | null>(null);
  const [recentUpdates, setRecentUpdates] = useState<Update[]>(snap?.recentUpdates ?? []);
  const [friendCount, setFriendCount] = useState(snap?.friendCount ?? 0);
  const [streak, setStreak] = useState(snap?.streak ?? 0);
  // Ouverture en quelques millisecondes (17/12/2026, demande de Yllan) : un profil déjà vu revient tel quel de la
  // mémoire ; sinon, le nom et la photo notés là où on a touché la personne s'affichent tout de suite. Le reste
  // arrive en deux temps : d'abord le profil, les objectifs et les amis (une requête chacun), puis les posts et
  // leurs vignettes (trois allers-retours, ce qui faisait attendre plusieurs secondes devant la roue).
  const [loading, setLoading] = useState(!snap && !seed);
  const [ready1, setReady1] = useState(!!snap);
  const [ready2, setReady2] = useState(!!snap);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(snap?.avatarUrl ?? seed?.avatar_url ?? null);
  const [viewing, setViewing] = useState<{ u: Update; meta: FeedMeta } | null>(null);
  const [showFriends, setShowFriends] = useState(false);
  // Maquette de la flamme qui compte (12/12, FEATURES.flameCount).
  const flameN = useFlameCount(userId);
  const [flameOpen, setFlameOpen] = useState(false);
  // Lien avec ce profil : on peut arriver ici depuis la liste d'amis d'un ami,
  // donc sur quelqu'un qui n'est pas (encore) dans ton cercle.
  const [relation, setRelation] = useState<{ kind: 'friends' | 'sent' | 'received' | 'none'; id?: string }>(snap?.relation ?? { kind: 'friends' });
  const [relBusy, setRelBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [duo, setDuo] = useState<DuoStats | null>(snap?.duo ?? null);
  // Défi d'une semaine avec cet ami. null = pas de défi ; `duelReady` faux = fonction serveur absente (carte cachée).
  const [duel, setDuel] = useState<Duel | null>(null);
  const [duelReady, setDuelReady] = useState(false);
  const [duelBusy, setDuelBusy] = useState(false);
  const [activityByObj, setActivityByObj] = useState<Record<string, Set<string>>>(() => Object.fromEntries(Object.entries(snap?.activity ?? {}).map(([k, v]) => [k, new Set(v)])));

  // Déjà affiché une fois : un rechargement (après « Ajouter » ou « Accepter ») ne remet plus la roue plein écran.
  const loadedOnce = useRef(!!snap);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!loadedOnce.current && !seed) setLoading(true);
      const user = await currentUser();
      if (!alive) return;
      if (user) setCurrentUserId(user.id);
      const sinceISO = new Date(Date.now() - HEATMAP_MAX_DAYS * 24 * 60 * 60 * 1000).toISOString();
      // Tout part ensemble (audit du 30/11/2026), mais la page n'attend plus les posts : elle s'affiche dès le
      // premier temps (une requête chacun), les posts et leurs vignettes la complètent ensuite.
      const postsP = loadProfilePosts(userId).catch(() => [] as Update[]);
      const streakP = calculateStreak(userId).catch(() => 0);
      const [relRes, profileRes, objRes, fcRes, actRes] = await Promise.all([
        user
          ? supabase.from('friendships').select('id, status, requester_id')
              .or(`and(requester_id.eq.${user.id},receiver_id.eq.${userId}),and(requester_id.eq.${userId},receiver_id.eq.${user.id})`)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        supabase.from('users').select('full_name, username, created_at, avatar_url, bio, sport').eq('id', userId).single(),
        selectObjectives('id, emoji, title, current_value, target_value, unit, visibility, duration_days, is_completed', cols => supabase.from('objectives').select(cols).eq('user_id', userId).neq('visibility', 'private').order('created_at', { ascending: false })),
        // friend_count (fonction serveur) donne le vrai total.
        supabase.rpc('friend_count', { p_user: userId }),
        // Jours postés par objectif (les 7 pastilles de chaque carte). Même règle d'accès que le reste.
        supabase.from('updates').select('objective_id, created_at').eq('user_id', userId).gte('created_at', sinceISO),
      ]);
      if (!alive) return;
      const rel = relRes.data as { id: string; status: string; requester_id: string } | null;
      let isFriend = false;
      let relation: Snapshot['relation'] = { kind: 'friends' };
      if (user) {
        if (!rel) relation = { kind: 'none' };
        else if (rel.status === 'accepted') { isFriend = true; relation = { kind: 'friends', id: rel.id }; }
        else relation = { kind: rel.requester_id === user.id ? 'sent' : 'received', id: rel.id };
        setRelation(relation);
      }
      let avatar: string | null = avatarUrl;
      if (profileRes.data) {
        setProfile(profileRes.data);
        // Photo d'origine (déjà allégée à l'envoi, gardée sur le téléphone) : les versions réduites par Supabase
        // coûtaient deux requêtes et sont refusées quand leur quota est épuisé (25/10/2026).
        const path = profileRes.data.avatar_url;
        if (path) signOne(path).then(url => { avatar = url; if (alive) setAvatarUrl(url); }).catch(() => {});
        else { avatar = null; setAvatarUrl(null); }
      }
      const objs = objRes.data ? (objRes.data as Objective[]).map(inUnit) : [];
      if (objRes.data) setObjectives(objs);
      let fc = 0;
      if (!fcRes.error && typeof fcRes.data === 'number') fc = fcRes.data;
      else {
        // Sans la fonction serveur, la base ne laisse compter que ta propre amitié avec cette personne.
        const { data: fr } = await supabase.from('friendships').select('id').or(`requester_id.eq.${userId},receiver_id.eq.${userId}`).eq('status', 'accepted');
        fc = fr ? fr.length : 0;
      }
      setFriendCount(fc);
      const map: Record<string, Set<string>> = {};
      ((actRes.data || []) as { objective_id: string; created_at: string }[]).forEach(u => {
        if (!u.objective_id) return;
        (map[u.objective_id] ||= new Set<string>()).add(new Date(u.created_at).toDateString());
      });
      setActivityByObj(map);
      // Binôme d'entraînement : duos validés avec cet ami (réservé aux amis).
      let duoStats: DuoStats | null = null;
      if (isFriend && user) loadDuoStats(user.id, userId).then(d => { duoStats = d; if (alive) setDuo(d); }).catch(() => setDuo(null)); else setDuo(null);
      if (isFriend && FEATURES.duels) refreshDuel(); else { setDuel(null); setDuelReady(false); }
      loadedOnce.current = true;
      setReady1(true);
      setLoading(false);

      // Deuxième temps : les posts (avec vignettes) et la série.
      const [posts, streakVal] = await Promise.all([postsP, streakP]);
      if (!alive) return;
      const visible = posts.filter(u => u.objectives?.visibility !== 'private');
      setRecentUpdates(visible);
      setStreak(streakVal);
      setReady2(true);
      memoSet(`friendProfile:${userId}`, {
        profile: profileRes.data ?? profile, avatarUrl: avatar, objectives: objs, recentUpdates: visible, friendCount: fc,
        streak: streakVal, relation, duo: duoStats,
        activity: Object.fromEntries(Object.entries(map).map(([k, v]) => [k, [...v]])),
      } satisfies Snapshot);
    };
    load();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, reloadKey]);

  const addFriend = async () => {
    if (!currentUserId) return;
    setRelBusy(true);
    const { error } = await supabase.from('friendships').insert({ requester_id: currentUserId, receiver_id: userId, status: 'pending' });
    setRelBusy(false);
    if (error && !/duplicate key/i.test(error.message || '')) { Alert.alert(t('common.error'), frError(error)); return; }
    if (!error) track('friend_request', { from: 'profile' }, 'profile');
    // Rechargement plutôt que « envoyée » d'office : si cette personne t'avait
    // déjà demandé, le serveur accepte directement et vous êtes amis.
    setReloadKey(k => k + 1);
    onRelationChanged?.();
  };

  const acceptFriend = async () => {
    if (!relation.id) return;
    setRelBusy(true);
    const { error } = await supabase.from('friendships').update({ status: 'accepted' }).eq('id', relation.id);
    setRelBusy(false);
    if (error) { Alert.alert(t('common.error'), frError(error)); return; }
    track('friend_answer', { from: 'profile', accept: true }, 'profile');
    setReloadKey(k => k + 1);
    onRelationChanged?.();
  };

  // Défi d'une semaine : toujours relire l'état côté serveur après une action (c'est lui qui fait foi).
  const refreshDuel = async () => {
    const list = await loadDuels();
    setDuelReady(list !== null);
    setDuel((list || []).find(d => d.otherId === userId) || null);
  };

  const runDuel = async (action: () => Promise<string | null>) => {
    setDuelBusy(true);
    const err = await action();
    if (err) Alert.alert(t('duelCard.duel'), err);
    await refreshDuel();
    setDuelBusy(false);
  };

  const proposeToFriend = () => {
    const first = profile?.full_name?.split(' ')[0] || t('friendProfile.thisFriend');
    Alert.alert(t('duelCard.confirmTitle', { name: first }), t('friendProfile.duelConfirm', { name: first }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('duelCard.challenge'), onPress: () => runDuel(() => proposeDuel(userId)) },
    ]);
  };

  const reportProfile = () => {
    const send = async (reason: string) => {
      if (!currentUserId) return;
      const { error } = await supabase.from('reports').insert({ reporter_id: currentUserId, reported_user_id: userId, reason });
      if (error) Alert.alert(t('common.error'), frError(error));
      else Alert.alert(t('feed.reportSentTitle'), t('friendProfile.reportSent'));
    };
    choose(t('friendProfile.reportTitle'), t('friendProfile.reportWhy'), [
      { text: t('common.spam'), onPress: () => send('spam') },
      { text: t('friendProfile.inappropriate'), onPress: () => send('inapproprié') },
      { text: t('common.other'), onPress: () => send('autre') },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };

  const blockProfile = () => {
    Alert.alert(t('feed.blockTitle', { name: profile?.full_name || t('friendProfile.thisUser') }), t('feed.blockText'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.block'), style: 'destructive',
        onPress: async () => {
          if (!currentUserId) return;
          const { error } = await supabase.from('blocks').insert({ blocker_id: currentUserId, blocked_id: userId });
          if (error && !/duplicate key/i.test(error.message || '')) { Alert.alert(t('common.error'), frError(error)); return; }
          // On supprime aussi le lien d'amitié éventuel
          await supabase.from('friendships').delete().or(`and(requester_id.eq.${currentUserId},receiver_id.eq.${userId}),and(requester_id.eq.${userId},receiver_id.eq.${currentUserId})`);
          onRelationChanged?.();
          onClose();
        },
      },
    ]);
  };

  // Partager ce profil (16/12/2026, comme Instagram ou Snapchat) : un ami, un ambassadeur, à quelqu'un qui devrait
  // le suivre. Le lien au @pseudo : sans Reiz, la page propose l'app ; avec, l'app ouvre ce profil.
  // 17/12/2026 : sa carte (photo, prénom, QR code de son profil) à poster en story, comme la carte d'invitation.
  const [shareOpen, setShareOpen] = useState(false);
  const shareProfile = () => {
    if (!profile?.username) return;
    track('profile_share', { ambassador, friend: relation.kind === 'friends' }, 'profile');
    setShareOpen(true);
  };
  const copyProfileLink = async () => {
    if (!profile?.username) return;
    const link = profileLink(profile.username);
    const c = clipboard();
    if (!c) { Share.share({ message: link }).catch(() => {}); return; }
    await c.setStringAsync(link).catch(() => {});
    track('profile_share', { copy: true, ambassador }, 'profile');
    Alert.alert(t('friendProfile.linkCopied'));
  };

  // Sourdine (phase 59) : ses séances quittent mon fil et ne me sonnent plus, il reste mon ami et n'est pas prévenu.
  const [muted, setMutedState] = useState(false);
  const [muteReady, setMuteReady] = useState(false);
  useEffect(() => {
    loadMuted().then(() => { setMuteReady(muteAvailable()); setMutedState(isMuted(userId)); }, () => {});
  }, [userId]);
  const toggleMute = async () => {
    const on = !muted;
    if (!(await setMuted(userId, on))) { Alert.alert(t('common.error'), t('notifPrefs.saveFailed')); return; }
    setMutedState(on);
    track('profile_mute', { on }, 'profile');
    Alert.alert(on ? t('notifPrefs.mutedDone', { name: firstName }) : t('notifPrefs.unmutedDone', { name: firstName }), on ? t('notifPrefs.mutedDoneText') : undefined);
  };

  const openMenu = () => {
    choose(profile?.full_name || t('friendProfile.profile'), undefined, [
      ...(muteReady && relation.kind === 'friends' ? [{ text: muted ? t('notifPrefs.unmute') : t('notifPrefs.mute'), onPress: toggleMute }] : []),
      ...(profile?.username ? [
        { text: t('friendProfile.shareProfile'), onPress: shareProfile },
        { text: t('friendProfile.copyLink'), onPress: copyProfileLink },
      ] : []),
      { text: t('friendProfile.reportProfile'), onPress: reportProfile },
      { text: t('common.block'), style: 'destructive', onPress: blockProfile },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };

  const openPost = async (p: Update) => {
    const res = await loadPost(p.id, currentUserId);
    if (res) setViewing(res);
  };

  const { height: winH } = useWindowDimensions();
  const heroH = Math.round(Math.min(winH * 0.72, 620));
  const ongoing = objectives.filter(o => !isCompleted(o));
  const achieved = objectives.filter(isCompleted);
  const pioneer = usePioneer(userId);
  const badges = computeBadges(recentUpdates, objectives, pioneer);
  const memberSince = profile?.created_at ? formatDate(profile.created_at, { month: 'long', year: 'numeric' }) : '';
  const firstName = profile?.full_name?.split(' ')[0] || t('friendProfile.thisPerson');
  const topBtn = insets.top + 12;

  // Position de défilement : pilote le fondu photo nette -> photo floutée derrière la page.
  const scrollY = useRef(new Animated.Value(0)).current;

  return (
    <View style={s.container}>
      {!loading && <ProfileBackdrop avatarUrl={avatarUrl} scrollY={scrollY} height={heroH} />}
      {loading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>
      ) : (
        <Animated.ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        >
          {/* === Même page que ton profil : photo plein écran, nom, bulle de verre à 3 zones === */}
          <ProfileHero height={heroH}>
            <GlassIconButton icon="chevron-back" label={t('common.back')} onPress={onClose} style={{ position: 'absolute', top: topBtn, left: GUTTER }} />
            <GlassIconButton icon="ellipsis-horizontal" label={t('friendProfile.options')} onPress={openMenu} style={{ position: 'absolute', top: topBtn, right: GUTTER }} />

            <WithSeal userId={userId} size={28} gap={4} style={{ justifyContent: 'center', paddingHorizontal: GUTTER }} childStyle={{ paddingHorizontal: 0 }}>
              <Text style={{ fontSize: 40, fontFamily: F.black, color: '#fff', textAlign: 'center', letterSpacing: -1.5, paddingHorizontal: GUTTER }} numberOfLines={2}>{profile?.full_name || t('common.user')} <FlameInline userId={userId} size={30} /></Text>
            </WithSeal>
            <Text style={{ fontSize: 15, color: 'rgba(255,255,255,0.78)', fontFamily: F.semibold, marginTop: 4 }}>{profile?.username ? `@${profile.username}` : ' '}</Text>
            <Text style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)', fontFamily: F.regular, marginTop: 2 }}>{memberSince ? t('profile.memberSince', { date: memberSince }) : ' '}</Text>
            <AmbassadorPill userId={userId} name={firstName} />
            <SportBadge sport={profile?.sport} />

            {relation.kind !== 'friends' && (
              <TouchableOpacity
                disabled={relBusy || relation.kind === 'sent'}
                onPress={relation.kind === 'received' ? acceptFriend : addFriend}
                style={{ marginTop: 14, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, backgroundColor: relation.kind === 'sent' ? 'rgba(255,255,255,0.14)' : '#fff' }}
              >
                {relBusy
                  ? <ActivityIndicator color="#000" size="small" />
                  : <Text style={{ color: relation.kind === 'sent' ? '#ccc' : '#000', fontSize: 14, fontFamily: F.bold }}>
                      {relation.kind === 'sent' ? t('friendsGlass.requestSent') : relation.kind === 'received' ? t('friendProfile.acceptRequest') : t('friendProfile.addToCircle')}
                    </Text>}
              </TouchableOpacity>
            )}

            <StatBubble items={[
              FEATURES.flameCount
                ? { value: String(flameN), label: t('flame.stat'), icon: flameN > 0 ? <FlameMark tier={flameTier(flameN)} size={26} /> : undefined, onPress: () => setFlameOpen(true) }
                : { value: t('days.streakWeeks', { n: streak }), label: t('main.statStreak') },
              { value: ready2 ? String(recentUpdates.length) : '–', label: t('profile.posts') },
              // La liste des amis n'est montrée qu'aux amis (règle du serveur, friends_of).
              { value: ready1 ? String(friendCount) : '–', label: tp('profile.friends', friendCount), onPress: relation.kind === 'friends' ? () => setShowFriends(true) : undefined },
            ]} />
            {flameOpen && <FlameSheet visible userId={userId} name={firstName} onClose={() => setFlameOpen(false)} />}
          </ProfileHero>

          {/* Le nom et la photo sont déjà là : le reste de la page arrive dans un instant. */}
          {!ready1 && <View style={{ paddingVertical: 40, alignItems: 'center' }}><ActivityIndicator color="#fff" /></View>}
          {ready1 && (<>
          {/* Un ambassadeur est public : ses séances publiques sont visibles sans être son ami. */}
          {relation.kind !== 'friends' && !ambassador && (
            <Text style={{ color: '#888', fontSize: 13, textAlign: 'center', marginTop: 14, paddingHorizontal: 28 }}>
              {t('friendProfile.reserved', { name: firstName })}
            </Text>
          )}

          {/* === À propos : bio + tags (tu peux valider ses tags d'un tap) === */}
          <AboutBubble>
            <Text style={[s.sectionTitle, { marginTop: 0 }]}>{t('profile.about')}</Text>
            <Text style={{ fontSize: 15, color: profile?.bio ? '#fff' : 'rgba(255,255,255,0.45)', lineHeight: 22, fontFamily: F.regular }}>
              {profile?.bio || t('friendProfile.noBio', { name: firstName })}
            </Text>
            {FEATURES.profileTags && <View style={{ alignSelf: 'stretch' }}><ProfileTags userId={userId} currentUserId={currentUserId} own={false} /></View>}
          </AboutBubble>

          {relation.kind === 'friends' && onDuo && <DuoBubble name={firstName} stats={duo} onInvite={() => onDuo(userId)} />}

          {FEATURES.duels && relation.kind === 'friends' && duelReady && (
            <DuelCard
              name={firstName}
              duel={duel}
              busy={duelBusy}
              onPropose={proposeToFriend}
              onAnswer={(accept) => duel && runDuel(() => answerDuel(duel.id, accept))}
              onWithdraw={() => duel && runDuel(() => withdrawDuel(duel.id))}
            />
          )}

          <BadgesSection badges={badges} own={false} />

          <View style={{ marginTop: 26 }}>
            {ongoing.length === 0 && achieved.length === 0 ? (
              <Text style={{ color: '#888', fontSize: 13, paddingHorizontal: GUTTER }}>{t('friendProfile.noObjective')}</Text>
            ) : (
              <>
                {ongoing.length > 0 && <SectionHeader title={t('profile.ongoing')} count={ongoing.length} style={{ paddingHorizontal: GUTTER }} />}
                <GoalCards items={ongoing} activity={activityByObj} />
                <AchievedList items={achieved} onOpen={FEATURES.journeyEverywhere ? o => setJourneyId(o.id) : undefined} />
                {journeyId && <JourneyModal objectiveId={journeyId} own={false} ownerName={profile?.full_name} from="profile" onClose={() => setJourneyId(null)} />}
              </>
            )}
          </View>

          {ready2 ? (<>
            <SectionHeader title={t('profile.history')} count={recentUpdates.length} style={{ paddingHorizontal: GUTTER, marginTop: 26 }} />
            <MonthCalendar userId={userId} posts={recentUpdates} onOpen={openPost} />
            <HistoryCarousel posts={recentUpdates} onOpen={openPost} emptyText={t('friendProfile.noPosts')} />
          </>) : <View style={{ paddingVertical: 30, alignItems: 'center' }}><ActivityIndicator color="rgba(255,255,255,0.6)" /></View>}
          </>)}

          <View style={{ height: 40 + insets.bottom }} />
        </Animated.ScrollView>
      )}
      <PeopleListModal
        visible={showFriends}
        mode="friends"
        userId={userId}
        currentUserId={currentUserId}
        onClose={() => setShowFriends(false)}
        onOpenProfile={(id) => { setShowFriends(false); onOpenProfile?.(id); }}
      />
      <Modal visible={!!viewing} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setViewing(null)}>
        {!!profile?.username && (
          <ShareProfileSheet visible={shareOpen} onClose={() => setShareOpen(false)} name={profile.full_name || profile.username} username={profile.username} avatar={avatarUrl} other={{ ambassador: !!ambassador }} />
        )}
        {viewing && <PostViewer post={viewing} currentUserId={currentUserId} onClose={() => setViewing(null)} onOpenProfile={(id) => { if (id === userId) return; setViewing(null); onOpenProfile?.(id); }} />}
      </Modal>
    </View>
  );
}
