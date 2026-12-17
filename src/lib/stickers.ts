import { supabase } from './supabase';
import { mondayOf, quotaFor, weekState, WEEKLY_COLUMNS, type WeeklyGoal } from './weekly';
import { formatDate, lang } from '../i18n';
import type { Load } from './load';

// Stickers de story (01/12/2026, idée de Yllan d'après Hevy et Strava) : des images à fond transparent que l'on colle
// sur SA propre photo de story, au lieu de la story toute faite. Ici, seulement les chiffres : tout est calculé sur le
// téléphone avec les mêmes règles que la série et le calendrier du profil (weekly.ts).
// Règle d'or : un sticker n'est proposé que s'il a quelque chose à montrer (pas de série à 0, pas de semaine
// « validée » qui ne l'est pas, pas de calendrier presque vide).

export type StickerKind = 'resume' | 'calendar' | 'week' | 'streak' | 'session';

export type StickerMonth = {
  first: Date;
  /** Jours avec une séance dans le mois. */
  sessions: number;
  /** Une ligne par semaine (lundi d'abord). `null` : jour d'un autre mois. */
  rows: { days: (null | { n: number; hit: boolean })[]; valid: boolean }[];
};

export type StickerData = {
  username?: string;
  /** Jours avec une séance depuis le début : « 36e séance ». */
  sessions: number;
  week: { done: number; quota: number; valid: boolean; hits: boolean[] };
  /** Semaines réussies d'affilée. */
  streak: number;
  /** Le mois cité dans le résumé : le mois en cours dès qu'il a une séance, sinon le mois d'avant. */
  monthLine: StickerMonth | null;
  /** Le mois du calendrier : le mois en cours s'il est assez rempli, sinon le mois d'avant (le bilan du mois). */
  calendar: StickerMonth | null;
  /** Les modèles à proposer, dans l'ordre du défilement. */
  kinds: StickerKind[];
  /** La charge de la séance partagée, lue dans sa légende (lib/load.ts). Absente : rien de reconnu. */
  load?: Load | null;
};

/** En dessous, un calendrier fait vide. */
const CALENDAR_MIN = 4;

const addDays = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };

function monthOf(days: Set<string>, goals: WeeklyGoal[], now: Date, back: number): StickerMonth {
  const first = new Date(now.getFullYear(), now.getMonth() - back, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const rows: StickerMonth['rows'] = [];
  let sessions = 0;
  for (let w = mondayOf(first); w <= last; w = addDays(w, 7)) {
    // Comme le calendrier du profil : la semaine est validée sur ses 7 jours, même à cheval sur deux mois.
    let done = 0;
    const cells: StickerMonth['rows'][number]['days'] = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(w, i);
      const hit = days.has(d.toDateString());
      if (hit) done++;
      if (d < first || d > last) { cells.push(null); continue; }
      if (hit) sessions++;
      cells.push({ n: d.getDate(), hit });
    }
    rows.push({ days: cells, valid: w <= now && done >= quotaFor(goals, w) });
  }
  return { first, sessions, rows };
}

/** Fonction pure : les mêmes dates et les mêmes objectifs donnent toujours les mêmes stickers. */
export function buildStickerData(dates: (Date | string)[], goals: WeeklyGoal[], now: Date = new Date(), username?: string): StickerData {
  const days = new Set(dates.map(d => new Date(d).toDateString()));
  const ws = weekState(dates, goals, now);
  const monday = mondayOf(now);
  const hits = Array.from({ length: 7 }, (_, i) => days.has(addDays(monday, i).toDateString()));
  const cur = monthOf(days, goals, now, 0);
  const prev = monthOf(days, goals, now, 1);
  const monthLine = cur.sessions >= 1 ? cur : prev.sessions >= 1 ? prev : null;
  const calendar = cur.sessions >= CALENDAR_MIN ? cur : prev.sessions >= CALENDAR_MIN ? prev : null;
  const sessions = days.size;
  const kinds: StickerKind[] = [];
  if (sessions >= 1) kinds.push('resume');
  if (calendar) kinds.push('calendar');
  if (ws.weekDone && ws.done >= 1) kinds.push('week');
  if (ws.weeks >= 2) kinds.push('streak');
  if (sessions >= 2) kinds.push('session');
  return { username, sessions, week: { done: ws.done, quota: ws.quota, valid: ws.weekDone, hits }, streak: ws.weeks, monthLine, calendar, kinds };
}

/** Mes dates de séances et mes rythmes, puis les stickers. `null` : lecture ratée, on ne propose rien. */
export async function loadStickerData(userId: string, username?: string, at?: string): Promise<StickerData | null> {
  // Un vieux post partagé : les chiffres de ce jour-là (« 12e séance »), pas ceux d'aujourd'hui.
  const until = at ? new Date(at) : null;
  const old = !!until && !isNaN(until.getTime()) && new Date().toDateString() !== until.toDateString();
  try {
    const [{ data, error }, objRes] = await Promise.all([
      // Les dates seulement. Au-delà de 1000 séances, le compteur « Ne séance » s'arrêterait à 1000 : on en est loin.
      supabase.from('updates').select('created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(1000),
      supabase.from('objectives').select(WEEKLY_COLUMNS).eq('user_id', userId),
    ]);
    if (error || !data) return null;
    const goals = (objRes.error ? [] : objRes.data || []) as unknown as WeeklyGoal[];
    const dates = data.map(u => u.created_at as string);
    if (old) return buildStickerData(dates.filter(d => new Date(d) <= until!), goals, until!, username);
    return buildStickerData(dates, goals, new Date(), username);
  } catch {
    return null;
  }
}

/** La petite lettre après le rang : 1re, 36e ; 1st, 2nd, 36th ; 36ª. */
export function ordinalSuffix(n: number): string {
  const l = lang();
  if (l === 'fr') return n === 1 ? 're' : 'e';
  if (l === 'es') return 'ª';
  const d = n % 10, h = n % 100;
  return d === 1 && h !== 11 ? 'st' : d === 2 && h !== 12 ? 'nd' : d === 3 && h !== 13 ? 'rd' : 'th';
}

/** « novembre », pour « Séances en novembre ». */
export const monthName = (first: Date) => formatDate(first, { month: 'long' });
/** « Novembre 2026 », le titre du calendrier. */
export function monthTitle(first: Date): string {
  const s = formatDate(first, { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
