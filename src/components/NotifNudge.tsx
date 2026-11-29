import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { notifAskMode, markNotifAsked, enableNotifs, lastReactor, type NotifAskMode } from '../lib/notifAsk';
import { track } from '../lib/track';
import { F } from '../styles';
import { t } from '../i18n';

// La demande de notifications au bon moment (src/lib/notifAsk.ts). Une feuille en bas de l'écran, une phrase qui dit
// pourquoi maintenant, un bouton blanc. Rien ne s'affiche si les notifications sont déjà activées ou si on a déjà
// demandé ces 3 derniers jours.

export type NotifNudgeReason = 'reaction' | 'posted';

export function NotifNudge({ userId, reason, onDone }: { userId: string | null; reason: NotifNudgeReason | null; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<NotifAskMode | null>(null);
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || !reason) return;
    let alive = true;
    (async () => {
      const m = await notifAskMode(userId);
      if (!m) { onDone(); return; }
      // Après l'Activité : seulement si quelqu'un a vraiment réagi ou commenté (sinon la phrase serait fausse).
      const who = reason === 'reaction' ? await lastReactor(userId).catch(() => null) : null;
      if (reason === 'reaction' && who === null) { onDone(); return; }
      if (!alive) return;
      setName(who);
      setMode(m);
      markNotifAsked(userId);
      track('notif_ask', { reason, mode: m, action: 'view' });
    })().catch(() => onDone());
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, reason]);

  const close = (action: 'later' | 'enable') => {
    if (reason && mode) track('notif_ask', { reason, mode, action });
    setMode(null);
    onDone();
  };
  const enable = async () => {
    if (!userId || !mode) return;
    Haptics.selectionAsync().catch(() => {});
    const ok = await enableNotifs(userId, mode);
    if (ok) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    close('enable');
  };

  const visible = !!mode && !!reason;
  const title = reason === 'reaction'
    ? (name ? t('notifAsk.reactionTitle', { name }) : t('notifAsk.reactionTitleNoName'))
    : t('notifAsk.postedTitle');
  const sub = reason === 'reaction' ? t('notifAsk.reactionSub') : t('notifAsk.postedSub');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => close('later')}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }} onPress={() => close('later')} accessibilityLabel={t('notifAsk.later')}>
        <Pressable onPress={() => {}} style={{ backgroundColor: '#141414', borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 24, paddingTop: 28, paddingBottom: insets.bottom + 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
          <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="notifications" size={26} color="#000" />
          </View>
          <Text style={{ color: '#fff', fontSize: 26, lineHeight: 30, fontFamily: F.black, letterSpacing: -0.8, marginTop: 18 }} maxFontSizeMultiplier={1.2}>{title}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 15, lineHeight: 22, fontFamily: F.regular, marginTop: 8 }}>{sub}</Text>
          {mode === 'settings' && (
            <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 13, lineHeight: 18, fontFamily: F.regular, marginTop: 10 }}>{t('notifAsk.settingsHint')}</Text>
          )}
          <TouchableOpacity onPress={enable} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={mode === 'settings' ? t('notifAsk.openSettings') : t('notifAsk.enable')}
            style={{ backgroundColor: '#fff', borderRadius: 27, minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: 24 }}>
            <Text style={{ color: '#000', fontSize: 17, fontFamily: F.extrabold }}>{mode === 'settings' ? t('notifAsk.openSettings') : t('notifAsk.enable')}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => close('later')} accessibilityRole="button" accessibilityLabel={t('notifAsk.later')} style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}>
            <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 15, fontFamily: F.semibold }}>{t('notifAsk.later')}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
