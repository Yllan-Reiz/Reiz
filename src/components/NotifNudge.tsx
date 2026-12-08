import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { notifAskMode, markNotifAsked, enableNotifs, lastReactor, learnedRhythm, type NotifAskMode } from '../lib/notifAsk';
import { currentUser } from '../lib/supabase';
import { changelogUnseen } from '../lib/changelog';
import { daysLabel } from '../constants';
import { track } from '../lib/track';
import { FEATURES } from '../lib/features';
import { F } from '../styles';
import { t, formatTime, lang } from '../i18n';

// La demande de notifications au bon moment (src/lib/notifAsk.ts). Une feuille en bas de l'écran, une phrase qui dit
// pourquoi maintenant, un bouton blanc. Rien ne s'affiche si les notifications sont déjà activées ou si on a déjà
// demandé récemment.
//   reaction / posted : moments clés (après l'Activité, après un post)
//   launch : à l'ouverture, une fois la première semaine passée (dès le 2e jour depuis le 08/12, FEATURES.notifAskFromDay2).
//     Le rythme appris s'il y en a un (« Reiz a compris ton rythme »), sinon la demande régulière. Jamais par-dessus le
//     Quoi de neuf.

export type NotifNudgeReason = 'reaction' | 'posted' | 'launch';
const DAY_MS = 24 * 3600 * 1000;
const WEEK_MS = 7 * DAY_MS;

export function NotifNudge({ userId, reason, onDone }: { userId: string | null; reason: NotifNudgeReason | null; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<NotifAskMode | null>(null);
  const [name, setName] = useState<string | null>(null);
  // Ouverture : le rythme appris, déjà mis en phrase (« lundi, mardi et jeudi, vers 18:00 »), ou null.
  const [rhythm, setRhythm] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || !reason) return;
    let alive = true;
    (async () => {
      if (reason === 'launch') {
        // Pas le jour de l'inscription (l'accueil vient de poser la question), ni par-dessus le Quoi de neuf. Avant le
        // 08/12 : pas la première semaine, et ceux qui avaient touché « Plus tard » partaient avant d'être relancés.
        const user = await currentUser();
        const age = user?.created_at ? Date.now() - new Date(user.created_at).getTime() : 0;
        if (age < (FEATURES.notifAskFromDay2 ? DAY_MS : WEEK_MS) || (await changelogUnseen())) { onDone(); return; }
      }
      const m = await notifAskMode(userId, reason === 'launch' ? 'launch' : 'moment');
      if (!m) { onDone(); return; }
      if (reason === 'launch') {
        const r = await learnedRhythm(userId).catch(() => null);
        if (r) {
          const days = daysLabel(r.days, true);
          if (r.minutes === null) setRhythm(days);
          else {
            // Arrondi au quart d'heure : « vers 18:15 », pas « vers 18:07 ».
            const q = Math.round(r.minutes / 15) * 15;
            const at = new Date(); at.setHours(0, q, 0, 0);
            // En français on écrit « 20 h 15 », « 18 h » (pas « 20:15 »).
            const time = lang() === 'fr' ? `${Math.floor(q / 60) % 24} h${q % 60 ? ` ${String(q % 60).padStart(2, '0')}` : ''}` : formatTime(at);
            setRhythm(t('notifAsk.rhythmDaysAt', { days, time }));
          }
        } else setRhythm(null);
      }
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
    : reason === 'launch'
      ? (rhythm ? t('notifAsk.rhythmTitle') : t('notifAsk.regularTitle'))
      : t('notifAsk.postedTitle');
  const sub = reason === 'reaction' ? t('notifAsk.reactionSub')
    : reason === 'launch' ? (rhythm ? t('notifAsk.rhythmSub', { rhythm }) : t('notifAsk.regularSub'))
    : t('notifAsk.postedSub');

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
