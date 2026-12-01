import { type ReactNode } from 'react';
import { View, Text, Image, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FLAME_RED } from './FlameBadge';
import { DAY_LETTERS } from '../constants';
import { F } from '../styles';
import { t, tp, formatNumber } from '../i18n';
import { monthName, monthTitle, ordinalSuffix, type StickerData, type StickerKind } from '../lib/stickers';

// Le dessin des stickers de story (01/12/2026). Aucun fond : du blanc posé sur la photo de la personne.
// La voix est celle de l'app (DESIGN.md) : chiffres en Inter Black serré, l'unité plus petite et plus grise à côté,
// étiquettes en petites capitales comme les bulles de statistiques du profil, calendrier repris du profil
// (pastille blanche numérotée par jour de séance, flamme au bout des semaines validées). Pas d'émoji.
// Les textes ne suivent pas la taille de police réglée dans le téléphone (allowFontScaling) : un sticker est une image,
// la même pour tout le monde.
// Tout est dessiné pour une story de 360 de large, puis multiplié par `k` : le même composant sert à l'aperçu
// (petit) et à l'image copiée (grand).
// Maquette de référence : ~/Desktop/Projet-Reiz/Reiz/design/stickers-story.

const WORDMARK = require('../../assets/ecriture-reiz-blanc-trim.png'); // 900 x 318, sans marge
const RATIO = 900 / 318;
const SOFT = 'rgba(255,255,255,0.88)';

// L'ombre du texte. iOS la coupe au cadre du texte : sans marge, elle sort en rectangle sur l'image copiée. Chaque
// texte ombré reçoit donc une marge intérieure `ROOM`, rattrapée par une marge extérieure négative (rien ne bouge).
const ROOM = 5;
const shadow = (k: number): TextStyle => ({
  textShadowColor: 'rgba(0,0,0,0.36)', textShadowOffset: { width: 0, height: 1 * k }, textShadowRadius: 3 * k,
  padding: ROOM * k, margin: -ROOM * k,
});

/** Le chiffre : Inter Black, serré. `size` à l'échelle 360. */
// L'interlettrage négatif s'applique aussi après le dernier chiffre : le cadre rétrécit et rognait son bord droit.
// On rend cette largeur à droite, en plus de la marge de l'ombre.
const num = (k: number, size: number): TextStyle => ({
  color: '#fff', fontFamily: F.black, fontSize: size * k, lineHeight: size * k * 1.04, letterSpacing: -0.045 * size * k, includeFontPadding: false, ...shadow(k),
  paddingRight: (ROOM + 0.05 * size) * k,
});

function Label({ k, children, size = 10 }: { k: number; children: string; size?: number }) {
  return (
    <Text allowFontScaling={false} style={{ color: SOFT, fontFamily: F.bold, fontSize: size * k, letterSpacing: 0.9 * k, textTransform: 'uppercase', textAlign: 'center', ...shadow(k), marginTop: (4 - ROOM) * k }} numberOfLines={1}>
      {children}
    </Text>
  );
}

/** Un chiffre et son étiquette. `sup` : la petite lettre du rang (36e). `unit` : « / 4 », plus petit et plus gris. */
function Stat({ k, value, sup, unit, flame, label, size = 46 }: { k: number; value: string; sup?: string; unit?: string; flame?: boolean; label: string; size?: number }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <Text allowFontScaling={false} style={num(k, size)}>
            {value}
            {!!unit && <Text allowFontScaling={false} style={{ fontFamily: F.extrabold, fontSize: size * 0.54 * k, letterSpacing: -0.03 * size * 0.54 * k, color: 'rgba(255,255,255,0.72)' }}>{` ${unit}`}</Text>}
          </Text>
          {!!sup && <Text allowFontScaling={false} style={{ ...num(k, size * 0.4), letterSpacing: -0.2 * k, paddingRight: ROOM * k, marginTop: (size * 0.1 - ROOM) * k, marginLeft: (2 - ROOM) * k }}>{sup}</Text>}
        </View>
        {flame && <Ionicons name="flame" size={size * 0.66 * k} color={FLAME_RED} style={{ marginLeft: 6 * k }} />}
      </View>
      <Label k={k}>{label}</Label>
    </View>
  );
}

function Wordmark({ k, h }: { k: number; h: number }) {
  // L'ombre du logo : deux copies noires décalées dessous, qui suivent la forme des lettres. L'ombre d'une image
  // (shadowOpacity) sortait en rectangle sur l'image copiée ; sans ombre, le logo disparaissait sur une photo claire.
  const box = { width: h * RATIO * k, height: h * k };
  return (
    <View style={box}>
      <Image source={WORDMARK} style={{ ...box, position: 'absolute', top: 2.4 * k, tintColor: '#000', opacity: 0.1 }} resizeMode="contain" />
      <Image source={WORDMARK} style={{ ...box, position: 'absolute', top: 1 * k, tintColor: '#000', opacity: 0.22 }} resizeMode="contain" />
      <Image source={WORDMARK} style={box} resizeMode="contain" />
    </View>
  );
}

function Handle({ k, username }: { k: number; username?: string }) {
  if (!username) return null;
  return <Text allowFontScaling={false} style={{ color: SOFT, fontFamily: F.semibold, fontSize: 12 * k, letterSpacing: -0.1 * k, ...shadow(k) }} numberOfLines={1}>@{username}</Text>;
}

/** Le logo, puis le pseudo dessous. */
function Brand({ k, username }: { k: number; username?: string }) {
  return (
    <View style={{ alignItems: 'center', marginTop: 20 * k }}>
      <Wordmark k={k} h={23} />
      <View style={{ height: 6 * k }} />
      <Handle k={k} username={username} />
    </View>
  );
}

const GAP = 15;

const nb = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });

/**
 * Trois chiffres au plus. Quand la légende donne la charge (« 2x3 à 180kg ») : la charge totale, la série la plus
 * lourde, puis le rang de la séance. Sinon : le rang, la semaine, le mois.
 */
function Resume({ data, k }: { data: StickerData; k: number }) {
  const m = data.monthLine;
  const L = data.load;
  const stats: ReactNode[] = [];
  if (L) {
    // Une seule barre soulevée une fois (« 170kg au bench ») : pas de total à faire, c'est la charge tout court.
    const single = L.groups.length === 1 && L.top.sets === 1 && L.top.reps === 1;
    stats.push(<Stat key="load" k={k} value={nb(L.total)} unit={L.unit} label={single ? (L.exercise ?? t('sticker.load')) : t('sticker.totalLoad')} />);
    if (!single) {
      const p = { exercise: L.exercise ?? '', weight: nb(L.top.weight), unit: L.unit };
      stats.push(<Stat key="set" k={k} value={`${L.top.sets} × ${L.top.reps}`} label={L.exercise ? t('sticker.setAtExercise', p) : t('sticker.setAt', p)} />);
    }
  }
  stats.push(<Stat key="nth" k={k} value={String(data.sessions)} sup={ordinalSuffix(data.sessions)} label={t('sticker.session')} />);
  if (stats.length < 3 && data.week.done >= 1) stats.push(<Stat key="week" k={k} value={String(data.week.done)} unit={`/ ${data.week.quota}`} label={t('sticker.thisWeek')} />);
  if (stats.length < 3 && m) stats.push(<Stat key="month" k={k} value={String(m.sessions)} label={tp('sticker.sessionsIn', m.sessions, { month: monthName(m.first) })} />);
  return (
    <View style={{ alignItems: 'center' }}>
      {stats.map((st, i) => <View key={i} style={{ marginTop: i ? GAP * k : 0 }}>{st}</View>)}
      <Brand k={k} username={data.username} />
    </View>
  );
}

function Session({ data, k }: { data: StickerData; k: number }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Stat k={k} size={64} value={String(data.sessions)} sup={ordinalSuffix(data.sessions)} label={t('sticker.session')} />
      <Brand k={k} username={data.username} />
    </View>
  );
}

function Streak({ data, k }: { data: StickerData; k: number }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ionicons name="flame" size={60 * k} color={FLAME_RED} style={{ marginRight: 2 * k }} />
        <Text allowFontScaling={false} style={num(k, 88)}>{data.streak}</Text>
      </View>
      <Label k={k} size={11}>{tp('sticker.weeksInRow', data.streak)}</Label>
      <Brand k={k} username={data.username} />
    </View>
  );
}

/** Les pastilles de la semaine, comme dans le fil. */
function Week({ data, k }: { data: StickerData; k: number }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', gap: 5 * k, marginBottom: 14 * k }}>
        {DAY_LETTERS.map((l, i) => {
          const hit = data.week.hits[i];
          return (
            <View key={i} style={{ width: 24 * k, height: 24 * k, borderRadius: 12 * k, alignItems: 'center', justifyContent: 'center', backgroundColor: hit ? '#fff' : 'transparent', borderWidth: hit ? 0 : 1 * k, borderColor: 'rgba(255,255,255,0.4)' }}>
              <Text allowFontScaling={false} style={{ color: hit ? '#000' : 'rgba(255,255,255,0.84)', fontFamily: F.extrabold, fontSize: 10 * k, includeFontPadding: false }}>{l}</Text>
            </View>
          );
        })}
      </View>
      <Stat k={k} value={String(data.week.done)} unit={`/ ${data.week.quota}`} flame label={t('sticker.weekDone')} />
      <Brand k={k} username={data.username} />
    </View>
  );
}

/** Le calendrier du profil, sans sa carte. Les jours sans séance sont un petit point : des numéros gris se perdraient sur une photo. */
function Calendar({ data, k }: { data: StickerData; k: number }) {
  const m = data.calendar;
  if (!m) return null;
  const COL = 26, FLAME = 18, CELL = 24;
  return (
    <View style={{ width: (7 * COL + FLAME) * k }}>
      <Text allowFontScaling={false} style={{ color: '#fff', fontFamily: F.black, fontSize: 21 * k, letterSpacing: -0.7 * k, includeFontPadding: false, ...shadow(k) }} numberOfLines={1}>{monthTitle(m.first)}</Text>
      <Text allowFontScaling={false} style={{ color: SOFT, fontFamily: F.semibold, fontSize: 13 * k, letterSpacing: -0.1 * k, ...shadow(k), marginTop: (3 - ROOM) * k }} numberOfLines={1}>{tp('sticker.sessions', m.sessions)}</Text>
      <View style={{ flexDirection: 'row', marginTop: 13 * k, marginBottom: 2 * k }}>
        {DAY_LETTERS.map((l, i) => (
          <Text key={i} allowFontScaling={false} style={{ width: COL * k, textAlign: 'center', color: 'rgba(255,255,255,0.7)', fontFamily: F.bold, fontSize: 10 * k }}>{l}</Text>
        ))}
      </View>
      {m.rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 * k }}>
          {row.days.map((d, i) => (
            <View key={i} style={{ width: COL * k, height: CELL * k, alignItems: 'center', justifyContent: 'center' }}>
              {!d ? null : d.hit ? (
                <View style={{ width: CELL * k, height: CELL * k, borderRadius: CELL * k / 2, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                  <Text allowFontScaling={false} style={{ color: '#000', fontFamily: F.extrabold, fontSize: 10.5 * k, includeFontPadding: false }}>{d.n}</Text>
                </View>
              ) : (
                <View style={{ width: 4 * k, height: 4 * k, borderRadius: 2 * k, backgroundColor: 'rgba(255,255,255,0.64)' }} />
              )}
            </View>
          ))}
          <View style={{ width: FLAME * k, alignItems: 'center' }}>
            {/* Une semaine à cheval sur deux mois peut être validée sans aucune séance visible ici : pas de flamme sur une ligne vide. */}
            {row.valid && row.days.some(d => d?.hit) && <Ionicons name="flame" size={14 * k} color={FLAME_RED} />}
          </View>
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 14 * k, paddingRight: FLAME * k }}>
        <Wordmark k={k} h={20} />
        <Handle k={k} username={data.username} />
      </View>
    </View>
  );
}

/** Un sticker. La marge transparente autour garde l'ombre du texte dans l'image copiée. */
export function StorySticker({ kind, data, k }: { kind: StickerKind; data: StickerData; k: number }) {
  return (
    <View style={{ padding: 12 * k }} accessible accessibilityRole="image" accessibilityLabel={stickerName(kind)}>
      {kind === 'resume' ? <Resume data={data} k={k} />
        : kind === 'calendar' ? <Calendar data={data} k={k} />
        : kind === 'week' ? <Week data={data} k={k} />
        : kind === 'streak' ? <Streak data={data} k={k} />
        : <Session data={data} k={k} />}
    </View>
  );
}

export function stickerName(kind: StickerKind): string {
  return kind === 'resume' ? t('sticker.nameResume')
    : kind === 'calendar' ? t('sticker.nameCalendar')
    : kind === 'week' ? t('sticker.nameWeek')
    : kind === 'streak' ? t('sticker.nameStreak')
    : t('sticker.nameSession');
}
