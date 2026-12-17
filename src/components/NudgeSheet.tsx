import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Pressable, TextInput, Platform, ActivityIndicator, StyleSheet, Keyboard, Animated, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CachedImage } from './CachedImage';
import { GlassSurface } from './GlassSurface';
import { sendNudge } from './CircleRhythmCard';
import { F, s } from '../styles';
import { t } from '../i18n';
import { track } from '../lib/track';

// La relance avec un message (17/12/2026, phase 65). « Relancer » dans l'onglet Cercle ouvre cette fenêtre :
// quelques phrases toutes prêtes pour chambrer son ami, ou la sienne. L'ami reçoit « Yllan te relance 💪 » avec la
// phrase en dessous. Avant, la notification disait toujours la même chose.

export type NudgeTarget = { id: string; full_name: string; avatar_url: string | null; daysAgo: number | null };

const MAX = 120;

export function NudgeSheet({ target, onClose, onSent }: { target: NudgeTarget | null; onClose: () => void; onSent: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<number | null>(0);
  const [own, setOwn] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (target) { setPicked(0); setOwn(''); setBusy(false); } }, [target]);

  // La fenêtre monte avec le clavier, collée à lui (demandes de Yllan, 17/12/2026). Sur son iPhone, la première
  // version partait à côté du clavier et montait trop haut : avec les phrases en liste, elle dépassait sous l'heure.
  // Désormais la fenêtre garde toujours la même taille (phrases en pastilles qu'on fait glisser) et se déplace d'un
  // bloc, sur un ressort réglé image par image sur le clavier filmé au simulateur : 56 % du trajet en 67 ms, 95 % en
  // 200 ms (ressort sans rebond, raideur 900, amortissement 60).
  const lift = useRef(new Animated.Value(0)).current;
  const [typing, setTyping] = useState(false);
  const bottomPad = Math.max(insets.bottom, 16) + 4;
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const follow = (to: number) => Animated.spring(lift, { toValue: to, mass: 1, stiffness: 900, damping: 60, useNativeDriver: true }).start();
    const a = Keyboard.addListener(showEvt, e => { setTyping(true); follow(-Math.max(0, e.endCoordinates.height - bottomPad + 12)); });
    const b = Keyboard.addListener(hideEvt, () => { setTyping(false); follow(0); });
    return () => { a.remove(); b.remove(); };
  }, [lift, bottomPad]);
  // Toucher le fond pendant l'écriture range le clavier ; sans clavier, il ferme la fenêtre.
  const tapOutside = () => { if (typing) Keyboard.dismiss(); else onClose(); };

  const first = target ? target.full_name.split(' ')[0] : '';
  const lines = [
    ...(target && target.daysAgo !== null && target.daysAgo >= 2 ? [t('nudgeSheet.days', { count: target.daysAgo })] : []),
    t('nudgeSheet.p1'), t('nudgeSheet.p2'), t('nudgeSheet.p3'),
  ];
  const message = own.trim() || (picked !== null ? lines[picked] : '');

  const send = async () => {
    if (!target || busy) return;
    setBusy(true);
    const ok = await sendNudge(target, message);
    track('nudge_sent', { with: own.trim() ? 'own' : picked !== null ? `preset${picked}` : 'none', from: 'circle' }, 'circle');
    setBusy(false);
    if (ok) { onSent(target.id); onClose(); }
  };

  return (
    // Verre liquide, comme la feuille des commentaires (demande de Yllan, 17/12/2026) : on voit le cercle flouté dessous.
    <Modal visible={!!target} transparent animationType="slide" presentationStyle="overFullScreen" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, justifyContent: 'flex-end' }} onPress={tapOutside} accessibilityLabel={t('common.cancel')}>
          <Animated.View style={{ transform: [{ translateY: lift }] }}>
          <Pressable onPress={() => {}} style={{ paddingTop: 8, paddingHorizontal: 16, paddingBottom: bottomPad }}>
            {/* Déborde en bas : seuls les coins du haut sont arrondis. */}
            <GlassSurface radius={30} intensity={60} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: -60 }}>
              <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,10,10,0.2)' }]} />
            </GlassSurface>
            <View style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)', marginBottom: 14 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              {target?.avatar_url
                ? <CachedImage uri={target.avatar_url} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#222' }} />
                : <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 18, fontFamily: F.bold }}>{first.charAt(0).toUpperCase()}</Text></View>}
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#fff', fontSize: 19, fontFamily: F.black, letterSpacing: -0.4 }} numberOfLines={1} maxFontSizeMultiplier={1.15}>{t('nudgeSheet.title', { name: first })}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 18, fontFamily: F.regular, marginTop: 2 }} maxFontSizeMultiplier={1.2}>{t('nudgeSheet.sub', { name: first })}</Text>
              </View>
              <TouchableOpacity onPress={() => { Keyboard.dismiss(); onClose(); }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('common.close')}>
                <Ionicons name="close" size={22} color="rgba(255,255,255,0.6)" />
              </TouchableOpacity>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -16, marginTop: 16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
              {lines.map((l, i) => {
                const on = !own.trim() && picked === i;
                return (
                  <TouchableOpacity
                    key={i}
                    onPress={() => { Haptics.selectionAsync().catch(() => {}); setOwn(''); setPicked(i); }}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    style={{ height: 42, borderRadius: 21, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: on ? '#fff' : 'rgba(255,255,255,0.1)' }}
                  >
                    <Text style={{ color: on ? '#000' : '#fff', fontSize: 14, fontFamily: F.bold }} numberOfLines={1} maxFontSizeMultiplier={1.2}>{l}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={{ marginTop: 10 }}>
              <TextInput
                value={own}
                onChangeText={v => setOwn(v.slice(0, MAX))}
                placeholder={t('nudgeSheet.custom')}
                placeholderTextColor="rgba(255,255,255,0.4)"
                maxLength={MAX}
                returnKeyType="send"
                onSubmitEditing={send}
                style={{ minHeight: 48, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, color: '#fff', fontSize: 15, fontFamily: F.semibold, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: own.trim() ? '#fff' : 'transparent' }}
                maxFontSizeMultiplier={1.2}
              />
            </View>

            <TouchableOpacity style={[s.btn, { marginTop: 16 }, (!message || busy) && { opacity: 0.5 }]} disabled={!message || busy} onPress={send} activeOpacity={0.85} accessibilityRole="button">
              {busy ? <ActivityIndicator color="#000" /> : <Text style={s.btnText} maxFontSizeMultiplier={1.2}>{t('nudgeSheet.send')}</Text>}
            </TouchableOpacity>
          </Pressable>
          </Animated.View>
        </Pressable>
      </View>
    </Modal>
  );
}
