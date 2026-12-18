import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Animated, Easing, Image, Pressable, Platform, useWindowDimensions, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { GlassSurface } from './GlassSurface';
import { currentUser } from '../lib/supabase';
import { changelogUnseen } from '../lib/changelog';
import { FEATURES } from '../lib/features';
import { track } from '../lib/track';
import { F, s as st } from '../styles';
import { t } from '../i18n';

// Fenêtre « Ton cercle, partout » (18/12/2026, demande de Yllan d'après la fenêtre Snapchat+) : une feuille en verre
// qui monte du bas, trois écrans en éventail (widget flamme, onglet Cercle, widget semaine), titre, texte, un bouton
// blanc et « Plus tard ». Une seule fois par téléphone.
//
// Seulement sur iPhone (Cercle et widgets sont coupés sur Android) et seulement à partir de la version installée
// 1.9.1 : en 1.9.0, les widgets s'affichent vides (police refusée par iOS, corrigé dans le build 1.9.1). Une mise
// à jour à distance ne change pas la version installée, donc les 1.9.0 ne la voient pas avant d'avoir la 1.9.1.
//
// Les écrans sont dessinés en code, avec des prénoms inventés : jamais de captures de vrais membres (dépôt public).
// Retour arrière : FEATURES.newsCircleWidgets à false.

const KEY = 'reiz.news.circleWidgets';
const MIN_VERSION = [1, 9, 1];

function nativeVersionOk(): boolean {
  try {
    const v: string | null = require('expo-application').nativeApplicationVersion;
    if (!v) return false;
    const p = v.split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((p[i] ?? 0) !== MIN_VERSION[i]) return (p[i] ?? 0) > MIN_VERSION[i];
    }
    return true;
  } catch {
    return false;
  }
}

export function CircleWidgetsNews({ onOpenCircle }: { onOpenCircle: () => void }) {
  const insets = useSafeAreaInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const [visible, setVisible] = useState(false);
  const closing = useRef(false);

  // L'entrée : le voile, la feuille, puis les trois écrans qui s'ouvrent en éventail, puis les jauges.
  const veil = useRef(new Animated.Value(0)).current;
  const sheet = useRef(new Animated.Value(0)).current;
  const fan = useRef(new Animated.Value(0)).current;
  const fill = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!FEATURES.newsCircleWidgets || Platform.OS !== 'ios' || !nativeVersionOk()) return;
    let alive = true;
    (async () => {
      if (await AsyncStorage.getItem(KEY).catch(() => '1')) return;
      const user = await currentUser();
      if (!user) return;
      // Compte de moins de 2 jours : il découvre tout en même temps (accueil), la fenêtre attend.
      const createdAt = user.created_at ? new Date(user.created_at).getTime() : 0;
      if (Date.now() - createdAt < 2 * 24 * 3600 * 1000) return;
      // La page des nouveautés passe d'abord : jamais deux fenêtres d'affilée.
      if (await changelogUnseen()) return;
      setTimeout(() => { if (alive) setVisible(true); }, 1400);
    })().catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!visible) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    track('news_circle_widgets', { action: 'shown' });
    Animated.parallel([
      Animated.timing(veil, { toValue: 1, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(sheet, { toValue: 1, stiffness: 260, damping: 30, mass: 1, useNativeDriver: true }),
      Animated.sequence([
        Animated.delay(180),
        Animated.spring(fan, { toValue: 1, stiffness: 170, damping: 17, mass: 1, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.delay(620),
        Animated.timing(fill, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]).start();
  }, [visible, veil, sheet, fan, fill]);

  const close = (action: 'circle' | 'later') => {
    if (closing.current) return;
    closing.current = true;
    Haptics.selectionAsync().catch(() => {});
    AsyncStorage.setItem(KEY, '1').catch(() => {});
    track('news_circle_widgets', { action });
    Animated.parallel([
      Animated.timing(veil, { toValue: 0, duration: 220, useNativeDriver: true }),
      Animated.timing(sheet, { toValue: 0, duration: 240, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]).start(() => {
      setVisible(false);
      if (action === 'circle') onOpenCircle();
    });
  };

  if (!visible) return null;

  const sheetW = Math.min(screenW, 520);
  const inner = sheetW - 44;
  // Les trois écrans : le Cercle au centre, plus grand ; les deux widgets carrés de part et d'autre.
  // Petit écran (hauteur) : l'illustration rétrécit pour que le texte et les boutons tiennent sans défiler.
  const cardW = Math.round(Math.min(inner * 0.46, 200, (screenH * 0.26) / 1.32));
  const cardH = Math.round(cardW * 1.32);
  const widgetW = Math.round(Math.min(inner * 0.36, 146, cardW * 0.8));
  // Les widgets dépassent nettement de l'écran central : on lit leur chiffre.
  const spread = Math.round(cardW / 2 + widgetW / 2 - widgetW * 0.2);

  const sheetY = sheet.interpolate({ inputRange: [0, 1], outputRange: [600, 0] });
  const side = (dir: -1 | 1) => ({
    opacity: fan.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateX: fan.interpolate({ inputRange: [0, 1], outputRange: [0, dir * spread] }) },
      { translateY: fan.interpolate({ inputRange: [0, 1], outputRange: [40, 18] }) },
      { rotate: fan.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${dir * 9}deg`] }) },
      { scale: fan.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) },
    ],
  });
  const center = {
    opacity: fan.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateY: fan.interpolate({ inputRange: [0, 1], outputRange: [46, 0] }) },
      { scale: fan.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
    ],
  };

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={() => close('later')}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)', opacity: veil }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => close('later')} accessibilityLabel={t('newsCircle.later')} />
      </Animated.View>

      <Animated.View
        style={{ position: 'absolute', bottom: 0, alignSelf: 'center', width: sheetW, transform: [{ translateY: sheetY }] }}
        accessibilityViewIsModal
      >
        <GlassSurface radius={36} tintColor="rgba(14,14,16,0.72)" style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}>
          <View style={{ paddingHorizontal: 22, paddingTop: 10, paddingBottom: insets.bottom + 14 }}>
            <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.28)' }} />

            {/* Les trois écrans en éventail. */}
            <View style={{ height: cardH + 34, marginTop: 18, alignItems: 'center', justifyContent: 'flex-start' }} accessible={false} importantForAccessibility="no-hide-descendants">
              <Animated.View style={[{ position: 'absolute', top: 26 }, side(-1)]}>
                <FlameWidget w={widgetW} fill={fill} />
              </Animated.View>
              <Animated.View style={[{ position: 'absolute', top: 26 }, side(1)]}>
                <WeekWidget w={widgetW} fill={fill} />
              </Animated.View>
              <Animated.View style={[{ position: 'absolute', top: 0 }, center]}>
                <CircleCard w={cardW} h={cardH} fill={fill} />
              </Animated.View>
            </View>

            <Text style={{ color: '#fff', fontSize: 30, lineHeight: 33, fontFamily: F.black, letterSpacing: -1.1, textAlign: 'center', marginTop: 8 }} accessibilityRole="header">
              {t('newsCircle.title')}
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 15, lineHeight: 22, fontFamily: F.regular, textAlign: 'center', marginTop: 10 }}>
              {t('newsCircle.text')}
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.45)', fontSize: 13, lineHeight: 19, fontFamily: F.semibold, textAlign: 'center', marginTop: 10 }}>
              {t('newsCircle.howTo')}
            </Text>

            <TouchableOpacity onPress={() => close('circle')} activeOpacity={0.85} style={[st.btn, { marginTop: 22 }]} accessibilityRole="button">
              <Text style={st.btnText}>{t('newsCircle.cta')}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => close('later')} activeOpacity={0.7} style={{ alignItems: 'center', paddingVertical: 14 }} hitSlop={6} accessibilityRole="button">
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 15, fontFamily: F.bold }}>{t('newsCircle.later')}</Text>
            </TouchableOpacity>
          </View>
        </GlassSurface>
      </Animated.View>
    </Modal>
  );
}

// --- Les écrans dessinés (DA de l'appli : Noir Encre, blanc seul accent, Inter Black serré) ---

const ink = '#0a0a0a';
const track_ = '#222';

function Label({ children }: { children: string }) {
  return <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 8, fontFamily: F.bold, letterSpacing: 1.2 }} numberOfLines={1}>{children}</Text>;
}

function Head({ label }: { label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Label>{label}</Label>
      <Text style={{ color: '#fff', fontSize: 10, fontFamily: F.black, letterSpacing: -0.3 }}>Reiz.</Text>
    </View>
  );
}

/** La jauge de l'app (piste #222, blanc), qui se remplit jusqu'à `to` avec l'entrée. */
function Gauge({ fill, to, w, h = 6 }: { fill: Animated.Value; to: number; w: number; h?: number }) {
  const scaleX = fill.interpolate({ inputRange: [0, 1], outputRange: [0.02, to] });
  return (
    <View style={{ width: w, height: h, borderRadius: h / 2, backgroundColor: track_, overflow: 'hidden' }}>
      {/* Remplissage par mise à l'échelle depuis la gauche : on décale de la moitié avant et après. */}
      <Animated.View style={{
        width: w, height: h, borderRadius: h / 2, backgroundColor: '#fff',
        transform: [{ translateX: -w / 2 }, { scaleX }, { translateX: w / 2 }],
      }} />
    </View>
  );
}

function Widget({ w, children }: { w: number; children: React.ReactNode }) {
  return (
    <View style={{
      width: w, height: w, borderRadius: w * 0.22, backgroundColor: ink, padding: w * 0.1, overflow: 'hidden',
      borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.16)',
      shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: 10 },
    }}>
      {children}
    </View>
  );
}

function FlameWidget({ w, fill }: { w: number; fill: Animated.Value }) {
  const inner = w - w * 0.2;
  return (
    <Widget w={w}>
      <Head label={t('newsCircle.flame')} />
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <View style={{ width: w * 0.3, height: w * 0.3, alignItems: 'center', justifyContent: 'center' }}>
          {/* La flamme qui éclaire le noir autour d'elle, comme dans le widget : elle-même, floutée et agrandie. */}
          <Image source={require('../../assets/flammes/flamme-3.png')} blurRadius={14} style={{ position: 'absolute', width: w * 0.5, height: w * 0.5, opacity: 0.75 }} resizeMode="contain" />
          <Image source={require('../../assets/flammes/flamme-3.png')} style={{ width: w * 0.3, height: w * 0.3 }} resizeMode="contain" />
        </View>
        <Text style={{ color: '#fff', fontSize: w * 0.27, fontFamily: F.black, letterSpacing: -1.2 }}>23</Text>
      </View>
      <Gauge fill={fill} to={0.8} w={inner} h={5} />
      <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 8, fontFamily: F.semibold, marginTop: 5 }} numberOfLines={1}>{t('newsCircle.flameLine')}</Text>
    </Widget>
  );
}

function WeekWidget({ w, fill }: { w: number; fill: Animated.Value }) {
  const days = t('newsCircle.days').split('');
  const done = new Set([0, 2, 3]);
  const today = 4;
  const dot = Math.floor((w - w * 0.2) / 7) - 2;
  return (
    <Widget w={w}>
      <Head label={t('newsCircle.week')} />
      {/* Chiffre à droite : à gauche, l'écran central le recouvre. */}
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end', gap: 3 }}>
          <Text style={{ color: '#fff', fontSize: w * 0.27, fontFamily: F.black, letterSpacing: -1.2 }}>3</Text>
          <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: w * 0.13, fontFamily: F.black }}>/ 4</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {days.map((d, i) => (
          <Animated.View key={i} style={{
            width: dot, height: dot, borderRadius: dot / 2, alignItems: 'center', justifyContent: 'center',
            backgroundColor: done.has(i) ? '#fff' : 'transparent',
            borderWidth: i === today ? 1.2 : 0, borderColor: '#fff',
            opacity: done.has(i) ? fill.interpolate({ inputRange: [0, 0.3 + i * 0.1, 1], outputRange: [0.25, 1, 1], extrapolate: 'clamp' }) : 1,
          }}>
            <Text style={{ color: done.has(i) ? ink : 'rgba(255,255,255,0.5)', fontSize: Math.max(6, dot * 0.5), fontFamily: F.extrabold }}>{d}</Text>
          </Animated.View>
        ))}
      </View>
    </Widget>
  );
}

/** L'onglet Cercle en réduction : la semaine du cercle, sa jauge et le podium. Prénoms inventés. */
function CircleCard({ w, h, fill }: { w: number; h: number; fill: Animated.Value }) {
  const pad = w * 0.08;
  const inner = w - pad * 2;
  const podium = [
    { name: 'Léa', pts: 98, rank: 2, hh: 0.2 },
    { name: 'Sam', pts: 105, rank: 1, hh: 0.27 },
    { name: 'Nina', pts: 96, rank: 3, hh: 0.15 },
  ];
  const av = w * 0.17;
  return (
    <View style={{
      width: w, height: h, borderRadius: w * 0.13, backgroundColor: ink, padding: pad, overflow: 'hidden',
      borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.18)',
      shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 24, shadowOffset: { width: 0, height: 14 },
    }}>
      <Label>{t('newsCircle.cardLabel')}</Label>
      <Text style={{ color: '#fff', fontSize: w * 0.12, fontFamily: F.black, letterSpacing: -0.8, marginTop: 2 }} numberOfLines={1}>{t('newsCircle.cardTitle')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3, marginTop: h * 0.04 }}>
        <Text style={{ color: '#fff', fontSize: w * 0.11, fontFamily: F.black, letterSpacing: -0.6 }}>6</Text>
        <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: w * 0.11, fontFamily: F.black, letterSpacing: -0.6 }}>/ 9</Text>
      </View>
      <View style={{ marginTop: 6 }}><Gauge fill={fill} to={0.67} w={inner} /></View>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginTop: 8 }}>
        {podium.map(p => (
          <View key={p.name} style={{ flex: 1, alignItems: 'center' }}>
            <View style={{ width: av, height: av, borderRadius: av / 2, backgroundColor: '#1e1e1e', borderWidth: 1, borderColor: p.rank === 1 ? '#fff' : 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: av * 0.42, fontFamily: F.extrabold }}>{p.name[0]}</Text>
            </View>
            <Text style={{ color: '#fff', fontSize: 8, fontFamily: F.extrabold, marginTop: 3 }} numberOfLines={1}>{p.name}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 7, fontFamily: F.semibold }} numberOfLines={1}>{p.pts} pts</Text>
            <View style={{ alignSelf: 'stretch', height: h * p.hh, marginTop: 3, borderTopLeftRadius: 6, borderTopRightRadius: 6, backgroundColor: p.rank === 1 ? '#2a2a2a' : '#1e1e1e', alignItems: 'center', paddingTop: 2 }}>
              <Text style={{ color: '#fff', fontSize: 9, fontFamily: F.black }}>{p.rank}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}
