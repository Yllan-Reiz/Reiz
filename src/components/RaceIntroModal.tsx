import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { FEATURES } from '../lib/features';
import { changelogUnseen } from '../lib/changelog';
import { track } from '../lib/track';
import { F, s as st } from '../styles';
import { t } from '../i18n';

// La page « objectif course » (12/12/2026, idée de Yllan après la remarque de Soinic) : montrée UNE SEULE FOIS, à
// l'ouverture de l'app, aux membres qui courent déjà (un objectif en cours qui parle de course ou se compte en km).
// Le bouton ouvre la création d'objectif. Les autres membres ne la voient jamais.
// Retour arrière : FEATURES.raceIntro à false.

const RUN = /\b(cour(ir|se)|run(ning)?|footing|jogging|trail|semi|marathon|10\s?k)\b|\d+(?:[.,]\d+)?\s*km\b/i;

type Goal = { title: string; unit?: string | null; is_completed?: boolean | null };

/** Court-il déjà ? Un objectif en cours qui parle de course, ou qui se compte en km. */
export function isRunner(goals: Goal[]): boolean {
  return goals.some(g => !g.is_completed && (g.unit === 'km' || RUN.test(g.title || '')));
}

export function RaceIntroModal({ userId, goals, ready, blocked, onCreate, onOpenChange }: {
  userId: string | null;
  goals: Goal[];
  /** Les objectifs sont chargés (pas seulement le cache vide du démarrage). */
  ready: boolean;
  /** Une autre fenêtre est ouverte : la page attend son tour. */
  blocked: boolean;
  onCreate: () => void;
  /** La page est à l'écran : les autres fenêtres (notifications, question de la salle) attendent. */
  onOpenChange?: (open: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const [due, setDue] = useState(false);
  // Une fois affichée, la page reste : `blocked` ne compte qu'avant (audit du 16/12 : la demande de notifications
  // de l'ouverture, 3 s après, la faisait redescendre, et iOS pouvait ensuite refuser de la remontrer).
  const [shown, setShown] = useState(false);
  const visible = due && (shown || !blocked);
  useEffect(() => { if (visible) setShown(true); }, [visible]);
  useEffect(() => { onOpenChange?.(visible); }, [visible, onOpenChange]);
  const checked = useRef(false);
  const key = `reiz.raceIntro.${userId}`;

  useEffect(() => {
    if (!FEATURES.raceGoal || !FEATURES.raceIntro || !userId || !ready || checked.current) return;
    checked.current = true;
    if (!isRunner(goals)) return;
    let alive = true;
    (async () => {
      if (await AsyncStorage.getItem(key).catch(() => '1')) return;
      // La page des nouveautés passe d'abord : on ne montre pas deux pages d'affilée.
      if (await changelogUnseen()) return;
      setTimeout(() => { if (alive) setDue(true); }, 1200);
    })().catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, ready]);

  const finish = (create: boolean) => {
    Haptics.selectionAsync().catch(() => {});
    setDue(false);
    AsyncStorage.setItem(key, '1').catch(() => {});
    track('race_intro', { action: create ? 'create' : 'later' });
    if (create) setTimeout(onCreate, 450);
  };

  const points = [
    { title: t('raceIntro.p1Title'), text: t('raceIntro.p1Text') },
    { title: t('raceIntro.p2Title'), text: t('raceIntro.p2Text') },
    { title: t('raceIntro.p3Title'), text: t('raceIntro.p3Text') },
  ];

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => finish(false)}>
      <View style={{ flex: 1, backgroundColor: '#0a0a0a' }}>
        <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 32, paddingBottom: 200 }} showsVerticalScrollIndicator={false}>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, fontFamily: F.bold, letterSpacing: 1.5 }}>{t('raceIntro.label')}</Text>
          <Text style={{ color: '#fff', fontSize: 34, lineHeight: 37, fontFamily: F.black, letterSpacing: -1.1, marginTop: 8 }}>{t('raceIntro.title')}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 15, lineHeight: 22, fontFamily: F.regular, marginTop: 10 }}>{t('raceIntro.subtitle')}</Text>

          <View style={{ marginTop: 28, gap: 22 }}>
            {points.map(p => (
              <View key={p.title} style={{ flexDirection: 'row', gap: 14 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff', marginTop: 9 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#fff', fontSize: 17, fontFamily: F.bold, letterSpacing: -0.2 }}>{p.title}</Text>
                  <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, lineHeight: 21, fontFamily: F.regular, marginTop: 3 }}>{p.text}</Text>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>

        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} pointerEvents="box-none">
          <LinearGradient colors={['rgba(10,10,10,0)', '#0a0a0a']} style={{ height: 28 }} pointerEvents="none" />
          <View style={{ paddingHorizontal: 24, paddingTop: 4, paddingBottom: insets.bottom + 10, backgroundColor: '#0a0a0a' }}>
            <TouchableOpacity onPress={() => finish(true)} activeOpacity={0.85} style={st.btn}>
              <Text style={st.btnText}>{t('raceIntro.cta')}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => finish(false)} activeOpacity={0.7} style={{ alignItems: 'center', paddingVertical: 14 }} hitSlop={6}>
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 15, fontFamily: F.bold }}>{t('raceIntro.later')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
