import { useEffect, useRef, useState } from 'react';
import { cacheGet, cacheSet, memoGet, memoSet } from '../lib/cache';
import { View, Text, TouchableOpacity, StyleSheet, Alert, Linking, Modal, Pressable, Animated, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { GlassCard } from './GlassSurface';
import { supabase } from '../lib/supabase';
import {
  loadRdv, setSlot, shouldAskSlot, pauseSlotAsk, slotLabel, clockLabel, daysLabel, SLOTS, GYM_SUPPORTED,
  shouldAskGym, gymAsked, rememberGymHere, forgetGym, loadGym, hasAlways, type Slot, type RdvState, type GymResult,
} from '../lib/rendezVous';
import { F } from '../styles';
import { t } from '../i18n';
import { track } from '../lib/track';
import { changelogUnseen } from '../lib/changelog';

// Le rendez-vous (11/12/2026, phase 55), ce qu'on en voit : deux petites cartes du fil et la page de Réglages.
// Même gabarit que la carte du défi des promos (PromoChallenge.tsx) : verre, libellé en capitales, titre Inter Black
// serré, blanc pour seul accent, pas d'émoji. Les règles et le stockage : lib/rendezVous.ts.

const label = { color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 } as const;

/** Après un choix ou une réponse : la conséquence se dit, sans fenêtre. */
function Done({ text }: { text: string }) {
  return <Text style={st.sub} maxFontSizeMultiplier={1.2}>{text}</Text>;
}

/** Carte du fil « Tu t'entraînes plutôt… » : pour ceux dont les heures bougent trop, une fois (puis 14 jours de pause). */
// La carte se souvient si elle était affichée (mémoire de l'app, puis téléphone) : au retour sur le fil,
// elle est là tout de suite au lieu d'arriver après les posts et de les pousser vers le bas.
const SLOT_SHOWN = 'rdvSlotShown';
export function RdvSlotCard({ reloadKey }: { reloadKey?: number }) {
  const [show, setShowRaw] = useState(() => memoGet<boolean>(SLOT_SHOWN) ?? false);
  const [done, setDone] = useState(false);
  const setShow = (v: boolean) => { memoSet(SLOT_SHOWN, v); cacheSet(SLOT_SHOWN, v); setShowRaw(v); };
  useEffect(() => {
    let alive = true;
    if (memoGet<boolean>(SLOT_SHOWN) == null) cacheGet<boolean>(SLOT_SHOWN, 7 * 24 * 3600 * 1000).then(v => { if (alive && v != null && memoGet(SLOT_SHOWN) == null) setShowRaw(v); });
    loadRdv().then(shouldAskSlot).then(ok => { if (alive && !done) setShow(ok); }).catch(() => {});
    return () => { alive = false; };
  }, [reloadKey]);
  if (!show) return null;

  const choose = async (slot: Slot) => {
    Haptics.selectionAsync().catch(() => {});
    setDone(true);
    track('rdv_slot', { slot, from: 'feed' }, 'feed');
    if (!(await setSlot(slot))) { setDone(false); Alert.alert(t('common.error'), t('rendezVous.gymError')); return; }
    pauseSlotAsk();
    setTimeout(() => setShow(false), 2500);
  };
  const later = () => { track('rdv_slot', { slot: 'later', from: 'feed' }, 'feed'); pauseSlotAsk(); setShow(false); };

  return (
    <View style={{ marginBottom: 14 }}>
      <GlassCard radius={28}>
        <View style={{ padding: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[label, { flex: 1 }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{t('rendezVous.label')}</Text>
            {!done && (
              <TouchableOpacity onPress={later} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel={t('rendezVous.later')}>
                <Ionicons name="close" size={18} color="rgba(255,255,255,0.5)" />
              </TouchableOpacity>
            )}
          </View>
          <Text style={st.title} maxFontSizeMultiplier={1.15}>{t('rendezVous.slotTitle')}</Text>
          {done ? <Done text={t('rendezVous.slotDone')} /> : (
            <>
              <Text style={st.sub} maxFontSizeMultiplier={1.2}>{t('rendezVous.slotSub')}</Text>
              <View style={st.pills}>
                {SLOTS.map(s => (
                  <TouchableOpacity key={s} onPress={() => choose(s)} activeOpacity={0.8} style={st.pill} accessibilityRole="button" accessibilityLabel={slotLabel(s)}>
                    <Text style={st.pillText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>{slotLabel(s)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}
        </View>
      </GlassCard>
    </View>
  );
}

/** Ce que dit l'app après « Retenir ma salle » quand il manque quelque chose. */
function gymAlert(r: GymResult) {
  if (r === 'need_always') Alert.alert(t('rendezVous.gymAlwaysTitle'), t('rendezVous.gymAlwaysText'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('rendezVous.openSettings'), onPress: () => Linking.openSettings().catch(() => {}) },
  ]);
  else if (r === 'denied') Alert.alert(t('rendezVous.gymDeniedTitle'), t('rendezVous.gymDeniedText'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('rendezVous.openSettings'), onPress: () => Linking.openSettings().catch(() => {}) },
  ]);
  else if (r === 'error') Alert.alert(t('common.error'), t('rendezVous.gymError'));
}

/** Carte du fil « Tu es à ta salle là ? » : iPhone, dans les 45 minutes après un post, une fois par jour, 3 fois en tout. */
export function GymAskCard({ userId, reloadKey }: { userId: string; reloadKey?: number }) {
  const [show, setShow] = useState(false);
  const [state, setState] = useState<'ask' | 'busy' | 'saved'>('ask');
  useEffect(() => {
    if (!GYM_SUPPORTED || state !== 'ask') return;
    let alive = true;
    (async () => {
      const { data } = await supabase.from('updates').select('created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle();
      const ok = await shouldAskGym((await loadRdv()).ready, (data as any)?.created_at ?? null);
      if (alive) setShow(ok);
    })().catch(() => {});
    return () => { alive = false; };
  }, [userId, reloadKey]);
  if (!show) return null;

  const yes = async () => {
    Haptics.selectionAsync().catch(() => {});
    setState('busy');
    const r = await rememberGymHere();
    track('rdv_gym', { answer: 'yes', result: r }, 'feed');
    if (r === 'ok' || r === 'need_always') { setState('saved'); setTimeout(() => setShow(false), 4000); }
    else setState('ask');
    gymAlert(r);
  };
  const no = () => { track('rdv_gym', { answer: 'no' }, 'feed'); gymAsked(); setShow(false); };

  return (
    <View style={{ marginBottom: 14 }}>
      <GlassCard radius={28}>
        <View style={{ padding: 18 }}>
          <Text style={label} numberOfLines={1} maxFontSizeMultiplier={1.2}>{t('rendezVous.gymLabel')}</Text>
          <Text style={st.title} maxFontSizeMultiplier={1.15}>{t('rendezVous.gymTitle')}</Text>
          {state === 'saved' ? <Done text={t('rendezVous.gymSaved')} /> : (
            <>
              <Text style={st.sub} maxFontSizeMultiplier={1.2}>{t('rendezVous.gymSub')}</Text>
              <View style={[st.pills, { marginTop: 16 }]}>
                <TouchableOpacity onPress={yes} disabled={state === 'busy'} activeOpacity={0.85} style={[st.pill, st.pillOn, state === 'busy' && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={t('rendezVous.gymYes')}>
                  <Text style={[st.pillText, { color: '#000' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>{t('rendezVous.gymYes')}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={no} disabled={state === 'busy'} activeOpacity={0.8} style={st.pill} accessibilityRole="button" accessibilityLabel={t('rendezVous.gymNo')}>
                  <Text style={st.pillText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>{t('rendezVous.gymNo')}</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </GlassCard>
    </View>
  );
}

/** « Tu es à ta salle là ? » en fenêtre au milieu de l'écran (15/12/2026, FEATURES.gymAskPopup) : mêmes règles que la
 *  carte (iPhone, 45 minutes après un post, une fois par jour, 3 fois en tout). Elle attend que rien d'autre ne soit
 *  ouvert (`blocked`) et prévient Main quand elle est à l'écran, pour que la demande de notifications ne passe pas
 *  par-dessus. Toucher à côté vaut « Pas ici ». */
export function GymAskModal({ userId, reloadKey, blocked, onOpenChange }: { userId: string; reloadKey?: number; blocked: boolean; onOpenChange?: (open: boolean) => void }) {
  const [eligible, setEligible] = useState(false);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'ask' | 'busy' | 'saved'>('ask');
  const scale = useRef(new Animated.Value(0.94)).current;

  useEffect(() => {
    if (!GYM_SUPPORTED || open || state !== 'ask') return;
    let alive = true;
    (async () => {
      const { data } = await supabase.from('updates').select('created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle();
      const ok = await shouldAskGym((await loadRdv()).ready, (data as any)?.created_at ?? null);
      if (alive) setEligible(ok);
    })().catch(() => {});
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, reloadKey]);

  // Un court temps une fois le fil affiché (la demande de notifications d'après-post a le temps de se décider).
  useEffect(() => {
    if (!eligible || blocked || open) return;
    let alive = true;
    const id = setTimeout(() => {
      // La page « Quoi de neuf » (après une mise à jour) est peut-être ouverte : iOS refuse une 2e fenêtre, et l'app
      // croyait la question affichée (audit du 16/12). Elle attend alors un prochain retour sur le fil.
      changelogUnseen().catch(() => false).then(unseen => {
        if (!alive || unseen) return;
        setOpen(true);
        track('rdv_gym', { answer: 'view', from: 'popup' }, 'feed');
      });
    }, 2500);
    return () => { alive = false; clearTimeout(id); };
  }, [eligible, blocked, open]);

  useEffect(() => {
    onOpenChange?.(open);
    if (open) { scale.setValue(0.94); Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 4 }).start(); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => { setOpen(false); setEligible(false); };
  const yes = async () => {
    Haptics.selectionAsync().catch(() => {});
    setState('busy');
    const r = await rememberGymHere();
    track('rdv_gym', { answer: 'yes', result: r, from: 'popup' }, 'feed');
    if (r === 'ok' || r === 'need_always') {
      setState('saved');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setTimeout(close, 2800);
    } else setState('ask');
    // L'alerte iOS ne s'affiche pas par-dessus une fenêtre ouverte : elle attend que la nôtre soit fermée.
    if (r === 'need_always') setTimeout(() => gymAlert(r), 3200);
    else if (r !== 'ok') { close(); setTimeout(() => gymAlert(r), 400); }
  };
  const no = () => {
    if (state === 'busy') return;
    if (state === 'ask') { track('rdv_gym', { answer: 'no', from: 'popup' }, 'feed'); gymAsked(); }
    close();
  };

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={no}>
      <Pressable style={pop.backdrop} onPress={no} accessibilityLabel={t('rendezVous.gymNo')}>
        <Animated.View style={[pop.card, { transform: [{ scale }] }]}>
          <Pressable onPress={() => {}}>
            <View style={pop.icon}>
              <Ionicons name="location" size={26} color="#000" />
            </View>
            <Text style={pop.title} maxFontSizeMultiplier={1.2}>{t('rendezVous.gymTitle')}</Text>
            {state === 'saved' ? (
              <Text style={pop.sub} maxFontSizeMultiplier={1.3}>{t('rendezVous.gymSaved')}</Text>
            ) : (
              <>
                <Text style={pop.sub} maxFontSizeMultiplier={1.3}>{t('rendezVous.gymSub')}</Text>
                <TouchableOpacity onPress={yes} disabled={state === 'busy'} activeOpacity={0.85} style={[pop.primary, state === 'busy' && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={t('rendezVous.gymYes')}>
                  {state === 'busy' ? <ActivityIndicator color="#000" /> : <Text style={pop.primaryText} maxFontSizeMultiplier={1.2}>{t('rendezVous.gymYes')}</Text>}
                </TouchableOpacity>
                <TouchableOpacity onPress={no} disabled={state === 'busy'} style={pop.secondary} accessibilityRole="button" accessibilityLabel={t('rendezVous.gymNo')}>
                  <Text style={pop.secondaryText} maxFontSizeMultiplier={1.2}>{t('rendezVous.gymNo')}</Text>
                </TouchableOpacity>
              </>
            )}
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const pop = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  card: { width: '100%', maxWidth: 380, backgroundColor: '#141414', borderRadius: 32, padding: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  icon: { width: 52, height: 52, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontSize: 26, lineHeight: 30, fontFamily: F.black, letterSpacing: -0.8, marginTop: 18 },
  sub: { color: 'rgba(255,255,255,0.65)', fontSize: 15, lineHeight: 22, fontFamily: F.regular, marginTop: 8 },
  primary: { backgroundColor: '#fff', borderRadius: 27, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  primaryText: { color: '#000', fontSize: 17, fontFamily: F.extrabold },
  secondary: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  secondaryText: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontFamily: F.semibold },
});

/** La ligne de Réglages : rien tant que la phase 55 n'est pas en place. */
export function useRdv(visible: boolean) {
  const [state, setState] = useState<RdvState | null>(null);
  useEffect(() => { if (visible) loadRdv().then(setState).catch(() => {}); }, [visible]);
  return [state, () => loadRdv().then(setState).catch(() => {})] as const;
}

/** La page « Ton rendez-vous » de Réglages : ce que Reiz a compris, le créneau, la salle. */
export function RendezVousPanel({ state, onChanged }: { state: RdvState | null; onChanged: () => void }) {
  const p = state?.profile ?? null;
  const [slot, setSlotState] = useState<Slot | null>(p?.slot ?? null);
  const [gym, setGym] = useState<boolean | null>(null);
  const [always, setAlways] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSlotState(p?.slot ?? null); }, [p?.slot]);
  const readGym = () => Promise.all([loadGym(), hasAlways()]).then(([g, a]) => { setGym(!!g); setAlways(a); }).catch(() => {});
  useEffect(() => { if (GYM_SUPPORTED) readGym(); }, []);

  const known = p?.minutes != null && p.sure !== null;
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const summary = !known ? t('rendezVous.learning')
    : `${p!.days?.length ? cap(t('rendezVous.summaryDays', { days: daysLabel(p!.days) })) : t('rendezVous.summaryGap')} ${p!.slot ? t('rendezVous.fromSlot', { slot: slotLabel(p!.slot).toLowerCase() }) : t('rendezVous.learned')}`;

  const pick = async (s: Slot | null) => {
    if (s === slot) return;
    Haptics.selectionAsync().catch(() => {});
    const before = slot;
    setSlotState(s);
    track('rdv_slot', { slot: s ?? 'auto', from: 'settings' }, 'settings');
    if (!(await setSlot(s))) { setSlotState(before); Alert.alert(t('common.error'), t('rendezVous.gymError')); return; }
    onChanged();
  };
  const addGym = async () => {
    setBusy(true);
    const r = await rememberGymHere();
    setBusy(false);
    track('rdv_gym', { answer: 'yes', result: r, from: 'settings' }, 'settings');
    await readGym();
    gymAlert(r);
  };
  const removeGym = () => Alert.alert(t('rendezVous.gymForgetTitle'), t('rendezVous.gymForgetText'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('rendezVous.gymForget'), style: 'destructive', onPress: async () => { await forgetGym(); track('rdv_gym', { answer: 'forget' }, 'settings'); readGym(); } },
  ]);

  return (
    <View style={{ paddingHorizontal: 16, paddingBottom: 40 }}>
      <Text style={st.intro}>{t('rendezVous.intro')}</Text>

      <Text style={st.section}>{t('rendezVous.now')}</Text>
      <View style={st.box}>
        <Text style={st.boxTitle} maxFontSizeMultiplier={1.2}>{known ? t('rendezVous.rowTime', { time: clockLabel(p!.minutes!) }) : t('rendezVous.rowLearning')}</Text>
        <Text style={st.boxText} maxFontSizeMultiplier={1.3}>{summary}</Text>
      </View>

      <Text style={st.section}>{t('rendezVous.slotSection')}</Text>
      <View style={st.box0}>
        {[...SLOTS, null].map((s, i) => {
          const on = slot === s;
          return (
            <TouchableOpacity key={s ?? 'auto'} onPress={() => pick(s)} activeOpacity={0.6} style={[st.row, i < SLOTS.length && st.rowBorder]} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={st.rowLabel} numberOfLines={1}>{s ? slotLabel(s) : t('rendezVous.auto')}</Text>
              <View style={{ flex: 1 }} />
              {on && <Ionicons name="checkmark" size={20} color="#fff" />}
            </TouchableOpacity>
          );
        })}
      </View>

      {GYM_SUPPORTED && gym !== null && (
        <>
          <Text style={st.section}>{t('rendezVous.gymSection')}</Text>
          <View style={st.box0}>
            {gym ? (
              <>
                <View style={[st.row, st.rowBorder]}>
                  <Ionicons name="location-outline" size={20} color="#bbb" />
                  <Text style={st.rowLabel} numberOfLines={1}>{t('rendezVous.gymKept')}</Text>
                </View>
                {!always && (
                  <TouchableOpacity onPress={() => Linking.openSettings().catch(() => {})} activeOpacity={0.6} style={[st.row, st.rowBorder]} accessibilityRole="button">
                    <Ionicons name="alert-circle-outline" size={20} color="#bbb" />
                    <Text style={[st.rowLabel, { fontFamily: F.regular, fontSize: 13, color: 'rgba(255,255,255,0.75)' }]}>{t('rendezVous.gymNeedAlways')}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={removeGym} activeOpacity={0.6} style={st.row} accessibilityRole="button">
                  <Ionicons name="trash-outline" size={20} color="#ff453a" />
                  <Text style={[st.rowLabel, { color: '#ff453a' }]} numberOfLines={1}>{t('rendezVous.gymForget')}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity onPress={addGym} disabled={busy} activeOpacity={0.6} style={[st.row, busy && { opacity: 0.5 }]} accessibilityRole="button">
                <Ionicons name="location-outline" size={20} color="#bbb" />
                <Text style={st.rowLabel} numberOfLines={1}>{t('rendezVous.gymAdd')}</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text style={st.hint}>{t('rendezVous.gymHint')}</Text>
        </>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  title: { color: '#fff', fontSize: 24, lineHeight: 28, fontFamily: F.black, letterSpacing: -0.6, marginTop: 10 },
  sub: { color: 'rgba(255,255,255,0.75)', fontSize: 14, lineHeight: 21, fontFamily: F.regular, marginTop: 6 },
  pills: { flexDirection: 'row', gap: 8, marginTop: 14 },
  pill: { flex: 1, minHeight: 44, borderRadius: 22, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  pillOn: { backgroundColor: '#fff', borderColor: '#fff' },
  pillText: { color: '#fff', fontSize: 14, fontFamily: F.bold },
  // Réglages : mêmes mesures que SettingsScreen (sections, cartes, lignes).
  intro: { color: 'rgba(255,255,255,0.75)', fontSize: 15, fontFamily: F.regular, lineHeight: 23, marginTop: 8 },
  section: { fontSize: 11, color: '#8a8a8a', fontFamily: F.bold, letterSpacing: 1.5, marginTop: 24, marginBottom: 8 },
  box: { backgroundColor: '#111', borderRadius: 18, borderWidth: 1, borderColor: '#1c1c1c', padding: 16 },
  box0: { backgroundColor: '#111', borderRadius: 18, borderWidth: 1, borderColor: '#1c1c1c', overflow: 'hidden' },
  boxTitle: { color: '#fff', fontSize: 28, lineHeight: 32, fontFamily: F.black, letterSpacing: -0.8 },
  boxText: { color: 'rgba(255,255,255,0.75)', fontSize: 14, lineHeight: 21, fontFamily: F.regular, marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 52 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: '#1c1c1c' },
  rowLabel: { color: '#fff', fontSize: 15, fontFamily: F.semibold, flexShrink: 1 },
  hint: { color: '#8a8a8a', fontSize: 12, fontFamily: F.regular, lineHeight: 18, marginTop: 8 },
});
