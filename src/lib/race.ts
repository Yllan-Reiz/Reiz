import { supabase } from './supabase';
import { FEATURES } from './features';

// L'objectif course (12/12/2026, phase 57). Remarque de Soinic, rapportée par Yllan : pour viser 10 km, un coureur
// court 13 km un jour, du fractionné un autre. Le chiffre d'un objectif « record » ne peut donc pas monter sortie
// après sortie. Un objectif course est un objectif à rythme (3 sorties par semaine) avec l'épreuve visée en plus :
// race_km (10) et race_min (50, ou rien pour « juste le finir »). Chaque post peut noter sa sortie (run_km, run_min).
//
// L'épreuve est faite quand une sortie est assez longue et, si un temps est visé, tenue à la bonne allure : 13 km en
// 1 h 04 font un 10 km sous 50 min (allure ramenée sur 10 km). Tant que la base n'a pas la phase 57, rien ne se lit
// et l'app marche comme avant.

export type Race = { km: number; min: number | null };
export type Run = { km: number | null; min: number | null; at: string };
/** Ce qu'affiche la carte : meilleur temps ramené sur la distance visée, plus longue sortie, km du mois. */
export type RaceStats = { best: number | null; longest: number | null; month: number; done: boolean };

/** Les activités où l'épreuve est une distance : course, vélo, natation. */
export const RACE_ACTIVITIES = ['running', 'cyclisme', 'natation'];

/** Aperçu au simulateur (__DEV__ seulement) : le premier objectif devient « 10 km sous 50 min » avec de fausses
 *  sorties, sans la base. Toujours `false` en publiant. */
const DEV_PREVIEW = __DEV__ && false;
let columns: boolean | null = null; // null = pas encore su, false = base sans la phase 57
export const raceReady = () => FEATURES.raceGoal && columns !== false;

/** Le temps ramené sur la distance visée (null si la sortie est trop courte ou sans temps). */
export function timeOver(run: { km: number | null; min: number | null }, km: number): number | null {
  if (!run.km || !run.min || run.km < km) return null;
  return (run.min * km) / run.km;
}

/** Cette sortie fait-elle l'épreuve ? Assez longue, et sous le temps visé s'il y en a un. */
export function meetsRace(race: Race, run: { km: number | null; min: number | null }): boolean {
  if (!run.km || run.km < race.km) return false;
  if (race.min == null) return true;
  const t = timeOver(run, race.km);
  return t != null && t <= race.min + 1e-9;
}

export function raceStats(race: Race, runs: Run[], now = new Date()): RaceStats {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let best: number | null = null;
  let longest: number | null = null;
  let monthKm = 0;
  let done = false;
  for (const r of runs) {
    if (r.km) {
      longest = Math.max(longest ?? 0, r.km);
      if (r.at.slice(0, 7) === month) monthKm += r.km;
    }
    const t = timeOver(r, race.km);
    if (t != null) best = Math.min(best ?? Infinity, t);
    if (meetsRace(race, r)) done = true;
  }
  return { best, longest, month: Math.round(monthKm * 10) / 10, done };
}

/** « 52:40 », « 1:04:10 » ; minutes décimales en entrée. */
export function clock(min: number): string {
  const s = Math.round(min * 60);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** « 1 h 15 », « 52 min » : pour les textes. */
export function minutesLabel(min: number): string {
  const r = Math.round(min);
  if (r < 60) return `${r} min`;
  const h = Math.floor(r / 60);
  const m = r % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

/** Ce qu'on tape pour un temps : « 50 », « 1h15 », « 1 h 15 », « 1:15 », « 52:30 », « 75 min ». En minutes. */
export function parseMinutes(input: string): number | null {
  const s = (input || '').trim().toLowerCase().replace(/\s+/g, '').replace(',', '.');
  if (!s) return null;
  let m = /^(\d{1,2})h(\d{1,2})?(?:min)?$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2] || 0);
  m = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 60;
  m = /^(\d{1,3}):(\d{2})$/.exec(s);
  // « 1:15 » : 1 h 15 sous 10 en tête (personne ne court 1 min 15), sinon minutes:secondes (« 52:30 »).
  if (m) return Number(m[1]) < 10 ? Number(m[1]) * 60 + Number(m[2]) : Number(m[1]) + Number(m[2]) / 60;
  m = /^(\d{1,4}(?:\.\d+)?)(?:min|mn|m)?$/.exec(s);
  if (m) return Number(m[1]);
  return null;
}

/** Les épreuves des objectifs donnés (ceux qui en ont une). Base sans phase 57 : vide, et on ne redemande plus. */
export async function loadRaces(ids: string[]): Promise<Record<string, Race>> {
  if (DEV_PREVIEW && ids.length) return { [ids[0]]: { km: 10, min: 50 } };
  if (!FEATURES.raceGoal || columns === false || ids.length === 0) return {};
  const { data, error } = await supabase.from('objectives').select('id, race_km, race_min').in('id', ids).not('race_km', 'is', null);
  if (error) { if (/race_km|column/i.test(error.message || '')) columns = false; return {}; }
  columns = true;
  const out: Record<string, Race> = {};
  (data || []).forEach((r: any) => { out[r.id] = { km: Number(r.race_km), min: r.race_min == null ? null : Number(r.race_min) }; });
  return out;
}

/** Les sorties notées de ces objectifs, rangées par objectif. */
export async function loadRuns(ids: string[]): Promise<Record<string, Run[]>> {
  if (DEV_PREVIEW && ids.length) return { [ids[0]]: [{ km: 8.5, min: 46, at: '2026-12-02T18:00:00Z' }, { km: 11, min: 58, at: '2026-12-06T18:00:00Z' }, { km: 10.2, min: 53.7, at: '2026-12-10T18:00:00Z' }] };
  if (!FEATURES.raceGoal || columns === false || ids.length === 0) return {};
  const { data, error } = await supabase.from('updates').select('objective_id, run_km, run_min, created_at').in('objective_id', ids).not('run_km', 'is', null).order('created_at');
  if (error) return {};
  const out: Record<string, Run[]> = {};
  (data || []).forEach((r: any) => {
    (out[r.objective_id] ||= []).push({ km: r.run_km == null ? null : Number(r.run_km), min: r.run_min == null ? null : Number(r.run_min), at: r.created_at });
  });
  return out;
}
