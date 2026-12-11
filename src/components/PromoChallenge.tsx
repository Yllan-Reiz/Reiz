import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Animated, Easing, ScrollView, StyleSheet, BackHandler, useWindowDimensions } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassCard, ANDROID_BLUR_METHOD } from './GlassSurface';
import { GlassIconButton } from './ProfileSections';
import { rankGroups, toPass, ordinal, formatAvg, daysLeftInWeek, type Challenge, type RankedGroup } from '../lib/challenge';
import { GUTTER } from '../constants';
import { F, s } from '../styles';
import { t, tp, dirIcon } from '../i18n';
import { track } from '../lib/track';

// Le défi des promos (11/12/2026) : la carte en haut du fil et le classement qu'elle ouvre. Seuls les membres d'un
// groupe inscrit à un défi les voient ; pour tous les autres, le fil ne change pas. Tout vient de la charte : même
// verre et mêmes libellés que « La semaine du cercle » (CircleWeek.tsx), blanc pour seul accent, onglets en deux mots
// sans bulle, fondu sous le titre fixe. Règles et calculs : lib/challenge.ts.

const label = { color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 } as const;
const FADE = 34;

function headLabel(c: Challenge): string {
  const name = c.name.toUpperCase();
  if (c.state === 'upcoming') return t('promoChallenge.labelSoon', { name, weeks: c.weeks });
  if (c.state === 'ended') return t('promoChallenge.labelEnded', { name });
  return t('promoChallenge.label', { name, week: c.week, weeks: c.weeks });
}

/** Ce que dit la carte : le titre, la phrase en dessous, et le lien à droite. */
function cardText(c: Challenge): { title: string; sub: string; open: string } {
  if (c.state === 'upcoming') {
    const members = c.groups.reduce((n, g) => n + g.members, 0);
    return { title: tp('promoChallenge.soon', c.daysToStart), sub: tp('promoChallenge.soonSub', members), open: t('promoChallenge.openSoon') };
  }
  if (c.state === 'ended') {
    const rows = rankGroups(c, 'total');
    const me = rows.find(r => r.mine);
    const won = me?.rank === 1;
    return {
      title: won ? t('promoChallenge.endWin') : t('promoChallenge.endRank', { rank: ordinal(me?.rank ?? rows.length) }),
      sub: won ? t('promoChallenge.endWinSub') : t('promoChallenge.endSub', { name: rows[0].name }),
      open: t('promoChallenge.openEnd'),
    };
  }
  const rows = rankGroups(c, 'week');
  const me = rows.find(r => r.mine);
  const pass = toPass(rows);
  return {
    title: !me || me.rank === 1 ? t('promoChallenge.lead') : t('promoChallenge.rank', { rank: ordinal(me.rank) }),
    sub: pass ? tp('promoChallenge.need', pass.need, { name: pass.ahead.name }) : t('promoChallenge.leadSub'),
    open: t('promoChallenge.open'),
  };
}

/** La carte du fil. Même gabarit que la carte « Ton profil » (SetupCard), en verre comme le tableau de la semaine. */
export function ChallengeCard({ data, onOpen }: { data: Challenge; onOpen: () => void }) {
  const { title, sub, open } = cardText(data);
  const mine = data.state === 'running'
    ? (data.myWeek > 0 ? tp('promoChallenge.me', data.myWeek) : t('promoChallenge.meNone'))
    : null;
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => { Haptics.selectionAsync().catch(() => {}); track('promo_challenge_open', { from: 'card', state: data.state, week: data.week }, 'feed'); onOpen(); }}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${sub} ${t('promoChallenge.a11y', { name: data.name })}`}
      style={{ marginBottom: 14 }}
    >
      <GlassCard radius={28}>
        <View style={{ padding: 18 }}>
          <Text style={label} numberOfLines={1} maxFontSizeMultiplier={1.2}>{headLabel(data)}</Text>
          <Text style={st.cardTitle} maxFontSizeMultiplier={1.15}>{title}</Text>
          <Text style={st.cardSub} maxFontSizeMultiplier={1.2}>{sub}</Text>
          <View style={st.cardFoot}>
            {/* Petit écran (320) : le texte rétrécit un peu au lieu de finir en « … ». */}
            <Text style={{ flex: 1, color: 'rgba(255,255,255,0.6)', fontSize: 13, fontFamily: F.regular }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>{mine ?? ''}</Text>
            <Text style={{ color: '#fff', fontSize: 13, fontFamily: F.bold }} maxFontSizeMultiplier={1.2}>{open}</Text>
            <Ionicons name={dirIcon('chevron-forward')} size={16} color="#fff" />
          </View>
        </View>
      </GlassCard>
    </TouchableOpacity>
  );
}

function Row({ r, best, showAvg }: { r: RankedGroup; best: number; showAvg: boolean }) {
  return (
    <View
      accessibilityLabel={`${r.rank}, ${r.name}, ${tp('promoChallenge.members', r.members)}${showAvg ? `, ${formatAvg(r.avg)}` : ''}`}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 12 }, r.mine && st.mine]}
    >
      <View style={[st.rank, !showAvg && st.rankQuiet]}>
        <Text style={[st.rankText, !showAvg && { color: '#fff' }]} maxFontSizeMultiplier={1.1}>{r.rank}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text style={{ flex: 1, color: '#fff', fontSize: 15, fontFamily: F.bold }} numberOfLines={1} maxFontSizeMultiplier={1.2}>{r.name}</Text>
          {showAvg && <Text style={{ color: '#fff', fontSize: 15, fontFamily: F.extrabold }} maxFontSizeMultiplier={1.2}>{formatAvg(r.avg)}</Text>}
        </View>
        <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12.5, fontFamily: F.regular, marginTop: 1 }} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {r.mine ? tp('promoChallenge.mine', r.members) : tp('promoChallenge.members', r.members)}
        </Text>
        {showAvg && (
          <View style={st.track}>
            <View style={[st.fill, { width: `${best > 0 ? Math.max(3, Math.round((r.avg / best) * 100)) : 0}%`, opacity: r.mine ? 1 : 0.55 }]} />
          </View>
        )}
      </View>
    </View>
  );
}

/** Le classement, par-dessus le fil flouté (comme « La semaine du cercle »). */
export function ChallengeBoard({ data, onClose, onPost }: { data: Challenge; onClose: () => void; onPost?: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const small = width < 350;
  // Deux classements pendant le défi : la semaine (le rendez-vous) et le général (le lot). Avant : la liste des
  // promos. Après : le général seul.
  const tabs = data.state === 'running';
  const [page, setPage] = useState(0);
  const pager = useRef<ScrollView>(null);
  const shown = useRef(0);
  const show = (i: number, by: 'tap' | 'swipe') => {
    if (shown.current === i) return;
    shown.current = i;
    setPage(i);
    track('promo_challenge_tab', { tab: i === 1 ? 'total' : 'week', by }, 'feed');
  };
  const go = (i: number) => {
    Haptics.selectionAsync().catch(() => {});
    show(i, 'tap');
    pager.current?.scrollTo({ x: i * width, animated: true });
  };

  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 220, easing: Easing.bezier(0.23, 1, 0.32, 1), useNativeDriver: true }).start();
  }, [appear]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);

  // Le bouton du bas : pendant le défi, tant que je n'ai pas posté aujourd'hui.
  const canPost = !!onPost && data.state === 'running' && !data.myToday;
  const footH = canPost ? 50 + 12 + Math.max(insets.bottom, 16) : 0;
  const [headH, setHeadH] = useState(insets.top + (tabs ? 164 : 112) + FADE);
  const pageStyle = { paddingTop: headH - FADE + 12, paddingBottom: canPost ? footH + FADE + 8 : insets.bottom + 40, paddingHorizontal: GUTTER };

  const board = (by: 'week' | 'total') => {
    const rows = rankGroups(data, by);
    const me = rows.find(r => r.mine);
    const best = rows.reduce((m, r) => Math.max(m, r.avg), 0);
    const side = by === 'week'
      ? tp('circleWeek.daysLeft', daysLeftInWeek())
      : t('promoChallenge.weekOf', { week: data.week, weeks: data.weeks });
    const rule = by === 'week' ? t('promoChallenge.ruleWeek')
      : data.prize ? t('promoChallenge.ruleAll', { prize: data.prize }) : t('promoChallenge.ruleAllNoPrize');
    return (
      <ScrollView key={by} style={{ width }} contentContainerStyle={pageStyle} showsVerticalScrollIndicator={false}>
        <GlassCard radius={28}>
          <View style={{ padding: 16, gap: 16 }}>
            {/* Le chiffre et le temps qui reste sur la même ligne ; la phrase dessous, sur toute la largeur. */}
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <Text style={st.big} maxFontSizeMultiplier={1.15}>{formatAvg(me?.avg ?? 0)}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  {by === 'week' && <Ionicons name="time-outline" size={15} color="rgba(255,255,255,0.6)" />}
                  <Text style={{ color: '#fff', fontSize: 13, lineHeight: 18, fontFamily: F.bold }} maxFontSizeMultiplier={1.2}>{side}</Text>
                </View>
              </View>
              <Text style={st.bigSub} maxFontSizeMultiplier={1.2}>{t('promoChallenge.perMember')}</Text>
            </View>
            <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.12)' }} />
            {rows.map(r => <Row key={r.id} r={r} best={best} showAvg />)}
          </View>
        </GlassCard>
        <Text style={st.note} maxFontSizeMultiplier={1.2}>{rule}</Text>
      </ScrollView>
    );
  };

  const soon = (
    <ScrollView style={{ width }} contentContainerStyle={pageStyle} showsVerticalScrollIndicator={false}>
      <GlassCard radius={28}>
        <View style={{ padding: 16, gap: 16 }}>
          <View>
            <Text style={st.big} maxFontSizeMultiplier={1.15}>{data.daysToStart}</Text>
            <Text style={st.bigSub} maxFontSizeMultiplier={1.2}>{tp('promoChallenge.soonBig', data.daysToStart)}</Text>
          </View>
          <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.12)' }} />
          {[...data.groups].sort((a, b) => b.members - a.members || a.name.localeCompare(b.name)).map((g, i) => (
            <Row key={g.id} r={{ ...g, rank: i + 1, value: 0, avg: 0, mine: g.id === data.myGroup }} best={0} showAvg={false} />
          ))}
        </View>
      </GlassCard>
      <Text style={st.note} maxFontSizeMultiplier={1.2}>{t('promoChallenge.ruleSoon')}</Text>
    </ScrollView>
  );

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: appear, zIndex: 20 }]}>
      <BlurView intensity={70} tint="dark" experimentalBlurMethod={ANDROID_BLUR_METHOD} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,10,10,0.52)' }]} />

      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        scrollEnabled={tabs}
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={e => show(Math.round(e.nativeEvent.contentOffset.x / width), 'swipe')}
        style={StyleSheet.absoluteFill}
      >
        {data.state === 'upcoming' ? soon : data.state === 'ended' ? board('total') : [board('week'), board('total')]}
      </ScrollView>

      {/* Le titre, la croix et les onglets restent en place ; les lignes passent dessous et s'y fondent. */}
      <View
        pointerEvents="box-none"
        onLayout={e => setHeadH(Math.round(e.nativeEvent.layout.height))}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 8, paddingHorizontal: GUTTER + 8, paddingBottom: 4 + FADE }}
      >
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { bottom: FADE, backgroundColor: '#0a0a0a' }]} />
        <LinearGradient pointerEvents="none" colors={['#0a0a0a', 'rgba(10,10,10,0.62)', 'rgba(10,10,10,0)']} locations={[0, 0.42, 1]} style={st.fade} />
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={label} numberOfLines={1} maxFontSizeMultiplier={1.2}>{headLabel(data)}</Text>
            <Text style={small ? [st.title, st.titleSmall] : st.title} maxFontSizeMultiplier={1.15}>
              {t(data.state === 'ended' ? 'promoChallenge.boardTitleEnd' : 'promoChallenge.boardTitle')}
            </Text>
          </View>
          <GlassIconButton icon="close" label={t('common.close')} onPress={onClose} />
        </View>
        {tabs && (
          <View pointerEvents="box-none" accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', gap: small ? 22 : 30, marginTop: 8 }}>
            {[t('promoChallenge.tabWeek'), t('promoChallenge.tabAll')].map((name, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => go(i)}
                activeOpacity={0.7}
                hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}
                accessibilityRole="tab"
                accessibilityState={{ selected: page === i }}
                style={st.tab}
              >
                <Text style={[st.tabText, page === i && st.tabTextOn]} maxFontSizeMultiplier={1.15}>{name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {canPost && (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: FADE + 12, paddingHorizontal: GUTTER, paddingBottom: Math.max(insets.bottom, 16) }}>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: FADE, backgroundColor: '#0a0a0a' }]} />
          <LinearGradient pointerEvents="none" colors={['rgba(10,10,10,0)', 'rgba(10,10,10,0.62)', '#0a0a0a']} locations={[0, 0.58, 1]} style={st.fadeFoot} />
          <TouchableOpacity style={s.btn} onPress={onPost} activeOpacity={0.85} accessibilityRole="button">
            <Text style={s.btnText} maxFontSizeMultiplier={1.2}>{t('circleWeek.postCta')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </Animated.View>
  );
}

const st = StyleSheet.create({
  cardTitle: { color: '#fff', fontSize: 24, lineHeight: 28, fontFamily: F.black, letterSpacing: -0.6, marginTop: 10 },
  cardSub: { color: 'rgba(255,255,255,0.75)', fontSize: 14, lineHeight: 21, fontFamily: F.regular, marginTop: 6 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' },
  title: { color: '#fff', fontSize: 30, lineHeight: 33, fontFamily: F.black, letterSpacing: -1.1, marginTop: 6 },
  titleSmall: { fontSize: 25, lineHeight: 28, letterSpacing: -0.9 },
  big: { color: '#fff', fontSize: 28, lineHeight: 30, fontFamily: F.black, letterSpacing: -0.8 },
  bigSub: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 18, fontFamily: F.regular, marginTop: 2 },
  note: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 19, fontFamily: F.regular, textAlign: 'center', marginTop: 16, marginHorizontal: 14 },
  // Ma promo : une bande claire sur toute la largeur de la carte (comme ma ligne dans « La semaine du cercle »).
  mine: { marginHorizontal: -16, marginVertical: -9, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: 'rgba(255,255,255,0.09)' },
  rank: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  rankQuiet: { backgroundColor: 'rgba(255,255,255,0.12)' },
  rankText: { color: '#000', fontSize: 13, lineHeight: 16, fontFamily: F.black },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 8, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: '#fff' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: FADE },
  fadeFoot: { position: 'absolute', left: 0, right: 0, top: 0, height: FADE },
  tab: { height: 36, alignItems: 'center', justifyContent: 'center' },
  tabText: { color: 'rgba(255,255,255,0.5)', fontSize: 16, lineHeight: 20, fontFamily: F.bold, letterSpacing: -0.2 },
  tabTextOn: { color: '#fff' },
});
