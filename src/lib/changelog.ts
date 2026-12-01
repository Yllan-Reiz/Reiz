import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { t } from '../i18n';
import { FEATURES } from './features';

// Nouveautés montrées UNE SEULE FOIS, dans une page qui s'ouvre au lancement de l'app après une mise
// à jour (voir components/WhatsNewModal.tsx).
// À chaque mise à jour ou nouveau build : changer `id` (c'est lui qui déclenche l'affichage) et réécrire `items`
// (textes dans i18n, bloc `changelog`, dans les 4 langues).
// `video` : adresse d'une courte vidéo de présentation (mp4), affichée en haut de la page.
// Laisser null tant qu'il n'y en a pas. `videoRatio` = largeur / hauteur (9 / 16 = vertical).
export const CHANGELOG: {
  id: string;
  title: string;
  subtitle: string;
  items: { emoji: string; title: string; text: string }[];
  video: string | null;
  videoRatio?: number;
} = {
  // Mise à jour du 30/11/2026 (audit, AUDIT-2026-11-30.md) : photos et vidéos plus nettes, écrans plus rapides,
  // navigation fluide et import vidéo rapide. Les deux dernières lignes ne s'affichent que là où la fonction est
  // allumée : la navigation fluide est coupée sur Android, l'import rapide n'existe que sur iPhone.
  // Fiche d'avant (build 1.6.0) : id 'maj-1.9-rythme', lignes v19rhythm et v19photo.
  // Mise à jour du 01/12/2026 : stickers de story. Là où ils sont éteints (Android), la fiche du 30/11 reste telle
  // quelle, avec son identifiant : personne n'y revoit une page déjà lue.
  // Mise à jour du 01/12/2026 au soir : les ambassadeurs (sceau bleu, séances publiques dans le fil, suggestions).
  // Fiche d'avant : id 'maj-2.1-stickers' (lignes v21) là où les stickers sont allumés, 'maj-2.0-net' (lignes v20)
  // ailleurs. Avec l'interrupteur `ambassadors` éteint, ces deux fiches reviennent telles quelles, sous leur identifiant.
  id: FEATURES.ambassadors ? 'maj-2.2-ambassadeurs' : FEATURES.storyStickers ? 'maj-2.1-stickers' : 'maj-2.0-net',
  title: t('changelog.title'),
  subtitle: t('changelog.subtitle'),
  video: null,
  items: FEATURES.ambassadors ? [
    { emoji: '', title: t('changelog.v22ambTitle'), text: t('changelog.v22ambText') },
    { emoji: '', title: t('changelog.v22addTitle'), text: t('changelog.v22addText') },
  ] : FEATURES.storyStickers ? [
    { emoji: '', title: t('changelog.v21stickersTitle'), text: t('changelog.v21stickersText') },
    { emoji: '', title: t('changelog.v21calendarTitle'), text: t('changelog.v21calendarText') },
  ] : [
    ...(FEATURES.hdMedia ? [{ emoji: '', title: t('changelog.v20sharpTitle'), text: t('changelog.v20sharpText') }] : []),
    { emoji: '', title: t('changelog.v20fastTitle'), text: t('changelog.v20fastText') },
    ...(FEATURES.smoothNav ? [{ emoji: '', title: t('changelog.v20backTitle'), text: t('changelog.v20backText') }] : []),
    ...(FEATURES.fastVideoImport && Platform.OS === 'ios' ? [{ emoji: '', title: t('changelog.v20importTitle'), text: t('changelog.v20importText') }] : []),
  ],
};

const KEY = 'reiz.changelog.seen';

export async function changelogUnseen(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(KEY)) !== CHANGELOG.id; } catch { return false; }
}

export async function markChangelogSeen(): Promise<void> {
  try { await AsyncStorage.setItem(KEY, CHANGELOG.id); } catch {}
}
