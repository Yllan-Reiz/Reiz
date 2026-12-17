import { useState, useEffect, useMemo, useRef, Children, ReactNode } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Image, Modal, Platform, StyleSheet, Animated, Easing, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Update, Objective } from '../lib/types';
import { isVideo } from '../lib/storage';
import { num } from '../lib/helpers';
import { GUTTER, dayKeysFor, currentWeekKeys, hasSchedule, DAY_LETTERS } from '../constants';
import { badgeImage } from '../lib/badgeImages';
import { BADGE_RULES, MAX_LEVEL } from '../lib/badgeLevels';
import { VideoPoster } from './VideoPoster';
import { CachedImage } from './CachedImage';
import { GlassSurface } from './GlassSurface';
import { DuoStats } from '../lib/duo';
import { s, F } from '../styles';
import { isRhythm, rhythmLine, deadlineLabel } from '../lib/goal';
import { t, tp, unitLabel, formatDate, dirIcon } from '../i18n';
import { useScreenActive } from '../lib/screenActive';
import { loadRaces, loadRuns, raceStats, clock, type Race, type RaceStats } from '../lib/race';
import { FEATURES } from '../lib/features';

// ============================================================
// Badges : calculés à partir des posts et objectifs, rien en base.
// Le même calcul tourne sur ton profil et sur celui de tes amis, donc
// ton cercle voit exactement les mêmes badges que toi.
// ============================================================

// `level` va de 0 (pas encore gagné) à 6. `earned` = niveau 1 atteint. `desc` décrit le PROCHAIN
// palier (ou le dernier, au niveau maximum). `progress` = avancement vers ce palier (« 7/10 j »).
export type Badge = {
  id: string; emoji: string; title: string; desc: string; earned: boolean; progress?: string;
  level: number; value: number; next: number | null; color: string;
  /** Badge sans niveaux, qui ne se gagne pas (Pionnier) : jamais montré grisé, ni pastille ni jauge. */
  special?: boolean;
};

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Plus longue série de jours consécutifs avec au moins un post. */
export function bestStreak(posts: Update[]): number {
  const days = [...new Set(posts.map(p => dayKey(p.created_at)))].sort();
  let best = 0, run = 0, prev: Date | null = null;
  days.forEach(k => {
    const d = new Date(`${k}T12:00:00`);
    run = prev && Math.round((d.getTime() - prev.getTime()) / 86400000) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  });
  return best;
}

// Un rythme hebdo (phase 31) n'est atteint qu'à l'échéance, jamais en passant la cible.
export const isCompleted = (o: Objective & { is_completed?: boolean | null }) =>
  !!o.is_completed || (!isRhythm(o) && o.target_value > 0 && o.current_value >= o.target_value);

const BADGE_META: { id: string; emoji: string; title: string }[] = [
  { id: 'first', emoji: '🌱', title: t('badgeNames.first') },
  { id: 's3', emoji: '🔥', title: t('badgeNames.s3') },
  { id: 's7', emoji: '⚡', title: t('badgeNames.s7') },
  { id: 'goal', emoji: '🏆', title: t('badgeNames.goal') },
  { id: 'p10', emoji: '📸', title: t('badgeNames.p10') },
  { id: 'video', emoji: '🎬', title: t('badgeNames.video') },
  { id: 'duo', emoji: '🤝', title: t('badgeNames.duo') },
  { id: 'duo5', emoji: '👯', title: t('badgeNames.duo5') },
  { id: 'early', emoji: '🌅', title: t('badgeNames.early') },
  { id: 'night', emoji: '🌙', title: t('badgeNames.night') },
  { id: 's30', emoji: '👑', title: t('badgeNames.s30') },
  { id: 'p50', emoji: '💯', title: t('badgeNames.p50') },
];

/** Le badge des membres de la bêta (src/lib/pioneers.ts) : en tête, quand la personne en est. */
const PIONEER_BADGE = (): Badge => ({
  id: 'pioneer', emoji: '🚩', title: t('badgeNames.pioneer'), desc: t('badges.pioneer'),
  earned: true, level: 1, value: 1, next: null, color: '#f2d7a0', special: true,
});

export function computeBadges(posts: Update[], objectives: Objective[], pioneer = false): Badge[] {
  return [...(pioneer ? [PIONEER_BADGE()] : []), ...computeLevelBadges(posts, objectives)];
}

function computeLevelBadges(posts: Update[], objectives: Objective[]): Badge[] {
  const n = posts.length;
  const streak = bestStreak(posts);
  const hour = (p: Update) => new Date(p.created_at).getHours();
  const duos = posts.filter(p => (p.with_user_ids || []).length > 0).length;
  // Ce que chaque badge mesure ; les paliers de chacun sont dans lib/badgeLevels.ts.
  const metric: Record<string, number> = {
    first: n, s3: streak, s7: streak, s30: streak, p10: n, p50: n,
    goal: objectives.filter(isCompleted).length,
    video: posts.filter(p => isVideo(p.photo_url)).length,
    duo: duos, duo5: duos,
    early: posts.filter(p => hour(p) < 8).length,
    night: posts.filter(p => hour(p) >= 22).length,
  };
  return BADGE_META.map(m => {
    const rule = BADGE_RULES[m.id];
    const value = metric[m.id];
    const level = rule.steps.filter(step => value >= step).length;
    const next = level < MAX_LEVEL ? rule.steps[level] : null;
    return {
      ...m,
      desc: rule.say(next ?? rule.steps[MAX_LEVEL - 1]),
      earned: level >= 1,
      level, value, next, color: rule.color,
      progress: next != null ? `${Math.min(value, next)}/${next}${rule.unit ?? ''}` : undefined,
    };
  });
}

/** Bandeau de badges. Sur ton profil, les badges à débloquer sont grisés ; chez un ami, seuls les gagnés s'affichent. */
export function BadgesStrip({ badges, own, grid, noTitle }: { badges: Badge[]; own: boolean; grid?: boolean; noTitle?: boolean }) {
  const [open, setOpen] = useState<Badge | null>(null);
  const earned = badges.filter(b => b.earned);
  const shown = own ? [...earned, ...badges.filter(b => !b.earned)] : earned;
  return (
    <View>
      {!noTitle && <Text style={s.sectionTitle}>{t('profileSec.badgesCount', { n: earned.length, total: badges.length })}</Text>}
      {shown.length === 0 ? (
        <Text style={{ color: '#8a8a8a', fontSize: 13, marginBottom: 8 }}>{t('profileSec.noBadge')}</Text>
      ) : grid ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
          {shown.map(b => (
            <TouchableOpacity key={b.id} activeOpacity={0.7} style={{ width: '33.33%', alignItems: 'center' }} onPress={() => setOpen(b)}
              accessibilityLabel={badgeLabel(b)}>
              <BadgeImage b={b} size={92} />
              <Text numberOfLines={2} style={{ color: b.earned ? '#ddd' : '#666', fontSize: 11, fontFamily: F.bold, textAlign: 'center', marginTop: 2 }}>{b.title}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: GUTTER }}>
          {shown.map(b => (
            <TouchableOpacity
              key={b.id}
              activeOpacity={0.7}
              style={{ width: 76, alignItems: 'center' }}
              onPress={() => setOpen(b)}
              accessibilityLabel={badgeLabel(b)}
            >
              <BadgeImage b={b} size={72} />
              <Text numberOfLines={2} style={{ color: b.earned ? '#ddd' : '#666', fontSize: 10, fontFamily: F.bold, textAlign: 'center', marginTop: 2 }}>{b.title}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
      <BadgeDetail badge={open} onClose={() => setOpen(null)} />
    </View>
  );
}

const badgeLabel = (b: Badge) => (b.special ? b.title : b.earned ? t('profileSec.badgeLevelA11y', { title: b.title, level: b.level, max: MAX_LEVEL }) : t('profileSec.badgeLockedA11y', { title: b.title }));

/** L'image du badge, avec en bas à droite une pastille de la couleur du badge qui porte son niveau. */
function BadgeImage({ b, size }: { b: Badge; size: number }) {
  return (
    <View style={{ width: size, height: size }}>
      <Image source={badgeImage(b.id, Math.max(1, b.level))} style={{ width: size, height: size, opacity: b.earned ? 1 : 0.22 }} resizeMode="contain" />
      {b.earned && !b.special && (
        <View style={{ position: 'absolute', right: 0, bottom: 0, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: b.color, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#0a0a0a' }}>
          <Text style={{ color: '#000', fontSize: 11, fontFamily: F.black }}>{b.level}</Text>
        </View>
      )}
    </View>
  );
}

/** Fiche d'un badge : grand visuel, niveau sur 6, prochain palier, et où tu en es. */
function BadgeDetail({ badge, onClose }: { badge: Badge | null; onClose: () => void }) {
  if (!badge) return null;
  const maxed = badge.next == null;
  const ratio = maxed ? 1 : Math.min(1, badge.value / (badge.next as number));
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity activeOpacity={1} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.78)', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
        <TouchableOpacity activeOpacity={1} style={{ width: '100%', maxWidth: 340, backgroundColor: '#111', borderRadius: 28, borderWidth: 1, borderColor: '#1f1f1f', alignItems: 'center', padding: 24 }}>
          <Image source={badgeImage(badge.id, Math.max(1, badge.level))} style={{ width: 170, height: 170, opacity: badge.earned ? 1 : 0.3 }} resizeMode="contain" />
          <Text style={{ color: '#fff', fontSize: 22, fontFamily: F.black, letterSpacing: -0.5, marginTop: 6 }}>{badge.title}</Text>
          {badge.special ? (
            <Text style={{ color: '#aaa', fontSize: 14, fontFamily: F.regular, textAlign: 'center', lineHeight: 21, marginTop: 10 }}>{badge.desc}</Text>
          ) : <>
          {/* 6 segments : un par niveau, remplis dans la couleur du badge. */}
          <View style={{ flexDirection: 'row', gap: 5, marginTop: 12 }}>
            {Array.from({ length: MAX_LEVEL }, (_, i) => (
              <View key={i} style={{ width: 24, height: 6, borderRadius: 3, backgroundColor: i < badge.level ? badge.color : '#262626' }} />
            ))}
          </View>
          <Text style={{ color: badge.earned ? '#fff' : '#888', fontSize: 13, fontFamily: F.bold, marginTop: 10 }}>
            {badge.earned ? t('profileSec.levelOf', { level: badge.level, max: MAX_LEVEL }) : t('profileSec.locked')}
          </Text>
          <Text style={{ color: '#aaa', fontSize: 14, fontFamily: F.regular, textAlign: 'center', lineHeight: 21, marginTop: 10 }}>
            {maxed ? t('profileSec.maxed') : `${badge.earned ? t('profileSec.nextLevel', { level: badge.level + 1 }) : ''}${badge.desc}`}
          </Text>
          {!maxed && (
            <>
              <View style={{ width: '100%', height: 8, borderRadius: 4, backgroundColor: '#222', marginTop: 18, overflow: 'hidden' }}>
                <View style={{ width: `${ratio * 100}%`, height: '100%', backgroundColor: badge.color, borderRadius: 4 }} />
              </View>
              <Text style={{ color: '#888', fontSize: 13, fontFamily: F.semibold, marginTop: 10 }}>
                {badge.progress ? t('profileSec.whereYouAre', { progress: badge.progress }) : ''}
              </Text>
            </>
          )}
          </>}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

// ============================================================
// Briques communes à ton profil et à celui de tes amis : tout le monde a le même.
// DA : iOS 26 Liquid Glass. Photo plein écran, bulles de verre, cartes qui se chevauchent.
// ============================================================

/**
 * Photo de profil FIXE derrière toute la page. En haut elle est nette, en plein écran, fondue vers
 * le noir ; dès qu'on fait défiler, la page passe devant et la photo se floute et s'assombrit.
 * `scrollY` = la position de défilement de la page (Animated.Value branchée sur onScroll).
 */
export function ProfileBackdrop({ avatarUrl, scrollY, height }: { avatarUrl: string | null; scrollY: Animated.Value; height: number }) {
  // Le fondu net → flou se fait sur la première moitié de la hauteur de la photo.
  const end = Math.max(120, height * 0.5);
  const toBlur = scrollY.interpolate({ inputRange: [0, end], outputRange: [0, 1], extrapolate: 'clamp' });
  const toSharp = scrollY.interpolate({ inputRange: [0, end], outputRange: [1, 0], extrapolate: 'clamp' });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* Photo floutée et assombrie, sur tout l'écran : elle apparaît quand on défile. */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: toBlur }]}>
        {avatarUrl
          ? <CachedImage uri={avatarUrl} blurRadius={Platform.OS === 'ios' ? 30 : 16} style={StyleSheet.absoluteFill} resizeMode="cover" />
          : <LinearGradient colors={['#2a2a2a', '#0a0a0a']} style={StyleSheet.absoluteFill} />}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,10,10,0.72)' }]} />
      </Animated.View>
      {/* Photo nette en haut, qui s'efface au fil du défilement. */}
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, height, opacity: toSharp }}>
        {avatarUrl
          ? <CachedImage uri={avatarUrl} style={StyleSheet.absoluteFill} />
          : <LinearGradient colors={['#3a3a3a', '#141414']} style={StyleSheet.absoluteFill} />}
        <LinearGradient colors={['rgba(10,10,10,0.7)', 'rgba(10,10,10,0)']} locations={[0, 0.28]} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(10,10,10,0)', 'rgba(10,10,10,0.55)', '#0a0a0a']} locations={[0.38, 0.72, 1]} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

/**
 * Fond de page « verre » pour les onglets qui n'ont pas de grande photo (objectifs) : ta photo de profil,
 * floutée et assombrie, derrière tout l'écran. C'est ce fond qui fait ressortir le verre des cartes.
 */
export function GlassBackdrop({ avatarUrl }: { avatarUrl: string | null }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {avatarUrl
        ? <CachedImage uri={avatarUrl} blurRadius={Platform.OS === 'ios' ? 30 : 16} style={StyleSheet.absoluteFill} resizeMode="cover" />
        : <LinearGradient colors={['#2a2a2a', '#0a0a0a']} style={StyleSheet.absoluteFill} />}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,10,10,0.62)' }]} />
      <LinearGradient colors={['rgba(10,10,10,0.55)', 'rgba(10,10,10,0)']} locations={[0, 0.25]} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** Tête de page : un espace transparent de la hauteur de la photo, qui porte nom, boutons et bulle de stats par-dessus. */
export function ProfileHero({ height, children }: { height: number; children?: React.ReactNode }) {
  return <View style={{ height, justifyContent: 'flex-end', alignItems: 'center' }}>{children}</View>;
}

/** Rond de verre avec une icône (réglages, retour, menu, appareil photo). */
export function GlassIconButton({ icon, onPress, label, style }: { icon: any; onPress: () => void; label: string; style?: any }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityLabel={label} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={style}>
      <GlassSurface radius={20} variant="clear" style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={dirIcon(icon)} size={20} color="#fff" />
      </GlassSurface>
    </TouchableOpacity>
  );
}

/** Une seule bulle de verre à trois zones (comme « Going / Not Going / Maybe ») : série, posts, amis. */
export function StatBubble({ items, tinted }: { items: { value: string; label: string; onPress?: () => void; icon?: ReactNode }[]; tinted?: boolean }) {
  return (
    <GlassSurface radius={26} tintColor={tinted ? 'rgba(255,255,255,0.08)' : undefined} style={{ alignSelf: 'stretch', marginHorizontal: GUTTER, marginTop: 22 }}>
      {tinted && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' }]} />}
      <View style={{ flexDirection: 'row', paddingVertical: 14 }}>
        {items.map((x, i) => (
          <TouchableOpacity key={x.label} style={{ flex: 1, alignItems: 'center', borderStartWidth: i ? 1 : 0, borderStartColor: 'rgba(255,255,255,0.16)' }} activeOpacity={x.onPress ? 0.7 : 1} onPress={x.onPress} disabled={!x.onPress}>
            {x.icon
              ? <View style={{ flexDirection: 'row', alignItems: 'center' }}><Text style={{ fontSize: 22, fontFamily: F.black, color: '#fff' }}>{x.value}</Text>{x.icon}</View>
              : <Text style={{ fontSize: 22, fontFamily: F.black, color: '#fff' }}>{x.value}</Text>}
            <Text style={{ fontSize: 10, color: 'rgba(255,255,255,0.65)', fontFamily: F.bold, marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.8 }}>{x.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </GlassSurface>
  );
}

export function CountPill({ n }: { n: number }) {
  return (
    <View style={{ backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 11, minWidth: 24, height: 22, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontSize: 12, fontFamily: F.bold }}>{n}</Text>
    </View>
  );
}

/** Titre de section avec sa pastille de compteur (« Badges 8 »). */
export function SectionHeader({ title, count, style }: { title: string; count?: number; style?: any }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }, style]}>
      <Text style={{ color: '#fff', fontSize: 18, fontFamily: F.bold }}>{title}</Text>
      {count !== undefined && <CountPill n={count} />}
    </View>
  );
}

/** Bulle « À propos » : texte centré dans une carte de verre. */
export function AboutBubble({ children }: { children: React.ReactNode }) {
  return (
    <GlassSurface radius={28} style={{ marginHorizontal: GUTTER, marginTop: 14 }}>
      <View style={{ padding: 18 }}>{children}</View>
    </GlassSurface>
  );
}

/**
 * « Vous deux » : le binôme d'entraînement avec cet ami. Duos validés, série de semaines
 * d'affilée, dernier duo, et un bouton pour en lancer un tout de suite.
 */
export function DuoBubble({ name, stats, onInvite }: { name: string; stats: DuoStats | null; onInvite: () => void }) {
  if (!stats) return null;
  const none = stats.validated === 0;
  const last = stats.last ? formatDate(stats.last, { day: 'numeric', month: 'short' }) : '';
  return (
    <GlassSurface radius={28} style={{ marginHorizontal: GUTTER, marginTop: 14 }}>
      <View style={{ padding: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 }}>{t('profileSec.youTwo')}</Text>
          {stats.weeks > 0 && (
            <View style={{ backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 12, paddingHorizontal: 10, height: 26, justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 12, fontFamily: F.bold }}>{tp('profileSec.weeksStreak', stats.weeks)}</Text>
            </View>
          )}
        </View>
        {none ? (
          <Text style={{ color: '#fff', fontSize: 15, lineHeight: 22, fontFamily: F.regular, marginTop: 10 }}>
            {t('profileSec.noDuo', { name })}
          </Text>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 }}>
            <Text style={{ color: '#fff', fontSize: 40, fontFamily: F.black, letterSpacing: -1.2 }}>
              {stats.validated}<Text style={{ fontSize: 16, fontFamily: F.semibold, color: 'rgba(255,255,255,0.65)', letterSpacing: 0 }}>{'  ' + tp('profileSec.duosValidated', stats.validated)}</Text>
            </Text>
            {!!last && <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: F.semibold, marginBottom: 7 }}>{t('profileSec.lastOn', { date: last })}</Text>}
          </View>
        )}
        <TouchableOpacity onPress={onInvite} activeOpacity={0.85} style={{ backgroundColor: '#fff', borderRadius: 16, paddingVertical: 13, alignItems: 'center', marginTop: 14 }}>
          <Text style={{ color: '#000', fontSize: 14, fontFamily: F.extrabold }}>{none ? t('profileSec.proposeDuo', { name }) : t('profileSec.newDuo', { name })}</Text>
        </TouchableOpacity>
      </View>
    </GlassSurface>
  );
}

/**
 * Rangée de badges (comme « Collections 8 ») : les badges gagnés d'abord, puis un rond
 * de verre « > » qui ouvre la collection complète.
 */
export function BadgesSection({ badges, own }: { badges: Badge[]; own: boolean }) {
  const [all, setAll] = useState(false);
  const insets = useSafeAreaInsets();
  const earned = badges.filter(b => b.earned);
  const row = own ? [...earned, ...badges.filter(b => !b.earned)] : earned;
  return (
    <View style={{ marginTop: 26 }}>
      <SectionHeader title={t('profileSec.badges')} count={earned.length} style={{ paddingHorizontal: GUTTER }} />
      {row.length === 0 ? (
        <Text style={{ color: '#8a8a8a', fontSize: 13, paddingHorizontal: GUTTER }}>{t('profileSec.noBadge')}</Text>
      ) : (
        <BadgesStripRow badges={row} onAll={() => setAll(true)} />
      )}
      <Modal visible={all} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setAll(false)}>
        <View style={{ flex: 1, backgroundColor: '#0a0a0a', paddingTop: insets.top }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, height: 56, justifyContent: 'space-between' }}>
            <Text style={{ color: '#fff', fontSize: 22, fontFamily: F.black }}>{t('profileSec.badges')} {earned.length}/{badges.length}</Text>
            <GlassIconButton icon="close" label={t('common.close')} onPress={() => setAll(false)} />
          </View>
          <ScrollView contentContainerStyle={{ padding: GUTTER, paddingBottom: insets.bottom + 40 }}>
            <BadgesStrip badges={badges} own={own} grid noTitle />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

function BadgesStripRow({ badges, onAll }: { badges: Badge[]; onAll: () => void }) {
  const [open, setOpen] = useState<Badge | null>(null);
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: GUTTER, alignItems: 'center' }}>
        {badges.map(b => (
          <TouchableOpacity key={b.id} activeOpacity={0.75} onPress={() => setOpen(b)} accessibilityLabel={badgeLabel(b)}>
            <BadgeImage b={b} size={72} />
          </TouchableOpacity>
        ))}
        <TouchableOpacity onPress={onAll} activeOpacity={0.8} accessibilityLabel={t('profileSec.seeAllBadges')}>
          <GlassSurface radius={32} style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={dirIcon('chevron-forward')} size={22} color="#fff" />
          </GlassSurface>
        </TouchableOpacity>
      </ScrollView>
      <BadgeDetail badge={open} onClose={() => setOpen(null)} />
    </>
  );
}

/**
 * Carrousel « apesanteur » : les cartes se chevauchent et réagissent au défilement.
 *  1. Profondeur : la carte au bord est droite, celles qui arrivent sont inclinées et plus
 *     basses, celles qui partent se redressent, avec un léger zoom.
 *  2. Inertie : en balayant vite, les cartes se balancent dans le sens du mouvement puis
 *     reviennent doucement, comme suspendues.
 *  3. Flottement : au repos, chaque carte monte et descend très légèrement, en décalé.
 * Tout passe par le pilote natif : aucune saccade, même sur un profil chargé.
 */
const CAROUSEL_BATCH = 12;

function FloatyCarousel({ cardW, overlap, paddingTop, paddingBottom, children }: {
  cardW: number; overlap: number; paddingTop: number; paddingBottom: number; children: ReactNode;
}) {
  const step = cardW - overlap;
  const x = useRef(new Animated.Value(0)).current;
  const swing = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  const last = useRef({ x: 0, t: Date.now() });
  // Les cartes arrivent par paquets (audit du 30/11/2026). Avant, un profil de 90 séances montait 90 cartes d'un coup :
  // 90 photos demandées en même temps, 180 verres et 90 animations, pour 2 cartes visibles. Les suivantes se montent
  // quand on approche du bout de celles déjà là.
  const [shown, setShown] = useState(CAROUSEL_BATCH);
  const shownRef = useRef(CAROUSEL_BATCH);

  // Navigation fluide (30/11/2026) : un profil peut rester monté sans être à l'écran (onglet gardé en mémoire, profil
  // recouvert par un autre). Le flottement s'arrête alors, et reprend au retour. Sans la navigation fluide, `onScreen`
  // vaut toujours vrai : la boucle tourne comme avant.
  const onScreen = useScreenActive();
  useEffect(() => {
    if (!onScreen) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [bob, onScreen]);

  const onScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
    useNativeDriver: true,
    listener: (e: any) => {
      const off = e.nativeEvent.contentOffset.x;
      const now = Date.now();
      const v = (off - last.current.x) / Math.max(now - last.current.t, 1); // px par ms
      last.current = { x: off, t: now };
      if (off > (shownRef.current - 4) * step) { shownRef.current += CAROUSEL_BATCH; setShown(shownRef.current); }
      // La vitesse donne l'amplitude du balancement, puis un ressort le ramène à zéro.
      swing.setValue(Math.max(-1, Math.min(1, v / 1.6)));
      Animated.spring(swing, { toValue: 0, stiffness: 55, damping: 6, mass: 1, useNativeDriver: true }).start();
    },
  }), [x, swing, step]);

  const swingRot = swing.interpolate({ inputRange: [-1, 1], outputRange: ['7deg', '-7deg'] });
  const cards = Children.toArray(children).slice(0, shown);

  return (
    <Animated.ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={onScroll}
      decelerationRate="fast"
      snapToInterval={step}
      snapToAlignment="start"
      contentContainerStyle={{ paddingLeft: GUTTER, paddingRight: GUTTER + 40, paddingTop, paddingBottom }}
      style={{ overflow: 'visible' }}
    >
      {cards.map((card, i) => {
        const range = [(i - 2) * step, (i - 1) * step, i * step, (i + 1) * step];
        const rotate = x.interpolate({ inputRange: range, outputRange: ['-6deg', '-4deg', '0deg', '5deg'], extrapolate: 'clamp' });
        const lift = x.interpolate({ inputRange: range, outputRange: [30, 26, 0, 14], extrapolate: 'clamp' });
        const scale = x.interpolate({ inputRange: range, outputRange: [0.96, 0.98, 1, 0.95], extrapolate: 'clamp' });
        const float = bob.interpolate({ inputRange: [0, 1], outputRange: i % 2 ? [3, -3] : [-3, 3] });
        return (
          <Animated.View
            key={i}
            style={{ width: cardW, marginLeft: i ? -overlap : 0, zIndex: i, transform: [{ translateY: lift }, { translateY: float }, { scale }, { rotate }, { rotate: swingRot }] }}
          >
            {card}
          </Animated.View>
        );
      })}
    </Animated.ScrollView>
  );
}

/**
 * Objectifs en cours : des cartes de verre qui se chevauchent, la suivante inclinée,
 * comme les cartes de la référence. Valeur en haut à gauche, emoji dans un rond de verre
 * en haut à droite, titre en grand en bas.
 */
/**
 * La semaine d'un objectif : 7 pastilles L M M J V S D.
 * Plein = tu t'es entraîné ce jour-là. Contour = jour prévu (en attente ou manqué). Estompé = repos.
 * `perWeek` (rythme, 1.4) : tous les jours se valent, seul le total compte. Plein = séance faite, contour =
 * aujourd'hui, et la ligne du bas dit ce qu'il reste à faire cette semaine.
 */
export function WeekTracker({ days, done, everyDay, perWeek }: { days: number[]; done: Set<string>; everyDay?: boolean; perWeek?: number | null }) {
  const keys = currentWeekKeys();
  const todayKey = new Date().toDateString();
  const planned = days.length;
  const free = !!perWeek && perWeek > 0;
  const doneCount = (free ? [1, 2, 3, 4, 5, 6, 7] : days).filter(d => done.has(keys[d - 1])).length;
  const left = free ? Math.max(0, perWeek! - doneCount) : 0;
  return (
    <View style={{ marginTop: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {keys.map((k, i) => {
          const hit = done.has(k);
          const isToday = k === todayKey;
          const scheduled = free ? isToday : days.includes(i + 1);
          return (
            <View
              key={k}
              style={{
                width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center',
                backgroundColor: hit ? '#fff' : 'transparent',
                borderWidth: scheduled && !hit ? 1.5 : 0,
                borderColor: isToday ? '#fff' : 'rgba(255,255,255,0.4)',
              }}
            >
              <Text style={{ color: hit ? '#000' : scheduled ? '#fff' : free ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.28)', fontSize: 10, fontFamily: F.extrabold }}>{DAY_LETTERS[i]}</Text>
            </View>
          );
        })}
      </View>
      <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontFamily: F.semibold, marginTop: 10 }} numberOfLines={1}>{free ? (left === 0 ? t('profileSec.weekDone') : tp('profileSec.weekLeft', left)) : everyDay ? tp('profileSec.daysThisWeek', doneCount) : tp('profileSec.sessionsThisWeek', planned, { done: doneCount })}</Text>
    </View>
  );
}

export function GoalCards({ items, activity, onPress }: {
  items: Objective[]; activity: Record<string, Set<string>>; onPress?: (o: Objective) => void;
}) {
  // Objectif course (phase 57) : l'épreuve et les sorties, pour montrer le chiffre qui parle au coureur.
  // Les deux lectures partent ensemble (avant : l'une après l'autre), et se refont quand un objectif avance ou
  // qu'un jour de séance s'ajoute : une nouvelle sortie met enfin à jour le meilleur temps ou la plus longue sortie.
  const ids = items.map(o => o.id).join(',');
  const sig = ids + '|' + items.map(o => o.current_value).join(',') + '|' + Object.values(activity).reduce((n, d) => n + d.size, 0);
  const [race, setRace] = useState<Record<string, { race: Race; stats: RaceStats }>>({});
  useEffect(() => {
    if (!FEATURES.raceGoal || !ids) return;
    let live = true;
    (async () => {
      const all = ids.split(',');
      const [r, runs] = await Promise.all([loadRaces(all), loadRuns(all)]);
      const rid = Object.keys(r);
      if (live) setRace(Object.fromEntries(rid.map(id => [id, { race: r[id], stats: raceStats(r[id], runs[id] || []) }])));
    })().catch(() => {});
    return () => { live = false; };
  }, [sig]);
  if (items.length === 0) return null;
  const week = dayKeysFor(7);
  return (
    <FloatyCarousel cardW={236} overlap={30} paddingTop={10} paddingBottom={44}>
      {items.map((o, i) => {
        const rc = race[o.id];
        // Temps visé et déjà un temps sur la distance : le meilleur temps. Sinon la plus longue sortie vers la distance.
        const head = rc ? (rc.race.min != null && rc.stats.best != null
          ? { big: clock(rc.stats.best), small: ` / ${clock(rc.race.min)}`, sub: t('race.best', { dist: `${fmtNum(rc.race.km)} km` }) }
          : { big: fmtNum(rc.stats.longest ?? 0), small: ` / ${fmtNum(rc.race.km)} km`, sub: rc.stats.longest ? t('race.longest') : t('race.none') }) : null;
        const pct = o.target_value > 0 ? Math.min(Math.round((o.current_value / o.target_value) * 100), 100) : 0;
        const inPct = o.unit === '%';
        const set = activity[o.id] || new Set<string>();
        const doneWeek = week.filter(d => set.has(d)).length;
        const vis = VIS_ICON[o.visibility] || VIS_ICON.friends;
        return (
          <TouchableOpacity
            key={o.id}
            activeOpacity={onPress ? 0.9 : 1}
            onPress={onPress ? () => onPress(o) : undefined}
            style={{ width: 236, height: 258 }}
          >
            <GlassSurface radius={32} style={{ flex: 1 }}>
              <View style={{ flex: 1, padding: 18, justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  {head ? (
                    <View style={{ flexShrink: 1 }}>
                      <Text style={{ color: '#fff', fontSize: 24, fontFamily: F.black, letterSpacing: -0.5 }} numberOfLines={1}>{head.big}<Text style={{ fontSize: 14, fontFamily: F.semibold, color: 'rgba(255,255,255,0.65)' }}>{head.small}</Text></Text>
                      <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, fontFamily: F.semibold, marginTop: 1 }} numberOfLines={1}>{head.sub}</Text>
                    </View>
                  ) : (
                  <View>
                    <Text style={{ color: '#fff', fontSize: 24, fontFamily: F.black, letterSpacing: -0.5 }}>{inPct ? `${pct}%` : fmtNum(o.current_value)}{!inPct && <Text style={{ fontSize: 14, fontFamily: F.semibold, color: 'rgba(255,255,255,0.65)' }}>{` / ${fmtNum(o.target_value)}`}</Text>}</Text>
                    <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, fontFamily: F.semibold, marginTop: 1 }}>{inPct ? t('profileSec.ofGoal') : unitLabel(o.unit)}</Text>
                  </View>
                  )}
                </View>
                <View>
                  <Text style={{ color: '#fff', fontSize: 25, fontFamily: F.black, letterSpacing: -0.6, lineHeight: 29 }} numberOfLines={2}>{o.title}</Text>
                  {isRhythm(o) && !isCompleted(o)
                    ? <WeekTracker days={[1, 2, 3, 4, 5, 6, 7]} done={set} perWeek={o.per_week} />
                    : hasSchedule(o.training_days)
                    ? <WeekTracker days={o.training_days!} done={set} />
                    : (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 }}>
                        <Ionicons name={vis.icon} size={12} color="rgba(255,255,255,0.6)" />
                        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontFamily: F.semibold }} numberOfLines={1}>{tp('profileSec.daysThisWeek', doneWeek)}</Text>
                      </View>
                    )}
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 10, overflow: 'hidden' }}>
                    <View style={{ width: `${pct}%`, height: '100%', backgroundColor: '#fff', borderRadius: 3 }} />
                  </View>
                </View>
              </View>
            </GlassSurface>
          </TouchableOpacity>
        );
      })}
    </FloatyCarousel>
  );
}

/**
 * Historique des posts : défilement horizontal de cartes photo qui se chevauchent
 * (comme les cartes NFT de la référence). Les épinglés passent en premier.
 */
export function HistoryCarousel({ posts, onOpen, emptyText }: { posts: Update[]; onOpen: (p: Update) => void; emptyText: string }) {
  if (posts.length === 0) return <Text style={{ color: '#8a8a8a', fontSize: 13, paddingHorizontal: GUTTER }}>{emptyText}</Text>;
  const sorted = [...posts].sort((a, b) => (b.pinned_at ? 1 : 0) - (a.pinned_at ? 1 : 0));
  return (
    <FloatyCarousel cardW={260} overlap={32} paddingTop={8} paddingBottom={40}>
      {sorted.map((p, i) => {
        const video = isVideo(p.photo_url);
        return (
          <TouchableOpacity
            key={p.id}
            activeOpacity={0.9}
            onPress={() => onOpen(p)}
            style={{ width: 260, height: 355 }}
          >
            <GlassSurface radius={30} style={{ flex: 1 }}>
              {p.photo_url && !video
                ? <CachedImage uri={p.photo_url} style={StyleSheet.absoluteFill} resizeMode="cover" />
                : video && p.photo_url
                  ? (
                    <>
                      <VideoPoster uri={p.photo_url} style={StyleSheet.absoluteFill} fallback={<LinearGradient colors={['#2c2c2c', '#141414']} style={StyleSheet.absoluteFill} />} />
                      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
                        <Ionicons name="play-circle" size={54} color="rgba(255,255,255,0.85)" />
                      </View>
                    </>
                  )
                  : <LinearGradient colors={['#2c2c2c', '#141414']} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
                      <Ionicons name="flag-outline" size={40} color="rgba(255,255,255,0.45)" />
                    </LinearGradient>}
              <LinearGradient colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.78)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
              <View style={{ position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <GlassSurface radius={14} variant="clear" style={{ paddingHorizontal: 10, height: 28, justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontSize: 11, fontFamily: F.bold }}>{shortDate(p.created_at)}</Text>
                </GlassSurface>
                {!!p.pinned_at && (
                  <GlassSurface radius={14} variant="clear" style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="pin" size={13} color="#fff" />
                  </GlassSurface>
                )}
              </View>
              <View style={{ position: 'absolute', left: 14, right: 14, bottom: 14 }}>
                <Text style={{ color: '#fff', fontSize: 18, fontFamily: F.black, letterSpacing: -0.4, lineHeight: 21 }} numberOfLines={2}>{p.caption || p.objectives?.title}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, fontFamily: F.semibold, marginTop: 2 }} numberOfLines={1}>{p.objectives?.title}</Text>
              </View>
            </GlassSurface>
          </TouchableOpacity>
        );
      })}
    </FloatyCarousel>
  );
}

/** Objectifs réussis, en cartes de verre. */
export function AchievedList({ items, onOpen }: { items: Objective[]; onOpen?: (o: Objective) => void }) {
  if (items.length === 0) return null;
  return (
    <View style={{ paddingHorizontal: GUTTER }}>
      <SectionHeader title={t('profileSec.achieved')} count={items.length} style={{ marginTop: 4 }} />
      {items.map(o => (
        <GlassSurface key={o.id} radius={22} style={{ marginBottom: 8 }}>
          {/* 1.2 : toucher ouvre le parcours de l'objectif (JourneyModal). */}
          <TouchableOpacity disabled={!onOpen} onPress={() => onOpen?.(o)} activeOpacity={0.8} accessibilityRole={onOpen ? 'button' : undefined}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#fff', fontSize: 15, fontFamily: F.bold }}>{o.title}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontFamily: F.regular }}>{t('profileSec.reached', { n: o.target_value, unit: unitLabel(o.unit) })}</Text>
            </View>
            <Text style={{ fontSize: 22 }}>🏆</Text>
            {onOpen && <Ionicons name={dirIcon('chevron-forward')} size={16} color="rgba(255,255,255,0.5)" />}
          </TouchableOpacity>
        </GlassSurface>
      ))}
    </View>
  );
}

// ============================================================
// Carte « En cours » du profil : l'objectif d'un coup d'œil
// ============================================================

export const VIS_ICON: Record<string, { icon: any; label: string }> = {
  friends: { icon: 'people-outline', label: t('visLong.friends') },
  close: { icon: 'star-outline', label: t('visLong.close') },
  private: { icon: 'lock-closed-outline', label: t('visLong.private') },
  public: { icon: 'globe-outline', label: t('visLong.public') },
};
export const fmtNum = (n: number) => num(Math.round(n * 10) / 10);

/**
 * Valeur en grand, jauge épaisse comme dans le fil, et les 7 derniers jours en pastilles
 * (L M M J V S D) : lisible tout de suite, contrairement à l'ancienne grille de 30 carrés.
 */
export function ObjectiveCard({ o, postedDays, daysCount, onMenu }: {
  o: Objective; postedDays: Set<string>; daysCount: number; onMenu?: () => void;
}) {
  const pct = o.target_value > 0 ? Math.min(Math.round((o.current_value / o.target_value) * 100), 100) : 0;
  const inPct = o.unit === '%';
  const week = dayKeysFor(7);
  const todayKey = week[week.length - 1];
  const vis = VIS_ICON[o.visibility] || VIS_ICON.friends;
  const doneThisWeek = currentWeekKeys().filter(d => postedDays.has(d)).length;
  // Phase 31 : l'échéance remplace l'ancienne durée en jours ; un rythme montre sa semaine en cours.
  const sub = o.deadline ? t('goal.until', { date: deadlineLabel(o.deadline) }) : (o.duration_days == null ? '' : tp('profileSec.nDays', o.duration_days));
  const rhythmText = isRhythm(o) ? rhythmLine(o, doneThisWeek) : null;
  return (
    <GlassSurface radius={26} style={{ marginBottom: 12 }}>
    <View style={{ padding: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#fff', fontSize: 16, fontFamily: F.bold }} numberOfLines={1}>{o.title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
            <Ionicons name={vis.icon} size={12} color="#777" />
            <Text style={{ color: '#8a8a8a', fontSize: 12, fontFamily: F.regular }} numberOfLines={1}>{vis.label}{sub ? `, ${sub}` : ''}</Text>
          </View>
        </View>
        {onMenu && (
          <TouchableOpacity onPress={onMenu} accessibilityLabel={t('profileSec.objOptions', { title: o.title })} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="ellipsis-horizontal" size={20} color="#777" />
          </TouchableOpacity>
        )}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 18 }}>
        <Text style={{ color: '#fff', fontSize: 34, fontFamily: F.black, letterSpacing: -1 }} numberOfLines={1}>
          {inPct ? `${pct}%` : fmtNum(o.current_value)}
          {!inPct && <Text style={{ color: '#8a8a8a', fontSize: 16, fontFamily: F.semibold, letterSpacing: 0 }}>{` / ${fmtNum(o.target_value)} ${unitLabel(o.unit)}`}</Text>}
        </Text>
        {!inPct && <Text style={{ color: '#aaa', fontSize: 14, fontFamily: F.bold, marginBottom: 5 }}>{pct}%</Text>}
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 10, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: '100%', backgroundColor: '#fff', borderRadius: 4 }} />
      </View>
      {!!rhythmText && <Text style={{ color: '#aaa', fontSize: 12.5, fontFamily: F.semibold, marginTop: 8 }}>{rhythmText}</Text>}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 }}>
        {week.map((d, i) => {
          const done = postedDays.has(d);
          const today = d === todayKey;
          const day = new Date(); day.setDate(day.getDate() - (6 - i));
          const letter = DAY_LETTERS[(day.getDay() + 6) % 7];
          return (
            <View key={d} style={{ alignItems: 'center', gap: 6 }}>
              <View style={{
                width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
                backgroundColor: done ? '#fff' : 'rgba(255,255,255,0.05)',
                borderWidth: done ? 0 : 1.5, borderColor: today ? '#888' : '#262626',
              }}>
                {done && <Ionicons name="checkmark" size={18} color="#000" />}
              </View>
              <Text style={{ color: today ? '#fff' : '#666', fontSize: 10, fontFamily: F.bold }}>{letter}</Text>
            </View>
          );
        })}
      </View>
      <Text style={{ color: '#888', fontSize: 12, fontFamily: F.semibold, marginTop: 14 }}>
        {tp('profileSec.daysThisWeek', doneThisWeek)}, {tp(o.deadline || o.duration_days != null ? 'profileSec.daysOf' : 'profileSec.daysOfLast', postedDays.size, { total: daysCount })}
      </Text>
    </View>
    </GlassSurface>
  );
}

// ============================================================
// Vignettes de posts (épinglés + historique)
// ============================================================

const shortDate = (iso: string) => formatDate(iso, { day: 'numeric', month: 'short' });

function PostTile({ p, width, height, onPress, showPin }: { p: Update; width: number; height: number; onPress: () => void; showPin?: boolean }) {
  const video = isVideo(p.photo_url);
  // Pas de photo : un pictogramme sobre (plus d'émoji d'objectif, 12/11/2026).
  const mark = <Ionicons name="flag-outline" size={22} color="rgba(255,255,255,0.45)" />;
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={onPress} style={{ width, height, borderRadius: 10, overflow: 'hidden', backgroundColor: '#141414' }}>
      {p.photo_url && !video ? (
        <CachedImage uri={p.photo_url} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      ) : video && p.photo_url ? (
        <VideoPoster uri={p.photo_url} style={{ width: '100%', height: '100%' }} fallback={<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>{mark}</View>} />
      ) : (
        // Vidéo ou post sans média : tuile sombre avec un pictogramme.
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 6 }}>
          {mark}
          {!video && (
            <Text numberOfLines={2} style={{ color: '#999', fontSize: 10, textAlign: 'center', marginTop: 4 }}>{p.caption}</Text>
          )}
        </View>
      )}
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.7)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 30, justifyContent: 'flex-end', padding: 5 }} pointerEvents="none">
        <Text style={{ color: '#fff', fontSize: 9, fontFamily: F.bold }}>{shortDate(p.created_at)}</Text>
      </LinearGradient>
      {video && (
        <View style={{ position: 'absolute', top: 6, right: 6 }} pointerEvents="none">
          <Ionicons name="play" size={14} color="#fff" />
        </View>
      )}
      {showPin && (
        <View style={{ position: 'absolute', top: 6, left: 6 }} pointerEvents="none">
          <Ionicons name="pin" size={13} color="#fff" />
        </View>
      )}
    </TouchableOpacity>
  );
}

/** Jusqu'à 3 posts mis en avant par leur auteur. */
export function PinnedRow({ posts, onOpen }: { posts: Update[]; onOpen: (p: Update) => void }) {
  const { width } = useWindowDimensions();
  const pinned = posts.filter(p => p.pinned_at).sort((a, b) => (b.pinned_at! > a.pinned_at! ? 1 : -1));
  if (pinned.length === 0) return null;
  const tileW = (width - GUTTER * 2 - 16) / 3;
  return (
    <View>
      <Text style={s.sectionTitle}>{t('profileSec.pinned')}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {pinned.map(p => <PostTile key={p.id} p={p} width={tileW} height={tileW * 1.33} onPress={() => onOpen(p)} showPin />)}
      </View>
    </View>
  );
}

/** Historique complet en grille de 3, du plus récent au plus ancien. */
export function PostsGrid({ posts, onOpen, emptyText }: { posts: Update[]; onOpen: (p: Update) => void; emptyText: string }) {
  const { width } = useWindowDimensions();
  const gap = 3;
  const tile = (width - GUTTER * 2 - gap * 2) / 3;
  return (
    <View>
      <Text style={s.sectionTitle}>{t('profileSec.history', { n: posts.length })}</Text>
      {posts.length === 0 ? (
        <Text style={{ color: '#8a8a8a', fontSize: 13, paddingVertical: 12 }}>{emptyText}</Text>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
          {posts.map(p => <PostTile key={p.id} p={p} width={tile} height={tile} onPress={() => onOpen(p)} />)}
        </View>
      )}
    </View>
  );
}
