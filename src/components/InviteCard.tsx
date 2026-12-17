import { forwardRef } from 'react';
import { View, Text, Image, Share, StyleSheet, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { requireOptionalNativeModule } from 'expo';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';
import { QrCode } from './QrCode';
import { CachedImage } from './CachedImage';
import { myInviteLink } from '../lib/invites';
import { track } from '../lib/track';
import { F } from '../styles';
import { t } from '../i18n';

// La carte d'invitation : ta photo, ton nom, ton @pseudo et le QR code de TON lien personnel.
// Celui qui le scanne et s'inscrit devient ton ami tout de suite, comme avec le lien envoyé par message.
// Une seule carte et un seul partage pour toute l'app (12/11/2026) : la feuille de l'onglet Amis l'affiche, l'accueil
// (« Qui te suit ? ») la garde hors de l'écran pour en faire l'image à poster sur Instagram.

// Le presse-papiers (expo-clipboard) est un module natif arrivé avec la 1.0.1 : on vérifie qu'il existe avant de le charger.
let clip: any | null | undefined;
export function clipboard(): any | null {
  if (clip !== undefined) return clip;
  try { clip = requireOptionalNativeModule('ExpoClipboard') ? require('expo-clipboard') : null; } catch { clip = null; }
  return clip;
}

// Deux dessins (11/12/2026, Yllan : « ça ressemble trop à BeReal, fais une carte plus dans le style de Reiz ») :
//   'reiz'   : ta photo en plein cadre, assombrie vers le bas comme les séances du fil, le logo en haut, ton prénom
//              en Inter Black serré, et le QR code en cases pleines sur une tuile blanche. Sans photo : une salle.
//   'bereal' : le premier dessin, carte blanche, photo ronde qui dépasse, QR en points ronds. Code intact.
// La feuille de partage (ShareProfileSheet) suit le même interrupteur pour son fond.
export const CARD_LOOK: 'reiz' | 'bereal' = 'reiz';

type CardProps = {
  width: number;
  name: string;
  username?: string | null;
  avatar?: string | null;
  link: string;
  personal: boolean;
  /** Carte du profil de quelqu'un d'autre (un ami, un ambassadeur, 17/12/2026) : textes à la place de l'invitation. */
  texts?: { badge: string; kicker: string; scan: string; tagline: string };
};

const ReizCard = forwardRef<View, CardProps>(function ReizCard({ width, name, username, avatar, link, personal, texts }, ref) {
  const first = name.trim().split(' ')[0] || t('shareSheet.me');
  const height = Math.round(width * 1.34);
  const pad = Math.round(width * 0.06);
  const qr = Math.round(width * 0.34);
  // Taille du prénom calculée ici : adjustsFontSizeToFit écrase le texte en un point avec un interligne et un
  // interlettrage négatif (vu le 11/12/2026). Inter Black fait environ 0,6 de large par lettre.
  const nameSize = Math.round(Math.min(width * 0.135, (width - 2 * pad) / (0.6 * Math.max(first.length, 1))));
  return (
    <View ref={ref} collapsable={false} style={{ width, height, borderRadius: 32, overflow: 'hidden', backgroundColor: '#141414' }}>
      {/* Ta photo, gardée sur le téléphone (même mémoire que ton profil et le fil) : affichée tout de suite au lieu d'être
          retéléchargée à chaque ouverture (audit du 16/12). */}
      {avatar
        ? <CachedImage uri={avatar} style={StyleSheet.absoluteFill} />
        : <Image source={require('../../assets/sports/musculation.jpg')} style={StyleSheet.absoluteFill} resizeMode="cover" />}
      <LinearGradient
        colors={['rgba(10,10,10,0.45)', 'rgba(10,10,10,0)', 'rgba(10,10,10,0.8)', 'rgba(10,10,10,0.97)']}
        locations={[0, 0.2, 0.5, 0.78]}
        style={StyleSheet.absoluteFill}
      />
      {/* Filet intérieur, comme les cartes noires de l'app. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 32, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' }]} />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: pad }}>
        <Image source={require('../../assets/ecriture-reiz-blanc-trim.png')} style={{ width: 66, height: 66 * 318 / 900 }} resizeMode="contain" />
        <View style={{ height: 30, paddingHorizontal: 13, borderRadius: 15, backgroundColor: 'rgba(38,38,40,0.6)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 13, fontFamily: F.semibold }}>{texts?.badge ?? t('shareSheet.cardBadge')}</Text>
        </View>
      </View>

      <View style={{ position: 'absolute', left: pad, right: pad, bottom: pad }}>
        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, fontFamily: F.semibold }} numberOfLines={1}>{texts?.kicker ?? t('shareSheet.cardKicker')}</Text>
        <Text
          style={{ color: '#fff', fontSize: nameSize, lineHeight: Math.round(nameSize * 1.04), fontFamily: F.black, letterSpacing: -0.04 * nameSize, marginTop: 2 }}
          numberOfLines={1}
        >{first}</Text>
        {!!username && <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 15, fontFamily: F.semibold, marginTop: 2 }} numberOfLines={1}>@{username}</Text>}

        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 16, marginTop: Math.round(width * 0.06) }}>
          <View style={{ padding: 9, borderRadius: 18, backgroundColor: '#fafafa' }}>
            <QrCode value={link} size={qr} look="square" logo={require('../../assets/ecriture-reiz-blanc.png')} />
          </View>
          <View style={{ flex: 1, paddingBottom: 2 }}>
            {personal || texts ? (
              <>
                <Text style={{ color: '#fff', fontSize: 18, lineHeight: 19, fontFamily: F.black, letterSpacing: -0.7 }}>{texts?.scan ?? t('shareSheet.cardScan')}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, fontFamily: F.regular, marginTop: 8 }}>{texts?.tagline ?? t('shareSheet.cardTagline')}</Text>
              </>
            ) : (
              <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 14, lineHeight: 19, fontFamily: F.semibold }}>
                {t('shareSheet.scan', { who: username ? `@${username}` : t('shareSheet.me') })}
              </Text>
            )}
          </View>
        </View>
      </View>
    </View>
  );
});

export const InviteCard = forwardRef<View, CardProps>(function InviteCard(props, ref) {
  return CARD_LOOK === 'reiz' ? <ReizCard ref={ref} {...props} /> : <BeRealCard ref={ref} {...props} />;
});

const BeRealCard = forwardRef<View, {
  width: number;
  name: string;
  username?: string | null;
  avatar?: string | null;
  /** Ce que le QR code ouvre : le lien d'invitation personnel (ou l'App Store tant qu'il n'est pas chargé). */
  link: string;
  /** Le lien est personnel : « Scanne pour rejoindre Léa ». Sinon l'ancienne phrase (télécharger puis ajouter). */
  personal: boolean;
  texts?: CardProps['texts'];
}>(function BeRealCard({ width, name, username, avatar, link, personal }, ref) {
  const first = name.trim().split(' ')[0] || t('shareSheet.me');
  return (
    <View ref={ref} collapsable={false} style={{ width, alignItems: 'center' }}>
      <View style={{ width, marginTop: 60, borderRadius: 32, backgroundColor: '#fafafa', alignItems: 'center', paddingTop: 72, paddingBottom: 28 }}>
        <Text style={{ color: '#0a0a0a', fontSize: 24, fontFamily: F.black, letterSpacing: -0.6 }} numberOfLines={1}>{name}</Text>
        {!!username && <Text style={{ color: '#8a8a8a', fontSize: 16, fontFamily: F.semibold, marginTop: 2 }}>@{username}</Text>}
        <View style={{ marginTop: 20 }}>
          <QrCode value={link} size={width - 96} logo={require('../../assets/ecriture-reiz-blanc.png')} />
        </View>
        <Text style={{ color: '#8a8a8a', fontSize: 12, fontFamily: F.semibold, marginTop: 16, textAlign: 'center', paddingHorizontal: 20 }}>
          {personal ? t('shareSheet.scanInvite', { who: first }) : t('shareSheet.scan', { who: username ? `@${username}` : t('shareSheet.me') })}
        </Text>
      </View>
      {/* La photo dépasse du haut de la carte. */}
      <View style={{ position: 'absolute', top: 0, width: 120, height: 120, borderRadius: 60, borderWidth: 4, borderColor: '#fafafa', backgroundColor: '#2a2a2a', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        {avatar ? <CachedImage uri={avatar} style={{ width: 120, height: 120 }} /> : <Text style={{ color: '#fff', fontSize: 44, fontFamily: F.black }}>{(name.trim().charAt(0) || 'R').toUpperCase()}</Text>}
      </View>
    </View>
  );
});

/**
 * Instagram : la carte devient une image (story, post ou message) et le lien personnel est copié, pour le coller en
 * sticker « Lien ». La feuille de partage du téléphone s'ouvre, rien n'est publié sans le geste de la personne.
 * `onCopied` : appelé dès que le lien est dans le presse-papiers, pour afficher « Lien copié ». Renvoie vrai si le
 * partage a été ouvert.
 */
export async function shareInviteCard(card: React.RefObject<View | null>, userId: string, from: string, onCopied?: () => void): Promise<boolean> {
  const { link, personal } = await myInviteLink(userId);
  const c = clipboard();
  if (c) { try { await c.setStringAsync(link); onCopied?.(); } catch {} }
  const sent = () => { track('invite_sent', { channel: 'instagram', from, personal }); };
  try {
    const uri = await captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' });
    // iPhone : la feuille de partage du système dit si la personne a annulé. Avant, un partage annulé comptait quand
    // même comme un envoi (chiffre du back-office gonflé). Android ne le dit pas : on garde l'ancien chemin.
    if (Platform.OS === 'ios') {
      const r = await Share.share({ url: uri });
      if (r.action === Share.dismissedAction) return false;
      sent();
      return true;
    }
    await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('shareSheet.shareInstagram') });
    sent();
    return true;
  } catch {
    // Pas d'image possible (module absent, carte pas prête) : le message et le lien, par la feuille de partage.
    try {
      const r = await Share.share({ message: t('invite.linkText', { link }) });
      if (r.action === Share.dismissedAction) return false;
      sent();
      return true;
    } catch { return false; }
  }
}

/**
 * Carte du profil de quelqu'un d'autre (17/12/2026) : la carte devient une image à poster, et le lien du profil est
 * copié pour le sticker « Lien ». Sans image possible, le message et le lien par la feuille de partage.
 */
export async function shareProfileCard(card: React.RefObject<View | null>, link: string, message: string, onCopied?: () => void): Promise<boolean> {
  const c = clipboard();
  if (c) { try { await c.setStringAsync(link); onCopied?.(); } catch {} }
  try {
    const uri = await captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' });
    await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('shareSheet.shareInstagram') });
    return true;
  } catch {
    try { const r = await Share.share({ message }); return r.action !== Share.dismissedAction; } catch { return false; }
  }
}
