import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Image, ActivityIndicator, Alert, Linking } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import * as Haptics from 'expo-haptics';
import ViewShot, { captureRef } from 'react-native-view-shot';
import { clipboard } from './InviteCard';
import { StorySticker, stickerName } from './StorySticker';
import { FEATURES, celebrationOn } from '../lib/features';
import { currentUser } from '../lib/supabase';
import { galleryAvailable, saveToGallery } from '../lib/saveToGallery';
import { loadStickerData, type StickerData, type StickerKind } from '../lib/stickers';
import { parseLoad } from '../lib/load';
import { track } from '../lib/track';
import { F } from '../styles';
import { t } from '../i18n';

// Stickers de story dans l'écran « Partager en story » (01/12/2026, interrupteur FEATURES.storyStickers).
// La story photo d'avant reste la première page, inchangée. On glisse vers la droite pour les stickers : chacun se
// copie (puis se colle sur sa propre story, dans Instagram ou Snapchat) ou s'enregistre dans les photos.
// Le dessin est dans StorySticker.tsx, les chiffres dans lib/stickers.ts.

/** Les chiffres des stickers, relus à chaque ouverture. `undefined` : pas encore là. `null` : rien à proposer. */
export function useStickerData(visible: boolean, username?: string, caption?: string | null, at?: string): StickerData | null | undefined {
  const [data, setData] = useState<StickerData | null | undefined>(FEATURES.storyStickers ? undefined : null);
  useEffect(() => {
    if (!visible || !FEATURES.storyStickers) return;
    let alive = true;
    (async () => {
      const user = await currentUser();
      if (!user) { if (alive) setData(null); return; }
      const d = await loadStickerData(user.id, username, at);
      if (d) d.load = parseLoad(caption);
      if (alive) setData(d && d.kinds.length ? d : null);
    })().catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [visible, username, caption, at]);
  return data;
}

/**
 * Le défilement. `children` : la carte de la story photo (première page). `pages` : les aperçus des stickers.
 * Interrupteur éteint : la carte seule, centrée, exactement comme avant.
 * `startPage` : la page montrée à l'ouverture (1 = le premier sticker, pour l'écran de fin de séance) ; `hidden` cache
 * le tout tant que les stickers ne sont pas là, pour ne pas voir la story photo passer avant.
 */
export function StoryPager({ width, pages, resetKey, onPage, startPage = 0, hidden = false, children }: { width: number; pages: ReactNode[]; resetKey: number; onPage: (i: number) => void; startPage?: number; hidden?: boolean; children: ReactNode }) {
  const [h, setH] = useState(0);
  const ref = useRef<ScrollView>(null);
  const jumped = useRef(false);
  useEffect(() => { jumped.current = false; }, [resetKey]);
  if (!FEATURES.storyStickers) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>{children}</View>;
  const page = { width, height: h || undefined, alignItems: 'center' as const, justifyContent: 'center' as const };
  return (
    <ScrollView ref={ref} key={resetKey} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEnabled={pages.length > 0} bounces={pages.length > 0}
      style={{ flex: 1, opacity: hidden ? 0 : 1 }} onLayout={e => setH(e.nativeEvent.layout.height)}
      onContentSizeChange={w => {
        // Les stickers viennent d'arriver : on se place sur la page de départ, une seule fois par ouverture.
        if (!startPage || jumped.current || w < width * (startPage + 1)) return;
        jumped.current = true;
        ref.current?.scrollTo({ x: width * startPage, animated: false });
        onPage(startPage);
      }}
      onMomentumScrollEnd={e => onPage(Math.round(e.nativeEvent.contentOffset.x / width))}>
      <View style={page}>{children}</View>
      {pages.map((p, i) => <View key={i} style={page}>{p}</View>)}
    </ScrollView>
  );
}

/** L'aperçu d'un sticker, posé sur la photo de la séance (assombrie) : ce que ça donnera sur une story. */
export function StickerPreview({ kind, data, photo, cardW, cardH }: { kind: StickerKind; data: StickerData; photo?: string | null; cardW: number; cardH: number }) {
  // Le calendrier est le plus large (224 à l'échelle 360) et le plus haut : il doit tenir dans la carte, même sur un
  // petit écran où elle ne fait que 170 de large.
  const k = Math.min(cardW / 270, cardH / 400);
  return (
    <View style={{ width: cardW, height: cardH, borderRadius: 22 * (cardW / 360), overflow: 'hidden', backgroundColor: '#0a0a0a', alignItems: 'center', justifyContent: 'center' }}>
      {photo
        ? <Image source={{ uri: photo }} style={{ position: 'absolute', width: cardW, height: cardH }} resizeMode="cover" blurRadius={3} />
        : <LinearGradient colors={['#1b1b1b', '#0a0a0a']} style={{ position: 'absolute', width: cardW, height: cardH }} />}
      <View style={{ position: 'absolute', width: cardW, height: cardH, backgroundColor: photo ? 'rgba(0,0,0,0.5)' : 'transparent' }} />
      <StorySticker kind={kind} data={data} k={k} />
    </View>
  );
}

/** Le nom du modèle affiché et un point par page. Sa hauteur est réservée dès l'ouverture, pour que rien ne saute. */
export function StoryPagerDots({ kinds, page }: { kinds: StickerKind[]; page: number }) {
  if (!FEATURES.storyStickers) return null;
  const names = [t('sticker.namePhoto'), ...kinds.map(stickerName)];
  return (
    <View style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}>
      {kinds.length > 0 && (
        <>
          <Text style={{ color: '#fff', fontSize: 14, fontFamily: F.bold, letterSpacing: -0.2 }} numberOfLines={1}>{names[page] ?? names[0]}</Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
            {names.map((_, i) => <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: i === page ? '#fff' : 'rgba(255,255,255,0.25)' }} />)}
          </View>
        </>
      )}
    </View>
  );
}

// Les boutons du bas, les mêmes sur tous les onglets (story et stickers) : un bouton blanc, deux boutons sombres côte à
// côte, une phrase courte, et « Terminé » sur l'écran de fin de séance.
type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function ActionPrimary({ icon, label, busy, busyLabel, disabled, dim, onPress }: { icon: IconName; label: string; busy?: boolean; busyLabel?: string; disabled?: boolean; dim?: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} disabled={disabled} accessibilityRole="button"
      style={{ backgroundColor: dim ? '#1e1e1e' : '#fff', borderRadius: 16, padding: 15, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
      {busy || dim ? (
        <>
          <ActivityIndicator color={dim ? '#888' : '#000'} />
          {!!busyLabel && !dim && <Text style={{ color: '#000', fontSize: 15, fontFamily: F.extrabold }}>{busyLabel}</Text>}
        </>
      ) : (
        <>
          <Ionicons name={icon} size={18} color="#000" />
          <Text style={{ color: '#000', fontSize: 15, fontFamily: F.extrabold }}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function ActionSecondary({ icon, label, done, doneLabel, busy, disabled, onPress }: { icon: IconName; label: string; done?: boolean; doneLabel?: string; busy?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} disabled={disabled} accessibilityRole="button"
      style={{ flex: 1, backgroundColor: '#141414', borderWidth: 1, borderColor: '#262626', borderRadius: 16, padding: 13, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 7 }}>
      {busy ? <ActivityIndicator color="#fff" /> : (
        <>
          <Ionicons name={done ? 'checkmark' : icon} size={17} color="#fff" />
          <Text style={{ color: '#fff', fontSize: 14, fontFamily: F.bold }} numberOfLines={1}>{done && doneLabel ? doneLabel : label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function ActionHint({ children }: { children: string }) {
  return <Text style={{ color: '#8a8a8a', fontSize: 12, fontFamily: F.regular, textAlign: 'center', lineHeight: 17, marginTop: 10 }} numberOfLines={2}>{children}</Text>;
}

export function ActionDone({ onPress }: { onPress?: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 24 }}>
      <Text style={{ color: '#fff', fontSize: 15, fontFamily: F.bold }}>{t('sticker.done')}</Text>
    </TouchableOpacity>
  );
}

/** Taille du sticker fabriqué : 2 fois l'échelle d'une story de 360, soit 6 pixels par unité sur un iPhone. */
const K_SHOT = 2;

/** Les boutons d'un sticker. `minHeight` : la hauteur des boutons de la story photo, pour que la carte ne bouge pas d'une page à l'autre. */
export function StickerActions({ kind, data, minHeight, celebrate, onDone }: { kind: StickerKind; data: StickerData; minHeight: number; celebrate?: boolean; onDone?: () => void }) {
  const shot = useRef<ViewShot>(null);
  const [busy, setBusy] = useState<null | 'copy' | 'save'>(null);
  const [done, setDone] = useState<null | 'copy' | 'save'>(null);
  useEffect(() => { setDone(null); }, [kind]);

  const clip = clipboard();
  const canCopy = !!clip?.setImageAsync;
  const canSave = galleryAvailable();

  const fail = () => Alert.alert(t('common.error'), t('story.failed'));

  const copy = async () => {
    if (busy) return;
    setBusy('copy');
    try {
      const b64 = await captureRef(shot, { format: 'png', quality: 1, result: 'base64' });
      await clip.setImageAsync(b64);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      track('sticker_copy', { model: kind }, 'story');
      setDone('copy');
    } catch { fail(); } finally { setBusy(null); }
  };

  // Un seul geste vers Instagram (écran de fin de séance) : le sticker est copié, puis Instagram s'ouvre sur l'appareil
  // photo des stories. Il reste à prendre ou choisir sa photo et à coller. Instagram absent : le sticker reste copié.
  const toInstagram = async () => {
    if (busy) return;
    setBusy('copy');
    try {
      const b64 = await captureRef(shot, { format: 'png', quality: 1, result: 'base64' });
      await clip.setImageAsync(b64);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      track('sticker_instagram', { model: kind, celebrate: !!celebrate }, 'story');
      setDone('copy');
      Linking.openURL('instagram://story-camera').catch(() => {});
    } catch { fail(); } finally { setBusy(null); }
  };

  // Enregistrer dans les photos. Sans le module de la galerie (vieux build) : la feuille de partage du téléphone.
  const save = async () => {
    if (busy) return;
    setBusy('save');
    try {
      const uri = await captureRef(shot, { format: 'png', quality: 1, result: 'tmpfile' });
      if (!canSave) {
        if (!(await Sharing.isAvailableAsync())) { Alert.alert(t('story.unavailableTitle'), t('story.unavailableImage')); return; }
        await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('sticker.save') });
        track('sticker_save', { model: kind, via: 'share' }, 'story');
        return;
      }
      const res = await saveToGallery(uri);
      if (res === 'saved') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        track('sticker_save', { model: kind, via: 'gallery' }, 'story');
        setDone('save');
      } else {
        Alert.alert(t('common.error'), res === 'denied' ? t('journey.denied') : t('story.failed'));
      }
    } catch { fail(); } finally { setBusy(null); }
  };

  return (
    <View style={{ paddingHorizontal: 24, minHeight }}>
      {/* Le sticker en grand, hors de l'écran : c'est lui qui devient l'image (fond transparent), pas l'aperçu.
          Largeur fixée très large : sans elle, il héritait de la largeur de l'écran et le texte le plus long était coupé
          (« SÉANCES EN NOVE... » sur l'iPhone de Yllan, le 01/12/2026). */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: -4000, top: 0, width: 3000, alignItems: 'flex-start' }}>
        <ViewShot ref={shot} style={{ backgroundColor: 'transparent' }}>
          <StorySticker kind={kind} data={data} k={K_SHOT} />
        </ViewShot>
      </View>

      {celebrationOn(data.username) && canCopy ? (
        // Écran de fin de séance et nouveau partage : Instagram d'abord, puis Copier et Enregistrer côte à côte.
        <>
          <ActionPrimary icon="logo-instagram" label={t('sticker.toInstagram')} busy={busy === 'copy'} disabled={!!busy} onPress={toInstagram} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <ActionSecondary icon="copy-outline" label={t('sticker.copyShort')} done={done === 'copy'} doneLabel={t('sticker.copiedShort')} disabled={!!busy} onPress={copy} />
            <ActionSecondary icon="download-outline" label={t('sticker.saveShort')} done={done === 'save'} doneLabel={t('sticker.savedShort')} busy={busy === 'save'} disabled={!!busy} onPress={save} />
          </View>
          <ActionHint>{done === 'save' ? t('sticker.hintSaved') : t('sticker.hintInstagram')}</ActionHint>
          {celebrate && <ActionDone onPress={onDone} />}
        </>
      ) : (
        <>
      {canCopy && (
        <TouchableOpacity onPress={copy} activeOpacity={0.85} disabled={!!busy} accessibilityRole="button"
          style={{ backgroundColor: '#fff', borderRadius: 16, padding: 15, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
          {busy === 'copy' ? <ActivityIndicator color="#000" /> : (
            <>
              <Ionicons name={done === 'copy' ? 'checkmark' : 'copy-outline'} size={18} color="#000" />
              <Text style={{ color: '#000', fontSize: 15, fontFamily: F.extrabold }}>{done === 'copy' ? t('sticker.copied') : t('sticker.copy')}</Text>
            </>
          )}
        </TouchableOpacity>
      )}
      <TouchableOpacity onPress={save} activeOpacity={0.85} disabled={!!busy} accessibilityRole="button"
        style={canCopy
          ? { backgroundColor: '#141414', borderWidth: 1, borderColor: '#262626', borderRadius: 16, padding: 13, marginTop: 10, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }
          : { backgroundColor: '#fff', borderRadius: 16, padding: 15, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
        {busy === 'save' ? <ActivityIndicator color={canCopy ? '#fff' : '#000'} /> : (
          <>
            <Ionicons name={done === 'save' ? 'checkmark' : 'download-outline'} size={18} color={canCopy ? '#fff' : '#000'} />
            <Text style={{ color: canCopy ? '#fff' : '#000', fontSize: 15, fontFamily: canCopy ? F.bold : F.extrabold }}>{done === 'save' ? t('sticker.saved') : t('sticker.save')}</Text>
          </>
        )}
      </TouchableOpacity>
      <Text style={{ color: '#8a8a8a', fontSize: 12, fontFamily: F.regular, textAlign: 'center', lineHeight: 17, marginTop: 12 }}>
        {done === 'copy' ? t('sticker.hintCopied') : done === 'save' ? t('sticker.hintSaved') : canCopy ? t('sticker.hint') : t('sticker.hintSaveOnly')}
      </Text>
        </>
      )}
    </View>
  );
}
