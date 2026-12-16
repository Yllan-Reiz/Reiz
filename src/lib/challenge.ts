import { supabase } from './supabase';
import { FEATURES } from './features';
import { lang, locale } from '../i18n';

// Le défi des promos (11/12/2026, phase 53). Le lien de groupe fait entrer une promo d'un coup ; le défi lui donne un
// rendez-vous chaque semaine. Le serveur (challenge_board) donne, pour chaque promo du défi, son nombre de membres et
// ses jours de séance (un par personne et par jour au plus, hors objectifs « Privé »). Ici, le classement : la moyenne
// par membre, pour qu'une petite promo ait ses chances. Rien d'autre n'est lu : ni noms, ni photos, ni détail par
// personne. Interrupteur : FEATURES.promoChallenge.

export type ChallengeGroup = { id: string; name: string; members: number; week: number; total: number };

export type Challenge = {
  state: 'upcoming' | 'running' | 'ended';
  name: string;
  prize: string | null;
  weeks: number;
  /** Semaine du défi en cours (1 à weeks). */
  week: number;
  daysToStart: number;
  myGroup: string;
  /** Mes jours de séance cette semaine. */
  myWeek: number;
  /** J'ai déjà posté une séance aujourd'hui. */
  myToday: boolean;
  groups: ChallengeGroup[];
};

export type RankedGroup = ChallengeGroup & { rank: number; value: number; avg: number; mine: boolean };

export async function loadChallenge(): Promise<Challenge | null> {
  if (!FEATURES.promoChallenge) return null;
  const { data, error } = await supabase.rpc('challenge_board');
  // Réseau faible : on lève l'erreur, l'appelant garde la carte qu'il avait au lieu de la faire disparaître.
  if (error) throw error;
  if (!data) return null;
  const d = data as Record<string, any>;
  if (!Array.isArray(d.groups) || d.groups.length === 0) return null;
  return {
    state: d.state === 'upcoming' || d.state === 'ended' ? d.state : 'running',
    name: String(d.name ?? ''),
    prize: d.prize ? String(d.prize) : null,
    weeks: Number(d.weeks) || 1,
    week: Number(d.week) || 1,
    daysToStart: Number(d.days_to_start) || 0,
    myGroup: String(d.my_group),
    myWeek: Number(d.my_week) || 0,
    myToday: !!d.my_today,
    groups: d.groups.map((g: any) => ({
      id: String(g.id), name: String(g.name), members: Number(g.members) || 0, week: Number(g.week) || 0, total: Number(g.total) || 0,
    })),
  };
}

/** Les promos classées sur la semaine en cours ou sur tout le défi. Deux promos à égalité partagent la même place. */
export function rankGroups(c: Challenge, by: 'week' | 'total'): RankedGroup[] {
  const rows = c.groups.map(g => {
    const value = g[by];
    return { ...g, value, avg: g.members > 0 ? value / g.members : 0, mine: g.id === c.myGroup, rank: 0 };
  });
  rows.sort((a, b) => b.avg - a.avg || b.value - a.value || a.name.localeCompare(b.name));
  rows.forEach((r, i) => { r.rank = i > 0 && r.avg === rows[i - 1].avg ? rows[i - 1].rank : i + 1; });
  return rows;
}

/** Ce qu'il manque à ma promo pour passer devant celle juste au-dessus. null : elle est en tête (ou à égalité en tête). */
export function toPass(rows: RankedGroup[]): { need: number; ahead: RankedGroup } | null {
  const me = rows.find(r => r.mine);
  if (!me || me.rank === 1 || me.members === 0) return null;
  const ahead = [...rows].reverse().find(r => r.avg > me.avg);
  if (!ahead || ahead.members === 0) return null;
  // Le plus petit n tel que (mes séances + n) / mes membres > ses séances / ses membres, en nombres entiers.
  const need = Math.floor((ahead.value * me.members) / ahead.members) - me.value + 1;
  return { need: Math.max(1, need), ahead };
}

/** 1re, 2e (français) ; 1st, 2nd (anglais) ; 1.ª, 2.ª (espagnol, « la promoción »). */
export function ordinal(n: number): string {
  const l = lang();
  if (l === 'fr') return n === 1 ? '1re' : `${n}e`;
  if (l === 'es') return `${n}.ª`;
  let rule = 'other';
  try { rule = new Intl.PluralRules('en', { type: 'ordinal' }).select(n); } catch { /* ancien moteur : « th » partout */ }
  return `${n}${{ one: 'st', two: 'nd', few: 'rd' }[rule] ?? 'th'}`;
}

/** 2,1 en français, 2.1 en anglais. Un chiffre après la virgule au plus. */
export function formatAvg(v: number): string {
  try { return new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(v); } catch { return String(Math.round(v * 10) / 10); }
}

/** Jours qu'il reste dans la semaine (du lundi au dimanche), aujourd'hui compris. */
export function daysLeftInWeek(d: Date = new Date()): number {
  return 7 - ((d.getDay() + 6) % 7);
}
