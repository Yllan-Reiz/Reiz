import { cloneElement, ReactElement } from 'react';
import { View, Text, Image, TouchableOpacity, ScrollView, Alert, StyleSheet, StyleProp, ViewStyle, ImageStyle, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Ambassador, AmbassadorCard, useAmbassador } from '../lib/ambassadors';
import { CachedImage } from './CachedImage';
import { VideoPoster } from './VideoPoster';
import { BlurhashImage } from './BlurhashImage';
import { FLAME_RED } from './FlameBadge';
import { GUTTER } from '../constants';
import { F } from '../styles';
import { t } from '../i18n';

// Le sceau des ambassadeurs de Reiz (01/12/2026) : la pastille bleue des comptes certifiés, coche blanche.
// Yllan a fourni le modèle (le sceau bleu d'Instagram) : c'est la seule couleur d'interface de l'app en dehors du
// rouge de la flamme, et c'est voulu, pour qu'on la reconnaisse au premier coup d'œil.
// Qui est ambassadeur : lib/ambassadors.ts (table `ambassadors`, phase 45). Rien ne s'affiche pour les autres.
// L'image se redessine avec design/ambassadeur/sceau.py.

const SEAL = require('../../assets/ambassador-seal.png');

/** Le sceau seul, pour quelqu'un dont on sait déjà qu'il est ambassadeur. */
export function AmbassadorSeal({ size, style }: { size: number; style?: StyleProp<ImageStyle> }) {
  return <Image source={SEAL} accessibilityLabel={t('ambassador.label')} style={[{ width: size, height: size }, style]} />;
}

/** Le sceau si cette personne est ambassadrice, sinon rien. */
export function AmbassadorMark({ userId, size, style }: { userId?: string | null; size: number; style?: StyleProp<ImageStyle> }) {
  const on = useAmbassador(userId);
  if (!on) return null;
  return <AmbassadorSeal size={size} style={style} />;
}

/**
 * Un nom suivi du sceau, sur une ligne : le nom se coupe s'il est trop long, le sceau reste entier.
 *   <WithSeal userId={id} size={15}><Text numberOfLines={1}>{name}</Text></WithSeal>
 * Pour quelqu'un qui n'est pas ambassadeur, l'enfant est rendu tel quel, sans rien autour.
 */
export function WithSeal({ userId, size, gap, style, childStyle, children }: {
  userId?: string | null;
  /** Diamètre du sceau : à peu près la taille du texte du nom. */
  size: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  /** Ajouté au style du nom seulement quand le sceau est affiché (ex. retirer une marge qui l'éloignerait). */
  childStyle?: any;
  children: ReactElement<{ style?: any }>;
}) {
  const on = useAmbassador(userId);
  if (!on) return children;
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: gap ?? Math.max(4, Math.round(size * 0.3)) }, style]}>
      {cloneElement(children, { style: [children.props.style, { flexShrink: 1 }, childStyle] })}
      <AmbassadorSeal size={size} />
    </View>
  );
}

/** Sous le nom, sur un profil : « Ambassadeur Reiz ». La toucher dit en une phrase ce que c'est. */
export function AmbassadorPill({ userId, name }: { userId?: string | null; name: string }) {
  const on = useAmbassador(userId);
  if (!on) return null;
  const explain = () => {
    Haptics.selectionAsync().catch(() => {});
    Alert.alert(t('ambassador.label'), t('ambassador.aboutText', { name }));
  };
  return (
    <TouchableOpacity onPress={explain} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={t('ambassador.label')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10, height: 32, borderRadius: 16, paddingLeft: 8, paddingRight: 14, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' }}>
      <AmbassadorSeal size={18} />
      <Text style={{ color: '#fff', fontSize: 13, fontFamily: F.bold }}>{t('ambassador.label')}</Text>
    </TouchableOpacity>
  );
}

const sectionLabel = { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: F.bold, letterSpacing: 1.5, marginBottom: 6 } as const;
const CARD_GAP = 10;
const CARD_RADIUS = 24;

/**
 * « Ambassadeurs Reiz », dans l'onglet Amis (01/12/2026) : une rangée de grandes cartes, une par ambassadeur à
 * ajouter. C'est ce qui donne à un ambassadeur plus de place qu'à un membre ordinaire.
 * L'idée d'une carte avec la dernière publication en fond vient d'une capture de BeReal envoyée par Yllan. Pour ne
 * pas refaire leur écran, la carte montre ce que Reiz a en propre : la JAUGE de la séance avec ses vrais chiffres
 * (« 8 / 10 km ») et la SÉRIE de semaines validées (la flamme), pas un nombre d'abonnés.
 * `people` : les ambassadeurs qui ne sont ni moi, ni déjà dans mon cercle, ni bloqués, ni écartés. Vide = pas de section.
 * `cards` : leur dernière séance visible et leur série (lib/ambassadors.ts). Sans séance visible : sa photo de profil.
 */
export function AmbassadorsSection({ people, cards, sentIds, onOpen, onAdd, onHide }: {
  people: Ambassador[];
  cards: Record<string, AmbassadorCard>;
  sentIds: Set<string>;
  onOpen: (userId: string) => void;
  onAdd: (userId: string) => void;
  onHide: (userId: string) => void;
}) {
  const { width: winW } = useWindowDimensions();
  if (people.length === 0) return null;
  // Une ou deux cartes : elles tiennent toutes les deux à l'écran. Davantage : la suivante dépasse, on sait qu'on peut glisser.
  const cardW = Math.round(people.length <= 2 ? (winW - GUTTER * 2 - CARD_GAP) / 2 : winW * 0.46);
  const cardH = Math.round(cardW * 1.58);
  // Petit écran (ou texte agrandi du téléphone) : pas de photo de profil à côté du nom, et la jauge sur sa propre ligne.
  const narrow = cardW < 160;
  return (
    <View style={{ marginTop: 26 }}>
      <Text style={[sectionLabel, { paddingHorizontal: GUTTER }]}>{t('ambassador.section')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: CARD_GAP, paddingHorizontal: GUTTER, paddingTop: 4 }}>
        {people.map(a => {
          const sent = sentIds.has(a.id);
          const card = cards[a.id];
          const post = card?.post ?? null;
          const weeks = card?.weeks ?? 0;
          const gauge = post?.gauge ?? null;
          const first = a.full_name.split(' ')[0] || a.full_name;
          return (
            <TouchableOpacity key={a.id} onPress={() => onOpen(a.id)} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={t('feed.profileOf', { name: a.full_name })}
              style={{ width: cardW, height: cardH, borderRadius: CARD_RADIUS, overflow: 'hidden', backgroundColor: '#161616' }}>
              {/* Le fond : sa dernière séance (photo, ou image du début de la vidéo), sinon sa photo de profil. */}
              {post && !post.video && <CachedImage uri={post.media} style={StyleSheet.absoluteFill} resizeMode="cover" />}
              {post?.video && (
                <VideoPoster uri={post.media} style={StyleSheet.absoluteFill}
                  fallback={post.blurhash ? <BlurhashImage hash={post.blurhash} style={StyleSheet.absoluteFill} /> : <LinearGradient colors={['#2c2c2c', '#141414']} style={StyleSheet.absoluteFill} />} />
              )}
              {!post && (a.avatar_url
                ? <CachedImage uri={a.avatar_url} style={StyleSheet.absoluteFill} resizeMode="cover" />
                : <LinearGradient colors={['#2c2c2c', '#141414']} style={StyleSheet.absoluteFill} />)}
              <LinearGradient colors={['rgba(0,0,0,0.3)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.92)']} locations={[0, 0.26, 0.68]} style={StyleSheet.absoluteFill} pointerEvents="none" />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: CARD_RADIUS, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' }]} />

              {/* Sa série : la flamme rouge et le nombre de semaines validées d'affilée. Rien sans série. */}
              {weeks >= 1 && (
                <View pointerEvents="none" accessible accessibilityLabel={t('days.streakWeeks', { n: weeks })}
                  style={{ position: 'absolute', top: 8, left: 8, height: 28, borderRadius: 14, paddingLeft: 8, paddingRight: 10, backgroundColor: 'rgba(0,0,0,0.5)', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name="flame" size={14} color={FLAME_RED} />
                  <Text style={{ color: '#fff', fontSize: 12.5, fontFamily: F.extrabold, letterSpacing: -0.2 }} maxFontSizeMultiplier={1.2}>{t('days.streakWeeks', { n: weeks })}</Text>
                </View>
              )}
              <TouchableOpacity onPress={() => onHide(a.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={t('friendsGlass.hide', { name: a.full_name })}
                style={{ position: 'absolute', top: 8, right: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="close" size={17} color="#fff" />
              </TouchableOpacity>

              <View style={{ position: 'absolute', left: 12, right: 12, bottom: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {!narrow && (a.avatar_url
                    ? <CachedImage uri={a.avatar_url} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#222', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.9)' }} />
                    : (
                      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.9)' }}>
                        <Text style={{ color: '#fff', fontSize: 14, fontFamily: F.bold }}>{a.full_name.charAt(0).toUpperCase()}</Text>
                      </View>
                    ))}
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={{ flexShrink: 1, color: '#fff', fontSize: 16, lineHeight: 20, fontFamily: F.bold }} numberOfLines={1} maxFontSizeMultiplier={1.2}>{first}</Text>
                      <AmbassadorSeal size={15} />
                    </View>
                    {/* Hauteur de ligne fixe : un émoji dans le titre de l'objectif grandissait la ligne et décalait la carte de sa voisine. */}
                    <Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: 12.5, lineHeight: 17, fontFamily: F.regular, marginTop: 1 }} numberOfLines={1} maxFontSizeMultiplier={1.2}>{post?.title || t('ambassador.label')}</Text>
                  </View>
                </View>

                {/* La jauge de sa dernière séance, comme dans le fil : le chiffre en gras, son unité plus grise. */}
                {gauge && (
                  <View style={{ marginTop: 9, flexDirection: narrow ? 'column' : 'row', alignItems: narrow ? 'stretch' : 'center', gap: narrow ? 5 : 8 }}
                    accessible accessibilityLabel={`${gauge.value} ${gauge.unit}`}>
                    {narrow && (
                      <Text style={{ color: '#fff', fontSize: 12.5, lineHeight: 15, fontFamily: F.extrabold, letterSpacing: -0.2, fontVariant: ['tabular-nums'] }} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                        {gauge.value}<Text style={{ color: 'rgba(255,255,255,0.62)', fontFamily: F.semibold }}> {gauge.unit}</Text>
                      </Text>
                    )}
                    <View style={{ flex: narrow ? undefined : 1, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.24)', overflow: 'hidden' }}>
                      <View style={{ width: `${Math.max(gauge.pct, 4)}%`, height: 6, borderRadius: 3, backgroundColor: '#fff' }} />
                    </View>
                    {!narrow && (
                      <Text style={{ color: '#fff', fontSize: 12.5, lineHeight: 15, fontFamily: F.extrabold, letterSpacing: -0.2, fontVariant: ['tabular-nums'] }} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                        {gauge.value}<Text style={{ color: 'rgba(255,255,255,0.62)', fontFamily: F.semibold }}> {gauge.unit}</Text>
                      </Text>
                    )}
                  </View>
                )}

                <TouchableOpacity onPress={() => onAdd(a.id)} disabled={sent} activeOpacity={0.85} accessibilityRole="button"
                  accessibilityLabel={sent ? t('friendsGlass.requestSent') : t('friendsGlass.addName', { name: a.full_name })}
                  style={{ height: 40, borderRadius: 20, marginTop: 10, backgroundColor: sent ? 'rgba(255,255,255,0.16)' : '#fff', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: sent ? 'rgba(255,255,255,0.75)' : '#000', fontSize: 14.5, fontFamily: F.extrabold }} maxFontSizeMultiplier={1.2}>{sent ? t('friendsGlass.sent') : t('friends.add')}</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}
