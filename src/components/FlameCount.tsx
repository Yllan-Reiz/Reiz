import { View, Text, Image, TouchableOpacity, Modal, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { F } from '../styles';
import { t, tp } from '../i18n';
import { FLAME_IMAGES, FLAME_STEPS, flameTier, nextFlameStep, useFlameCount } from '../lib/flameCount';

// La flamme qui compte (maquette du 12/12/2026, voir lib/flameCount.ts) : le chiffre et la flamme de son palier.

/** Juste l'image de la flamme d'un palier (0 = grise). */
export function FlameMark({ tier, size, dim }: { tier: number; size: number; dim?: boolean }) {
  if (tier < 0) return null;
  return <Image source={FLAME_IMAGES[tier]} style={{ width: size, height: size, opacity: dim ? 0.28 : 1 }} resizeMode="contain" />;
}

/** « 23 » suivi de sa flamme, à côté d'un prénom. Rien sans flamme. */
export function FlameCount({ userId, size = 14, onPress }: { userId?: string | null; size?: number; onPress?: () => void }) {
  const n = useFlameCount(userId);
  const tier = flameTier(n);
  if (tier < 0) return null;
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Text style={{ color: '#fff', fontSize: size, fontFamily: F.black, letterSpacing: -0.3 }}>{n}</Text>
      <FlameMark tier={tier} size={Math.round(size * 1.25)} />
    </View>
  );
  if (!onPress) return body;
  return (
    <TouchableOpacity onPress={() => { Haptics.selectionAsync().catch(() => {}); onPress(); }} activeOpacity={0.7}
      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} accessibilityRole="button" accessibilityLabel={tp('flame.a11y', n)}>
      {body}
    </TouchableOpacity>
  );
}

/** La feuille qui explique la flamme : le chiffre, le palier suivant, les six flammes et la règle. */
export function FlameSheet({ visible, userId, name, own, onClose }: {
  visible: boolean;
  userId?: string | null;
  /** Prénom, pour la flamme d'un ami. */
  name?: string;
  own?: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const n = useFlameCount(userId);
  const tier = flameTier(n);
  const next = nextFlameStep(n);
  const prev = [...FLAME_STEPS].reverse().find(s => s <= n) ?? 0;
  const progress = next ? Math.max(0.04, (n - prev) / (next - prev)) : 1;
  const ladder = [1, ...FLAME_STEPS];

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(10,10,10,0.72)', justifyContent: 'flex-end' }} onPress={onClose} accessibilityLabel={t('flame.ok')}>
        <Pressable onPress={() => {}} style={{ backgroundColor: '#161616', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 22, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16) + 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, fontFamily: F.bold, letterSpacing: 2, textTransform: 'uppercase', textAlign: 'center' }} maxFontSizeMultiplier={1.2}>
            {own ? t('flame.mine') : t('flame.of', { name: name || t('common.user') })}
          </Text>

          {tier < 0 ? (
            <Text style={{ color: '#fff', fontSize: 22, fontFamily: F.black, letterSpacing: -0.6, textAlign: 'center', marginTop: 14, marginBottom: 4 }}>{t('flame.none')}</Text>
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 10 }}>
                <Text style={{ color: '#fff', fontSize: 64, fontFamily: F.black, letterSpacing: -2.5 }} maxFontSizeMultiplier={1.1}>{n}</Text>
                <FlameMark tier={tier} size={78} />
              </View>
              <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 15, fontFamily: F.semibold, textAlign: 'center', marginTop: -2 }}>{tp('flame.sessions', n)}</Text>
            </>
          )}

          {own && tier >= 0 && (
            <View style={{ marginTop: 18 }}>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
                <View style={{ width: `${Math.round(progress * 100)}%`, height: 6, borderRadius: 3, backgroundColor: '#fff' }} />
              </View>
              <Text style={{ color: '#fff', fontSize: 14, fontFamily: F.bold, textAlign: 'center', marginTop: 10 }}>
                {next ? tp('flame.next', next - n) : t('flame.top')}
              </Text>
            </View>
          )}

          {/* Les sept flammes, de la grise à la dernière : celles déjà atteintes en pleine couleur. */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 22 }}>
            {ladder.map((step, i) => {
              const reached = tier >= i;
              const current = tier === i;
              return (
                <View key={step} style={{ alignItems: 'center', width: 34 }}>
                  <FlameMark tier={i} size={32} dim={!reached} />
                  <Text style={{ color: current ? '#fff' : reached ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.35)', fontSize: 11, fontFamily: current ? F.black : F.semibold, marginTop: 4 }} maxFontSizeMultiplier={1.2}>{step}</Text>
                  <View style={{ width: 4, height: 4, borderRadius: 2, marginTop: 4, backgroundColor: current ? '#fff' : 'transparent' }} />
                </View>
              );
            })}
          </View>

          <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13.5, lineHeight: 19, fontFamily: F.regular, textAlign: 'center', marginTop: 16, paddingHorizontal: 6 }}>{t('flame.rule')}</Text>

          <TouchableOpacity onPress={onClose} activeOpacity={0.85} accessibilityRole="button"
            style={{ marginTop: 18, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#000', fontSize: 16, fontFamily: F.bold }}>{t('flame.ok')}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
