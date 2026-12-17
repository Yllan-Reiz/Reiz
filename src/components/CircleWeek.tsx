import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Animated, Easing, ScrollView, StyleSheet, BackHandler, useWindowDimensions } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassCard, ANDROID_BLUR_METHOD } from './GlassSurface';
import { GlassIconButton } from './ProfileSections';
import { CachedImage } from './CachedImage';
import { sendNudge } from './CircleRhythmCard';
import { NudgeSheet, type NudgeTarget } from './NudgeSheet';
import type { CircleWeek, WeekRow } from '../lib/circleWeek';
import { DAY_LETTERS, DAY_LONG, GUTTER } from '../constants';
import { F, s } from '../styles';
import { t, tp, formatDate, lang } from '../i18n';
import { track } from '../lib/track';

// La semaine du cercle (03/12/2026) : la pastille de l'en-tête du fil et le tableau qu'elle ouvre.
// Les règles sont dans lib/circleWeek.ts, la maquette dans design/semaine-du-cercle. Tout vient de la charte :
// libellés de « Ton cercle cette semaine » (CircleRhythmCard), pastilles L M M J V S D, verre sur le fil flouté
// comme l'Activité, blanc pour seul accent. Interrupteur : FEATURES.circleWeek (voir `circleWeekOn`).

type Me = { name: string | null; avatar: string | null };

/** Hauteur du fondu sous le titre du tableau : les lignes qui défilent s'y éteignent au lieu d'être coupées net. */
const FADE = 34;

const label = { color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 } as const;
const firstName = (r: WeekRow) => (r.me ? t('common.you') : r.full_name.split(' ')[0]);

function Face({ r, me, size }: { r: WeekRow; me: Me; size: number }) {
  const uri = r.me ? me.avatar : r.avatar_url;
  const name = r.me ? me.name || '' : r.full_name;
  return uri
    ? <CachedImage uri={uri} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#222' }} />
    : (
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontSize: size * 0.4, fontFamily: F.bold }}>{name.charAt(0).toUpperCase()}</Text>
      </View>
    );
}

/** La pastille de l'en-tête : les deux premiers arrivés, puis « 2 / 5 ». Même gabarit que l'ancienne pastille de série. */
export function CircleWeekPill({ data, me, onPress }: { data: CircleWeek; me: Me; onPress: () => void }) {
  const firsts = data.rows.filter(r => r.rank !== null).slice(0, 2);
  return (
    <TouchableOpacity
      onPress={() => { Haptics.selectionAsync().catch(() => {}); onPress(); }}
      activeOpacity={0.8}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
      accessibilityRole="button"
      accessibilityLabel={t('circleWeek.pillA11y', { done: data.validated, total: data.total })}
      style={[st.pill, firsts.length === 0 && { paddingLeft: 11 }]}
    >
      {firsts.length > 0 ? (
        <View style={{ flexDirection: 'row' }}>
          {firsts.map((r, i) => (
            <View key={r.id} style={[st.pillFace, i > 0 && { marginLeft: -7 }]}><Face r={r} me={me} size={24} /></View>
          ))}
        </View>
      ) : <Ionicons name="pulse" size={15} color="rgba(255,255,255,0.55)" />}
      <Text style={{ color: '#fff', fontSize: 13, fontFamily: F.extrabold }} maxFontSizeMultiplier={1.15}>
        {data.validated}<Text style={{ color: 'rgba(255,255,255,0.55)', fontFamily: F.semibold }}>{` / ${data.total}`}</Text>
      </Text>
    </TouchableOpacity>
  );
}

function Week({ r, todayIdx, small }: { r: WeekRow; todayIdx: number; small: boolean }) {
  const size = small ? 18 : 20;
  return (
    <View style={{ flexDirection: 'row', gap: small ? 3 : 5 }}>
      {DAY_LETTERS.map((l, i) => {
        const hit = r.posted[i];
        // Semaine validée : plus rien n'est attendu, ni aujourd'hui ni les jours qui restent.
        const today = i === todayIdx && !hit && !r.weekDone;
        return (
          <View key={i} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: hit ? '#fff' : 'transparent', borderWidth: today ? 1.5 : 0, borderColor: '#fff' }}>
            <Text style={{ color: hit ? '#000' : i < todayIdx || r.weekDone ? 'rgba(255,255,255,0.3)' : '#fff', fontSize: 9, fontFamily: F.extrabold }} maxFontSizeMultiplier={1.1}>{l}</Text>
          </View>
        );
      })}
    </View>
  );
}

function Row({ r, me, todayIdx, small, nudged, onNudge, onOpenProfile, byRate = false }: {
  r: WeekRow; me: Me; todayIdx: number; small: boolean; nudged: boolean; onNudge: () => void; onOpenProfile: (id: string) => void;
  /** Onglet Cercle : la pastille dit la place au taux, et la colonne de droite garde « 6 / 4 » même semaine validée. */
  byRate?: boolean;
}) {
  const badge = byRate ? r.place : r.rank;
  const sub = r.weekDone
    ? (r.validatedDay === null || r.validatedDay === todayIdx ? t('circleWeek.doneToday') : t('circleWeek.doneOn', { day: DAY_LONG[r.validatedDay] }))
    : r.canNudge && r.daysAgo !== null && r.daysAgo >= 2 ? t('rhythm.daysWithout', { n: r.daysAgo })
      : tp('circleWeek.left', r.left);
  return (
    <TouchableOpacity
      onPress={() => onOpenProfile(r.id)}
      disabled={r.me}
      activeOpacity={0.8}
      accessibilityLabel={`${firstName(r)}, ${r.done} / ${r.quota}, ${sub}`}
      // Ma ligne : une bande claire sur toute la largeur de la carte (pas une carte dans la carte).
      style={[{ flexDirection: 'row', alignItems: 'center', gap: small ? 10 : 12 }, r.me && st.mine]}
    >
      <View>
        <Face r={r} me={me} size={42} />
        {badge !== null && <View style={st.rank}><Text style={st.rankText} maxFontSizeMultiplier={1.1}>{badge}</Text></View>}
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 20 }}>
          <Text style={{ color: '#fff', fontSize: 15, fontFamily: F.bold, flexShrink: 1 }} numberOfLines={1} maxFontSizeMultiplier={1.2}>{firstName(r)}</Text>
          {/* Petit écran : le texte laisse la place au bouton « Relancer ». */}
          {!(small && r.canNudge) && (
            <Text style={{ flex: 1, color: 'rgba(255,255,255,0.55)', fontSize: 13, fontFamily: F.regular }} numberOfLines={1} maxFontSizeMultiplier={1.2}>{sub}</Text>
          )}
          {r.canNudge && (
            <TouchableOpacity
              onPress={onNudge}
              disabled={nudged}
              activeOpacity={0.85}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              accessibilityLabel={nudged ? t('rhythm.nudgedName', { name: r.full_name }) : t('rhythm.nudgeName', { name: r.full_name })}
              style={[st.nudge, nudged && st.nudgeDone]}
            >
              <Text style={{ color: nudged ? 'rgba(255,255,255,0.6)' : '#000', fontSize: 12.5, fontFamily: F.extrabold }} maxFontSizeMultiplier={1.15}>{nudged ? t('rhythm.nudged') : t('rhythm.nudgeBtn')}</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 7 }}>
          <Week r={r} todayIdx={todayIdx} small={small} />
          <View style={{ height: 22, minWidth: 40, alignItems: 'flex-end', justifyContent: 'center' }}>
            {r.weekDone && !byRate ? (
              <View style={st.valid}><Ionicons name="checkmark" size={13} color="#000" /></View>
            ) : (
              <Text style={{ color: '#fff', fontSize: 14, lineHeight: 18, fontFamily: F.extrabold }} maxFontSizeMultiplier={1.2}>
                {r.done}<Text style={{ color: 'rgba(255,255,255,0.5)', fontFamily: F.semibold }}>{` / ${r.quota}`}</Text>
              </Text>
            )}
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

/** Le tableau de la semaine, par-dessus le fil flouté (comme l'Activité). */
export function CircleWeekBoard({ data, me, onClose, onOpenProfile, onPost }: { data: CircleWeek; me: Me; onClose: () => void; onOpenProfile: (id: string) => void; onPost?: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const small = width < 350;
  const todayIdx = 7 - data.daysLeft;
  const [nudged, setNudged] = useState<Set<string>>(new Set());
  const doNudge = async (r: WeekRow) => { if (await sendNudge(r)) setNudged(prev => new Set(prev).add(r.id)); };

  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 220, easing: Easing.bezier(0.23, 1, 0.32, 1), useNativeDriver: true }).start();
  }, [appear]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);

  const arrived = data.rows.filter(r => r.rank !== null);
  const running = data.rows.filter(r => r.rank === null);
  const started = running.filter(r => r.me || r.done > 0);
  const waiting = running.filter(r => !r.me && r.done === 0);
  // Deux écrans côte à côte (demande de Yllan, 03/12/2026) : le classement à gauche, ceux qui n'ont pas encore posté
  // à droite, avec leur bouton « Relancer ». Sur son cercle, neuf amis à zéro alignaient neuf boutons sous le
  // classement. Jusqu'à deux amis à zéro, pas d'onglets : ils restent dans « Encore en course », sur un seul écran.
  const tabs = waiting.length > 2;
  const [page, setPage] = useState(0);
  const pager = useRef<ScrollView>(null);
  const shown = useRef(0);
  const show = (i: number, by: 'tap' | 'swipe') => {
    if (shown.current === i) return;
    shown.current = i;
    setPage(i);
    track('circle_week_tab', { tab: i === 1 ? 'waiting' : 'board', by, waiting: waiting.length }, 'feed');
  };
  const go = (i: number) => {
    Haptics.selectionAsync().catch(() => {});
    show(i, 'tap');
    pager.current?.scrollTo({ x: i * width, animated: true });
  };

  // Le titre, la croix et les onglets restent en place. Les lignes passent dessous et s'y fondent (même fondu noir
  // que l'en-tête du profil, dans Main) au lieu d'être coupées net.
  const [headH, setHeadH] = useState(insets.top + (tabs ? 164 : 112) + FADE);
  // Dernier jour, et ma semaine tient encore à une séance que je n'ai pas postée aujourd'hui : le bouton du bilan
  // (maquette « Bilan de la semaine »). C'est le cas où la notification du dimanche 18 h dit « tu as jusqu'à minuit ».
  // Les autres jours, et dès que ce n'est plus jouable (un jour ne compte qu'une fois), le tableau reste sans bouton.
  const mine = data.rows.find(r => r.me);
  const canFinish = !!onPost && data.daysLeft === 1 && !!mine && mine.left === 1 && !mine.posted[todayIdx];
  const footH = canFinish ? 50 + 12 + Math.max(insets.bottom, 16) : 0;
  const pageStyle = { paddingTop: headH - FADE + 12, paddingBottom: canFinish ? footH + FADE + 8 : insets.bottom + 40, paddingHorizontal: GUTTER };
  const row = (r: WeekRow) => (
    <Row key={r.id} r={r} me={me} todayIdx={todayIdx} small={small} nudged={nudged.has(r.id)} onNudge={() => doNudge(r)} onOpenProfile={onOpenProfile} />
  );
  const validatedText = data.validated === 0 ? t('circleWeek.noneYet') : tp('circleWeek.validated', data.validated);
  const daysLeft = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Ionicons name="time-outline" size={15} color="rgba(255,255,255,0.6)" />
      <Text style={{ color: '#fff', fontSize: 13, lineHeight: 18, fontFamily: F.bold }} maxFontSizeMultiplier={1.2}>{tp('circleWeek.daysLeft', data.daysLeft)}</Text>
    </View>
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
        <ScrollView style={{ width }} contentContainerStyle={pageStyle} showsVerticalScrollIndicator={false}>
          <GlassCard radius={28}>
            <View style={{ padding: 16, gap: 14 }}>
              {/* Petit écran : « Encore 4 jours » monte à côté du chiffre, la phrase garde toute la largeur. */}
              <View>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={st.big} maxFontSizeMultiplier={1.15}>
                      {data.validated}<Text style={{ color: 'rgba(255,255,255,0.45)' }}>{` / ${data.total}`}</Text>
                    </Text>
                    {!small && <Text style={st.bigSub} maxFontSizeMultiplier={1.2}>{validatedText}</Text>}
                  </View>
                  {daysLeft}
                </View>
                {small && <Text style={st.bigSub} maxFontSizeMultiplier={1.2}>{validatedText}</Text>}
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
                <View style={{ width: `${Math.round((data.validated / data.total) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: '#fff' }} />
              </View>

              {arrived.length > 0 && <Text style={label} maxFontSizeMultiplier={1.2}>{t('circleWeek.secDone')}</Text>}
              {arrived.map(row)}
              {arrived.length > 0 && running.length > 0 && <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.12)' }} />}
              {running.length > 0 && <Text style={label} maxFontSizeMultiplier={1.2}>{t('circleWeek.secRunning')}</Text>}
              {started.map(row)}
              {!tabs && waiting.map(row)}
              {/* Les autres : une ligne qui mène au deuxième écran, pour que « 6 / 20 » ne laisse personne introuvable. */}
              {tabs && (
                <TouchableOpacity onPress={() => go(1)} activeOpacity={0.8} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 42 }}>
                  <View style={{ flexDirection: 'row' }}>
                    {waiting.slice(0, 3).map((r, i) => (
                      <View key={r.id} style={[st.waitFace, i > 0 && { marginLeft: -12 }]}><Face r={r} me={me} size={30} /></View>
                    ))}
                  </View>
                  <Text style={{ flex: 1, color: 'rgba(255,255,255,0.7)', fontSize: 14, fontFamily: F.semibold }} numberOfLines={1} maxFontSizeMultiplier={1.2}>{tp('circleWeek.notStarted', waiting.length)}</Text>
                  <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,0.5)" />
                </TouchableOpacity>
              )}
            </View>
          </GlassCard>
          <Text style={st.note} maxFontSizeMultiplier={1.2}>{t('circleWeek.rule')}</Text>
        </ScrollView>

        {tabs && (
          <ScrollView style={{ width }} contentContainerStyle={pageStyle} showsVerticalScrollIndicator={false}>
            <GlassCard radius={28}>
              <View style={{ padding: 16, gap: 14 }}>
                {/* Un seul message ici : combien, et rien d'autre (le délai est dit sur le classement). */}
                <View>
                  <Text style={st.big} maxFontSizeMultiplier={1.15}>{waiting.length}</Text>
                  <Text style={st.bigSub} maxFontSizeMultiplier={1.2}>{tp('circleWeek.waitingSub', waiting.length)}</Text>
                </View>
                <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.12)' }} />
                {waiting.map(row)}
              </View>
            </GlassCard>
            {waiting.some(r => r.canNudge) && <Text style={st.note} maxFontSizeMultiplier={1.2}>{t('circleWeek.nudgeRule')}</Text>}
          </ScrollView>
        )}
      </ScrollView>

      <View
        pointerEvents="box-none"
        onLayout={e => setHeadH(Math.round(e.nativeEvent.layout.height))}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 8, paddingHorizontal: GUTTER + 8, paddingBottom: 4 + FADE }}
      >
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { bottom: FADE, backgroundColor: '#0a0a0a' }]} />
        <LinearGradient pointerEvents="none" colors={['#0a0a0a', 'rgba(10,10,10,0.62)', 'rgba(10,10,10,0)']} locations={[0, 0.42, 1]} style={st.fade} />
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={label} maxFontSizeMultiplier={1.2}>{t('circleWeek.weekOf', { date: formatDate(data.monday, { day: 'numeric', month: 'long' }).toUpperCase() })}</Text>
            <Text style={small ? [st.title, st.titleSmall] : st.title} maxFontSizeMultiplier={1.15}>{t('circleWeek.title')}</Text>
          </View>
          <GlassIconButton icon="close" label={t('common.close')} onPress={onClose} />
        </View>
        {tabs && (
          // Deux mots, sans bulle, centrés (demande de Yllan, 03/12/2026) : l'onglet affiché est blanc, l'autre gris.
          <View pointerEvents="box-none" accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', gap: small ? 22 : 30, marginTop: 8 }}>
            {[t('circleWeek.tabBoard'), t('circleWeek.tabWaiting')].map((name, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => go(i)}
                activeOpacity={0.7}
                hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}
                accessibilityRole="tab"
                accessibilityState={{ selected: page === i }}
                accessibilityLabel={i === 1 ? `${name}, ${waiting.length}` : name}
                style={st.tab}
              >
                <Text style={[st.tabText, page === i && st.tabTextOn]} maxFontSizeMultiplier={1.15}>{name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {canFinish && (
        // Le bouton reste en bas ; les lignes passent dessous et s'y fondent, comme sous le titre (jamais de coupure nette).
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

/**
 * Le tableau de la semaine posé dans l'onglet Cercle (17/12/2026, circleTabOn) : sans calque ni croix.
 * Classement au taux de séances (demande de Yllan, 17/12 au soir) : celui qui poste tous les jours passe devant celui
 * qui a validé lundi puis plus rien. Ordre : ta place, ceux à relancer (bien en vue, avant le podium), le podium, la
 * suite du classement, puis ceux qui n'ont rien posté et qu'on ne peut pas relancer.
 */
export function CircleWeekPanel({ data, me, onOpenProfile }: { data: CircleWeek; me: Me; onOpenProfile: (id: string) => void }) {
  const { width } = useWindowDimensions();
  const small = width < 350;
  const todayIdx = 7 - data.daysLeft;
  const [nudged, setNudged] = useState<Set<string>>(new Set());
  // « Relancer » ouvre la fenêtre du message (phase 65) au lieu d'envoyer tout de suite la phrase de toujours.
  const [nudgeFor, setNudgeFor] = useState<NudgeTarget | null>(null);
  const [open, setOpen] = useState(false);

  const ranked = data.rows.filter(r => r.place !== null).sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
  const zero = data.rows.filter(r => r.place === null);
  // À relancer : ceux que l'app propose de relancer, les plus longtemps sans séance d'abord.
  const toNudge = data.rows.filter(r => r.canNudge).sort((a, b) => (b.daysAgo ?? 99) - (a.daysAgo ?? 99));
  const quiet = zero.filter(r => !r.canNudge);
  const podium = ranked.slice(0, 3);
  const place = placeLine(data, ranked);
  const row = (r: WeekRow) => (
    <Row key={r.id} r={r} me={me} todayIdx={todayIdx} small={small} nudged={nudged.has(r.id)} onNudge={() => setNudgeFor(r)} onOpenProfile={onOpenProfile} byRate />
  );
  const validatedText = data.validated === 0 ? t('circleWeek.noneYet') : tp('circleWeek.validated', data.validated);
  return (
    <GlassCard radius={28}>
      <View style={{ padding: 16, gap: 14 }}>
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={st.big} maxFontSizeMultiplier={1.15}>
                {data.validated}<Text style={{ color: 'rgba(255,255,255,0.45)' }}>{` / ${data.total}`}</Text>
              </Text>
              {!small && <Text style={st.bigSub} maxFontSizeMultiplier={1.2}>{validatedText}</Text>}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Ionicons name="time-outline" size={15} color="rgba(255,255,255,0.6)" />
              <Text style={{ color: '#fff', fontSize: 13, lineHeight: 18, fontFamily: F.bold }} maxFontSizeMultiplier={1.2}>{tp('circleWeek.daysLeft', data.daysLeft)}</Text>
            </View>
          </View>
          {small && <Text style={st.bigSub} maxFontSizeMultiplier={1.2}>{validatedText}</Text>}
        </View>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
          <View style={{ width: `${Math.round((data.validated / Math.max(1, data.total)) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: '#fff' }} />
        </View>

        {/* Ta place : une phrase pour toi seul, ce que tu as gagné ou ce qu'il te manque. */}
        {!!place && (
          <View style={st.place}>
            <Text style={{ color: '#fff', fontSize: 15, lineHeight: 21, fontFamily: F.extrabold }} maxFontSizeMultiplier={1.2}>{place.title}</Text>
            {!!place.sub && <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13, lineHeight: 18, fontFamily: F.regular, marginTop: 2 }} maxFontSizeMultiplier={1.2}>{place.sub}</Text>}
          </View>
        )}

        {/* À relancer : une rangée de visages avec leur bouton, en haut de la carte, qu'on voit sans rien déplier. */}
        {toNudge.length > 0 && (
          <View>
            <Text style={label} maxFontSizeMultiplier={1.2}>{t('circleWeek.secNudge')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, marginTop: 10 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
              {toNudge.map(r => {
                const done = nudged.has(r.id);
                return (
                  <View key={r.id} style={st.nudgeCard}>
                    <TouchableOpacity onPress={() => onOpenProfile(r.id)} activeOpacity={0.8} style={{ alignItems: 'center' }} accessibilityLabel={r.full_name}>
                      <Face r={r} me={me} size={50} />
                      <Text style={{ color: '#fff', fontSize: 13.5, fontFamily: F.bold, marginTop: 6, maxWidth: 84 }} numberOfLines={1} maxFontSizeMultiplier={1.15}>{firstName(r)}</Text>
                      <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11.5, fontFamily: F.regular, marginTop: 1 }} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                        {r.daysAgo !== null && r.daysAgo >= 2 ? t('circleWeek.daysShort', { n: r.daysAgo }) : tp('circleWeek.left', r.left)}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setNudgeFor(r)}
                      disabled={done}
                      activeOpacity={0.85}
                      accessibilityLabel={done ? t('rhythm.nudgedName', { name: r.full_name }) : t('rhythm.nudgeName', { name: r.full_name })}
                      style={[st.nudge, { marginLeft: 0, marginTop: 10, alignSelf: 'stretch' }, done && st.nudgeDone]}
                    >
                      <Text style={{ color: done ? 'rgba(255,255,255,0.6)' : '#000', fontSize: 12.5, fontFamily: F.extrabold }} maxFontSizeMultiplier={1.15}>{done ? t('rhythm.nudged') : t('rhythm.nudgeBtn')}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        )}

        {podium.length > 0 && <Podium rows={podium} me={me} onOpenProfile={onOpenProfile} />}
        {ranked.length > 3 && <Text style={label} maxFontSizeMultiplier={1.2}>{t('circleWeek.secRanking')}</Text>}
        {ranked.slice(3).map(row)}

        {quiet.length > 0 && <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.12)' }} />}
        {quiet.length > 0 && <Text style={label} maxFontSizeMultiplier={1.2}>{t('circleWeek.secZero')}</Text>}
        {(quiet.length <= 2 || open) && quiet.map(row)}
        {quiet.length > 2 && !open && (
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync().catch(() => {}); setOpen(true); track('circle_week_tab', { tab: 'waiting', by: 'unfold', waiting: quiet.length }, 'circle'); }}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 42 }}
          >
            <View style={{ flexDirection: 'row' }}>
              {quiet.slice(0, 3).map((r, i) => (
                <View key={r.id} style={[st.waitFace, i > 0 && { marginLeft: -12 }]}><Face r={r} me={me} size={30} /></View>
              ))}
            </View>
            <Text style={{ flex: 1, color: 'rgba(255,255,255,0.7)', fontSize: 14, fontFamily: F.semibold }} numberOfLines={1} maxFontSizeMultiplier={1.2}>{tp('circleWeek.notStarted', quiet.length)}</Text>
            <Ionicons name="chevron-down" size={18} color="rgba(255,255,255,0.5)" />
          </TouchableOpacity>
        )}
      </View>
      <NudgeSheet target={nudgeFor} onClose={() => setNudgeFor(null)} onSent={id => setNudged(prev => new Set(prev).add(id))} />
    </GlassCard>
  );
}

/** « 1er », « 2e » ; « 1st », « 2nd » ; « 1.º ». */
function ordinal(n: number) {
  const l = lang();
  if (l === 'fr') return n === 1 ? '1er' : `${n}e`;
  if (l === 'es') return `${n}.º`;
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${tail}`;
}

/** La phrase de ta place au classement au taux, et combien de séances il te faut pour passer devant le suivant. */
function placeLine(data: CircleWeek, ranked: WeekRow[]): { title: string; sub?: string } | null {
  const mine = data.rows.find(r => r.me);
  if (!mine || mine.quota <= 0) return null;
  const todayIdx = 7 - data.daysLeft;
  // Un jour ne compte qu'une fois : les jours qui restent, sans aujourd'hui si j'ai déjà posté.
  const daysOpen = data.daysLeft - (mine.posted[todayIdx] ? 1 : 0);
  const others = ranked.filter(r => !r.me);
  // Ma place si j'avais `done` séances : 1 + ceux qui me battent (à égalité, je ne passe pas devant).
  const rate = (r: { done: number; quota: number }) => r.done / Math.max(1, r.quota);
  const placeWith = (done: number) => 1 + others.filter(r => rate(r) > rate({ done, quota: mine.quota }) || (rate(r) === rate({ done, quota: mine.quota }) && r.done >= done)).length;
  if (mine.place === null) {
    return daysOpen > 0 ? { title: t('circleWeek.placeEnter', { rank: ordinal(placeWith(1)) }) } : null;
  }
  if (mine.place === 1) return { title: t('circleWeek.placeFirst') };
  const ahead = ranked[mine.place - 2];
  const name = ahead.full_name.split(' ')[0];
  let need = 0;
  for (let k = 1; k <= daysOpen; k++) if (placeWith(mine.done + k) < mine.place) { need = k; break; }
  return {
    title: t('circleWeek.placeDone', { rank: ordinal(mine.place) }),
    sub: need > 0 ? tp('circleWeek.placePass', need, { name }) : daysOpen > 0 ? t('circleWeek.placeFar', { name }) : undefined,
  };
}

/** Le podium des trois meilleurs taux de la semaine : 2e, 1er, 3e, comme une vraie marche. */
function Podium({ rows, me, onOpenProfile }: { rows: WeekRow[]; me: Me; onOpenProfile: (id: string) => void }) {
  const order = [rows[1], rows[0], rows[2]];
  const step = [40, 58, 28];
  const face = [52, 64, 52];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 6 }}>
      {order.map((r, i) => (
        <View key={r?.id ?? `vide-${i}`} style={{ flex: 1, alignItems: 'center' }}>
          {r ? (
            <TouchableOpacity onPress={() => onOpenProfile(r.id)} disabled={r.me} activeOpacity={0.8} style={{ alignItems: 'center' }}
              accessibilityLabel={`${r.place}, ${firstName(r)}, ${r.done} / ${r.quota}`}>
              <View>
                <Face r={r} me={me} size={face[i]} />
                {r.place === 1 && <Text style={st.crown} maxFontSizeMultiplier={1}>👑</Text>}
              </View>
              <Text style={{ color: '#fff', fontSize: 14, fontFamily: F.bold, marginTop: 6, maxWidth: 96 }} numberOfLines={1} maxFontSizeMultiplier={1.15}>{firstName(r)}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: F.semibold, marginTop: 1 }} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {tp('circleWeek.sessionsOf', r.done, { quota: r.quota })}
              </Text>
            </TouchableOpacity>
          ) : <View style={{ height: 52 }} />}
          <View style={[st.step, { height: step[i], marginTop: 8, opacity: r ? 1 : 0.35 }, i === 1 && { backgroundColor: 'rgba(255,255,255,0.22)' }]}>
            <Text style={{ color: '#fff', fontSize: i === 1 ? 22 : 17, fontFamily: F.black }} maxFontSizeMultiplier={1.1}>{i === 1 ? 1 : i === 0 ? 2 : 3}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, paddingLeft: 5, paddingRight: 12, minHeight: 36, borderRadius: 18, backgroundColor: '#1e1e1e', borderWidth: 1, borderColor: '#2a2a2a' },
  pillFace: { borderRadius: 14, borderWidth: 1.5, borderColor: '#fff' },
  title: { color: '#fff', fontSize: 30, lineHeight: 33, fontFamily: F.black, letterSpacing: -1.1, marginTop: 6 },
  titleSmall: { fontSize: 25, lineHeight: 28, letterSpacing: -0.9 },
  mine: { marginHorizontal: -16, marginVertical: -9, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: 'rgba(255,255,255,0.09)' },
  rank: { position: 'absolute', right: -5, bottom: -4, minWidth: 19, height: 19, paddingHorizontal: 3, borderRadius: 10, backgroundColor: '#fff', borderWidth: 2, borderColor: '#1d1d1f', alignItems: 'center', justifyContent: 'center' },
  rankText: { color: '#000', fontSize: 10.5, lineHeight: 13, fontFamily: F.black },
  waitFace: { borderRadius: 17, borderWidth: 2, borderColor: '#1d1d1f' },
  big: { color: '#fff', fontSize: 28, lineHeight: 30, fontFamily: F.black, letterSpacing: -0.8 },
  bigSub: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 18, fontFamily: F.regular, marginTop: 2 },
  note: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 19, fontFamily: F.regular, textAlign: 'center', marginTop: 16, marginHorizontal: 14 },
  // Le fondu du bas de l'en-tête : son noir s'éteint sur les derniers points.
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: FADE },
  // Le même fondu, retourné, au-dessus du bouton du dernier jour.
  fadeFoot: { position: 'absolute', left: 0, right: 0, top: 0, height: FADE },
  // Les deux onglets : du texte seul, même graisse pour les deux (rien ne bouge quand on change), seul le blanc change.
  tab: { height: 36, alignItems: 'center', justifyContent: 'center' },
  tabText: { color: 'rgba(255,255,255,0.5)', fontSize: 16, lineHeight: 20, fontFamily: F.bold, letterSpacing: -0.2 },
  tabTextOn: { color: '#fff' },
  place: { marginHorizontal: -16, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: 'rgba(255,255,255,0.09)' },
  nudgeCard: { width: 108, alignItems: 'center', paddingTop: 12, paddingBottom: 10, paddingHorizontal: 10, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.07)' },
  crown: { position: 'absolute', top: -14, alignSelf: 'center', fontSize: 18 },
  step: { alignSelf: 'stretch', borderTopLeftRadius: 12, borderTopRightRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  valid: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  // marginLeft auto : le bouton reste calé à droite même quand le texte gris est masqué (écran de 320 de large).
  nudge: { height: 30, marginLeft: 'auto', paddingHorizontal: 13, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  nudgeDone: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
});
