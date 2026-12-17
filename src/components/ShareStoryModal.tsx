import { useRef, useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, Modal, Image, ActivityIndicator, Alert, Share, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import * as Haptics from 'expo-haptics';
import ViewShot, { captureRef } from 'react-native-view-shot';
import { useVideoPlayer, VideoView } from 'expo-video';
import { videoStoryAvailable, composeVideoStory } from '../../modules/reiz-video-story';
import { APP_STORE_URL } from '../constants';
import { isVideo } from '../lib/storage';
import { currentInviteLink } from '../lib/invites';
import { videoStill } from '../lib/videoTools';
import { FEATURES, celebrationOn } from '../lib/features';
import { galleryAvailable, saveToGallery } from '../lib/saveToGallery';
import { clipboard } from './InviteCard';
import { track } from '../lib/track';
import { StoryPager, StoryPagerDots, StickerPreview, StickerActions, useStickerData, ActionPrimary, ActionSecondary, ActionHint, ActionDone } from './StoryStickers';
import { F } from '../styles';
import { t, tp } from '../i18n';

export type StoryData = {
  photoUri?: string | null;   // image ou vidéo (vidéo : story vidéo avec le build 13, sinon son image ; sans rien : fond sombre)
  emoji?: string;
  title: string;
  progressLabel: string;      // « 150 / 170 kg »
  pct: number;                // 0-100
  caption?: string;
  username?: string;
  firstName?: string;            // le prénom, écrit sous le logo en haut de la story
  streak?: number;
  duoNames?: string;                // « Eden » ou « Eden et Logan » : séance en duo
  partnerPhotoUri?: string | null;  // photo de l'autre : les deux séances côte à côte
  at?: string;                      // date du post partagé : les stickers comptent jusqu'à ce jour-là, pas jusqu'à aujourd'hui
};

// Visuel 9:16 aux couleurs de Reiz, prêt à poster en story Instagram. Le but : que ceux qui
// voient la story découvrent l'appli. On capture la carte en PNG puis on ouvre la feuille de
// partage iOS (Instagram, puis « Story »). Reiz ne publie jamais rien à la place de l'utilisateur.
// Séance en vidéo (build 13 et plus) : on capture seulement l'habillage, transparent, et le module
// natif reiz-video-story le pose sur la vidéo. La story part en MP4, la vidéo bouge, le son est gardé.
//
// Une image n'est jamais cliquable, et Instagram ne laisse pas une app ajouter un lien toute seule
// (l'API de partage en story n'accepte que des images et des couleurs). Le seul élément cliquable
// est le sticker « Lien » d'Instagram, que la personne ajoute elle-même : la carte lui laisse donc
// la place en bas, et l'écran lui donne son lien d'invitation à coller dedans.
// `celebrate` : l'écran de fin de séance (FEATURES.postCelebration). Le même écran, ouvert sur le premier sticker au lieu
// de la story photo, titré « Séance postée », avec « Terminé ».
export function ShareStoryModal({ visible, data, onClose, celebrate = false }: { visible: boolean; data: StoryData | null; onClose: () => void; celebrate?: boolean }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const ref = useRef<ViewShot>(null);
  const [loaded, setLoaded] = useState(0);
  const [busy, setBusy] = useState(false);
  // Stickers de story (01/12/2026, FEATURES.storyStickers) : la story photo reste la page 0, les stickers suivent.
  const stick = useStickerData(visible, data?.username, data?.caption, data?.at);
  const kinds = stick?.kinds ?? [];
  const [page, setPage] = useState(0);
  const [opened, setOpened] = useState(0);
  const [bottomH, setBottomH] = useState(0);
  const [linkCopied, setLinkCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setPage(0);
    setOpened(n => n + 1);
    setLinkCopied(false);
    setSaved(false);
    openedAt.current = Date.now();
    if (FEATURES.storyStickers) track('story_open', { celebrate }, 'story');
  }, [visible]);
  // Écran de fin de séance : si les stickers tardent (réseau lent), on n'attend pas plus de 2,5 s devant une carte vide.
  // Passé ce délai la story s'affiche, et les stickers arriveront à droite sans déplacer l'écran.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!visible || !celebrate) return;
    setWaited(false);
    const id = setTimeout(() => setWaited(true), 2500);
    return () => clearTimeout(id);
  }, [visible, celebrate]);
  // Mesure : combien de temps l'écran de fin de séance reste ouvert, et sur quel onglet on le ferme.
  const openedAt = useRef(0);
  const close = () => {
    if (FEATURES.storyStickers && celebrate) track('celebrate_close', { page, seconds: Math.round((Date.now() - openedAt.current) / 1000) }, 'story');
    onClose();
  };

  // Vidéo seule (pas de duo côte à côte) et module présent : vraie story vidéo.
  const videoSrc = visible && !!data?.photoUri && isVideo(data.photoUri) && !data.partnerPhotoUri && videoStoryAvailable() ? data.photoUri : null;
  // Sinon, une vidéo devient son image du début (build 1.0.1 et plus) : la story ne part plus sur un fond gris.
  const main = useStill(visible && !videoSrc ? data?.photoUri : null);
  const partner = useStill(visible ? data?.partnerPhotoUri : null);
  // Séance en vidéo : les stickers se montrent sur une image tirée de la vidéo.
  const stickerStill = useStill(visible && FEATURES.storyStickers && videoSrc ? videoSrc : null);

  // On ne capture qu'une fois toutes les photos affichées (une ou deux en duo) :
  // sinon la carte partirait avec une moitié vide.
  const need = main ? (partner ? 2 : 1) : 0;
  useEffect(() => { if (visible) setLoaded(0); }, [visible, main, partner]);
  const ready = main !== undefined && partner !== undefined && loaded >= need;
  if (!data) return null;

  // La carte garde toujours le ratio 9:16 et tient dans l'écran, boutons compris.
  // Avec les stickers, 44 points de plus sont pris sous la carte (nom du modèle et points du défilement).
  // Avec les boutons alignés (comptes d'essai), le bas est plus court hors écran de fin de séance : la carte en profite.
  const maxH = height - insets.top - insets.bottom - (!FEATURES.storyStickers ? 270 : celebrationOn(data.username) && !celebrate ? 284 : 314);
  const cardW = Math.min(width - 48, maxH * 9 / 16);
  const cardH = cardW * 16 / 9;
  const k = cardW / 360; // tout est dessiné pour 360 de large, puis mis à l'échelle

  const share = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (videoSrc) {
        // L'habillage seul, en PNG transparent. Le module télécharge lui-même une vidéo du fil.
        const overlay = await captureRef(ref, { format: 'png', quality: 1, width: 1080, height: 1920, result: 'tmpfile' });
        const mp4 = await composeVideoStory(videoSrc, overlay);
        if (!(await Sharing.isAvailableAsync())) { Alert.alert(t('story.unavailableTitle'), t('story.unavailableVideo')); return; }
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        await Sharing.shareAsync(mp4, { mimeType: 'video/mp4', UTI: 'public.mpeg-4', dialogTitle: t('post.shareStory') });
        if (FEATURES.storyStickers) track('story_share', { model: 'photo', video: true }, 'story');
        return;
      }
      const uri = await captureRef(ref, { format: 'png', quality: 1, width: 1080, height: 1920, result: 'tmpfile' });
      if (!(await Sharing.isAvailableAsync())) { Alert.alert(t('story.unavailableTitle'), t('story.unavailableImage')); return; }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('post.shareStory') });
      if (FEATURES.storyStickers) track('story_share', { model: 'photo', video: false }, 'story');
    } catch (e) {
      Alert.alert(t('common.error'), __DEV__ ? String((e as any)?.message || e) : t('story.failed'));
    } finally {
      setBusy(false);
    }
  };

  const pct = Math.max(0, Math.min(100, data.pct || 0));
  // Le lien à coller dans le sticker : ton lien d'invitation (ami d'office à l'inscription), sinon la fiche App Store.
  const link = currentInviteLink() ?? APP_STORE_URL;
  const shortLink = link.replace(/^https?:\/\//, '');
  // La feuille de partage iOS propose « Copier » : seule façon de copier sans module natif en plus.
  const copyLink = () => { Share.share({ message: link }).catch(() => {}); };

  // Onglet Story aligné sur les stickers (01/12/2026, demande de Yllan : « que ça soit comme les autres ») : le lien se
  // copie d'un geste, et la story s'enregistre dans les photos comme un sticker.
  const copyLinkNow = async () => {
    const c = clipboard();
    if (!c?.setStringAsync) { copyLink(); return; }
    try { await c.setStringAsync(link); Haptics.selectionAsync().catch(() => {}); setLinkCopied(true); } catch { copyLink(); }
  };
  const saveStory = async () => {
    if (busy || saving) return;
    if (!galleryAvailable()) { share(); return; }
    setSaving(true);
    try {
      const shot = await captureRef(ref, { format: 'png', quality: 1, width: 1080, height: 1920, result: 'tmpfile' });
      // Séance en vidéo : l'habillage est posé sur la vidéo, comme pour le partage.
      const uri = videoSrc ? await composeVideoStory(videoSrc, shot) : shot;
      const res = await saveToGallery(uri);
      if (res === 'saved') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        track('story_save', { video: !!videoSrc }, 'story');
        setSaved(true);
      } else {
        Alert.alert(t('common.error'), res === 'denied' ? t('journey.denied') : t('story.failed'));
      }
    } catch {
      Alert.alert(t('common.error'), t('story.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: '#050505', paddingTop: insets.top, paddingBottom: insets.bottom + 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 48 }}>
          <TouchableOpacity onPress={close} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={t('common.close')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={{ flex: 1, textAlign: 'center', color: '#fff', fontSize: 16, fontFamily: F.bold }}>{celebrate ? t('sticker.postedTitle') : t('post.shareStory')}</Text>
          <View style={{ width: 40 }} />
        </View>

        <StoryPager width={width} resetKey={opened} onPage={setPage} startPage={celebrate && !waited ? 1 : 0} hidden={celebrate && stick === undefined && !waited}
          pages={stick ? kinds.map(kd => <StickerPreview key={kd} kind={kd} data={stick} photo={main ?? stickerStill} cardW={cardW} cardH={cardH} />) : []}>
          <View style={{ width: cardW, height: cardH, borderRadius: 22 * k, overflow: 'hidden', backgroundColor: '#0a0a0a' }}>
          {/* Vidéo : elle tourne derrière l'habillage, qui seul est capturé (fond transparent). */}
          {!!videoSrc && <StoryVideo uri={videoSrc} style={{ position: 'absolute', width: cardW, height: cardH }} />}
          <ViewShot ref={ref} style={{ position: 'absolute', width: cardW, height: cardH, backgroundColor: videoSrc ? 'transparent' : '#0a0a0a' }}>
            {videoSrc ? null : main && partner ? (
              // Duo validé : les deux séances côte à côte, séparées par un filet blanc.
              <View style={{ position: 'absolute', width: cardW, height: cardH, flexDirection: 'row' }}>
                <Image source={{ uri: main }} style={{ width: cardW / 2, height: cardH }} resizeMode="cover" onLoadEnd={() => setLoaded(n => n + 1)} />
                <View style={{ width: 2 * k, backgroundColor: '#fff' }} />
                <Image source={{ uri: partner }} style={{ flex: 1, height: cardH }} resizeMode="cover" onLoadEnd={() => setLoaded(n => n + 1)} />
              </View>
            ) : main ? (
              // La photo ENTIÈRE, jamais recadrée : posée sur elle-même en flou pour remplir le 9:16.
              <>
                <Image source={{ uri: main }} style={{ position: 'absolute', width: cardW, height: cardH }} resizeMode="cover" blurRadius={28} />
                <View style={{ position: 'absolute', width: cardW, height: cardH, backgroundColor: 'rgba(0,0,0,0.35)' }} />
                <Image source={{ uri: main }} style={{ position: 'absolute', width: cardW, height: cardH }} resizeMode="contain" onLoadEnd={() => setLoaded(n => n + 1)} />
              </>
            ) : <LinearGradient colors={['#1b1b1b', '#0a0a0a']} style={{ position: 'absolute', width: cardW, height: cardH }} />}
            {/* Un voile seulement en haut et en bas, sous le logo et sous la bande : le milieu de l'image reste intact. */}
            <LinearGradient colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.5)']} locations={[0, 0.2, 0.7, 1]} style={{ position: 'absolute', width: cardW, height: cardH }} />

            {/* Habillage léger (17/11/2026) : l'ancien gros bloc (logo en grand, « RISE TO YOUR GOALS », carte de progression,
                phrase d'invitation) couvrait la moitié de la story. Il reste le logo en petit et une bande fine.
                Tout se tient hors des zones qu'Instagram recouvre (son en-tête en haut, sa barre de réponse en bas). */}
            {/* Le logo et le prénom au centre, en haut (17/11/2026, à la demande de Yllan). */}
            <View style={{ position: 'absolute', top: 78 * k, left: 18 * k, right: 18 * k, alignItems: 'center' }}>
              <Image source={require('../../assets/ecriture-reiz-blanc.png')} style={{ width: 96 * k, height: 33 * k }} resizeMode="contain" />
              {!!(data.firstName || data.username) && (
                <Text style={{ color: '#fff', fontSize: 14 * k, fontFamily: F.bold, letterSpacing: -0.2 * k, marginTop: 1 * k }} numberOfLines={1}>{data.firstName || `@${data.username}`}</Text>
              )}
              {!!data.duoNames && (
                <View style={{ backgroundColor: 'rgba(15,15,15,0.6)', borderRadius: 14 * k, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 11 * k, paddingVertical: 5 * k, marginTop: 8 * k }}>
                  <Text style={{ color: '#fff', fontSize: 11 * k, fontFamily: F.extrabold }}>{t('story.duoWith', { names: data.duoNames })}</Text>
                </View>
              )}
            </View>

            <View style={{ position: 'absolute', left: 16 * k, right: 16 * k, bottom: 86 * k, backgroundColor: 'rgba(15,15,15,0.6)', borderRadius: 18 * k, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 14 * k, paddingVertical: 11 * k }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 * k }}>
                <Text style={{ flex: 1, color: '#fff', fontSize: 13 * k, fontFamily: F.semibold }} numberOfLines={1}>{data.title}</Text>
                <Text style={{ color: '#fff', fontSize: 15 * k, fontFamily: F.black, letterSpacing: -0.3 * k }} numberOfLines={1}>{data.progressLabel}</Text>
              </View>
              <View style={{ height: 5 * k, borderRadius: 3 * k, backgroundColor: 'rgba(255,255,255,0.2)', marginTop: 8 * k, overflow: 'hidden' }}>
                <View style={{ width: `${pct}%`, height: '100%', backgroundColor: '#fff', borderRadius: 3 * k }} />
              </View>
              {(() => {
                const caption = !!data.caption && data.caption !== data.title ? data.caption : null;
                const streak = !!data.streak && data.streak > 1 ? tp('story.streak', data.streak) : null;
                if (!caption && !streak) return null;
                return (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 * k, marginTop: 7 * k }}>
                    <Text style={{ flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 11 * k, fontFamily: F.regular }} numberOfLines={1}>{caption || ''}</Text>
                    {!!streak && <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 11 * k, fontFamily: F.semibold }} numberOfLines={1}>{streak}</Text>}
                  </View>
                );
              })()}
            </View>
          </ViewShot>
          </View>
        </StoryPager>
        <StoryPagerDots kinds={kinds} page={page} />

        {stick && page > 0 && kinds[page - 1] ? <StickerActions kind={kinds[page - 1]} data={stick} minHeight={bottomH} celebrate={celebrate} onDone={close} /> : celebrationOn(data.username) ? (
        // Les mêmes boutons que sur les onglets de stickers.
        <View style={{ paddingHorizontal: 24 }} onLayout={e => setBottomH(e.nativeEvent.layout.height)}>
          <ActionPrimary icon="logo-instagram" label={t('sticker.toInstagram')} busy={busy} busyLabel={videoSrc ? t('story.creatingVideo') : undefined} dim={!ready} disabled={!ready || busy || saving} onPress={share} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            <ActionSecondary icon="link" label={t('sticker.copyLink')} done={linkCopied} doneLabel={t('sticker.copiedShort')} onPress={copyLinkNow} />
            <ActionSecondary icon="download-outline" label={t('sticker.saveShort')} done={saved} doneLabel={t('sticker.savedShort')} busy={saving} disabled={!ready || busy || saving} onPress={saveStory} />
          </View>
          <ActionHint>{t('sticker.hintStory')}</ActionHint>
          {celebrate && <ActionDone onPress={close} />}
        </View>
        ) : (
        <View style={{ paddingHorizontal: 24 }} onLayout={e => setBottomH(e.nativeEvent.layout.height)}>
          <TouchableOpacity onPress={share} activeOpacity={0.85} disabled={!ready || busy}
            style={{ backgroundColor: ready ? '#fff' : '#1e1e1e', borderRadius: 16, padding: 15, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
            {busy && videoSrc
              ? <><ActivityIndicator color="#000" /><Text style={{ color: '#000', fontSize: 15, fontFamily: F.extrabold }}>{t('story.creatingVideo')}</Text></>
              : busy || !ready
                ? <ActivityIndicator color={ready ? '#000' : '#888'} />
                : <><Ionicons name="logo-instagram" size={18} color="#000" /><Text style={{ color: '#000', fontSize: 15, fontFamily: F.extrabold }}>{videoSrc ? t('story.shareVideo') : t('common.share')}</Text></>}
          </TouchableOpacity>

          {/* Le lien à coller dans le sticker « Lien » d'Instagram : c'est lui qui rend la story cliquable. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, backgroundColor: '#141414', borderRadius: 14, borderWidth: 1, borderColor: '#262626', paddingLeft: 14, paddingRight: 6, paddingVertical: 6 }}>
            <Ionicons name="link" size={16} color="#888" />
            <Text style={{ flex: 1, color: '#bbb', fontSize: 12, fontFamily: F.semibold }} numberOfLines={1}>{shortLink}</Text>
            <TouchableOpacity onPress={copyLink} activeOpacity={0.8} style={{ backgroundColor: '#262626', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 }} accessibilityLabel={t('story.copyLinkA11y')}>
              <Text style={{ color: '#fff', fontSize: 13, fontFamily: F.bold }}>{t('story.copy')}</Text>
            </TouchableOpacity>
          </View>
          <Text style={{ color: '#8a8a8a', fontSize: 12, fontFamily: F.regular, textAlign: 'center', lineHeight: 17, marginTop: 10 }}>
            {t('story.linkHint')}
          </Text>
        </View>
        )}
      </View>
    </Modal>
  );
}

// L'aperçu de la story vidéo : en boucle et sans le son (le son est gardé dans la story).
function StoryVideo({ uri, style }: { uri: string; style: any }) {
  const player = useVideoPlayer(uri, p => { p.loop = true; p.muted = true; p.play(); });
  return <VideoView player={player} style={style} contentFit="cover" nativeControls={false} />;
}

// Image à afficher pour un média : la photo telle quelle, ou l'image tirée d'une vidéo.
// undefined = en cours (la carte attend), null = rien à montrer (fond dégradé).
function useStill(uri?: string | null): string | null | undefined {
  const [still, setStill] = useState<string | null | undefined>(uri && isVideo(uri) ? undefined : uri || null);
  useEffect(() => {
    if (!uri || !isVideo(uri)) { setStill(uri || null); return; }
    let alive = true;
    setStill(undefined);
    videoStill(uri).then(img => { if (alive) setStill(img); });
    return () => { alive = false; };
  }, [uri]);
  return still;
}
