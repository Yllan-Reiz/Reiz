import { loadCircleRhythm } from './rhythm';
import { loadMyWeekData } from './helpers';
import { quotaFor, mondayOf, validatedAt } from './weekly';
import { currentWeekKeys } from '../constants';
import { FEATURES } from './features';

// La semaine du cercle (03/12/2026). Du lundi au dimanche, chacun joue son propre objectif : 2 séances sur 2 valent
// autant que 5 sur 5. Le tableau met en haut ceux qui ont validé leur semaine, par ordre d'arrivée (le premier qui
// valide est premier), puis ceux qui sont encore en course, sans rang : personne n'est « dernier ».
//
// Rien de nouveau n'est lu sur le serveur : les amis viennent de lib/rhythm.ts (la lecture que font déjà les cartes
// du cercle), ma semaine de lib/helpers.ts (celle de ma série). Comptent dans la semaine : moi, et mes amis qui ont
// posté au moins une fois sur les 30 derniers jours (les comptes éteints ne font pas « 2 / 34 »).

export type WeekRow = {
  id: string;
  me: boolean;
  full_name: string;
  avatar_url: string | null;
  /** Posté ce jour-là cette semaine : lundi (0) à dimanche (6). */
  posted: boolean[];
  quota: number;
  done: number;
  weekDone: boolean;
  /** Séances qu'il reste à faire cette semaine. */
  left: number;
  /** Jour de la semaine (0 = lundi) où le quota a été atteint. null : pas encore validé. */
  validatedDay: number | null;
  /** Place d'arrivée parmi ceux qui ont validé (1 = premier). null : encore en course. */
  rank: number | null;
  /** Place au classement de l'onglet Cercle (17/12/2026) : au taux de séances (faites / prévues), pas à l'ordre
   *  d'arrivée. Celui qui poste tous les jours passe devant celui qui a validé lundi puis plus rien. null : aucune séance. */
  place: number | null;
  /** Jours depuis sa dernière séance. null pour moi. */
  daysAgo: number | null;
  /** L'app propose de le relancer (mêmes règles que la carte « Ton cercle cette semaine »), tant qu'il n'a pas validé. */
  canNudge: boolean;
};

export type CircleWeek = {
  /** Ceux qui ont validé d'abord (par ordre d'arrivée), puis ceux qui sont en course (le plus près du but d'abord). */
  rows: WeekRow[];
  validated: number;
  total: number;
  /** Jours qu'il reste dans la semaine, aujourd'hui compris. */
  daysLeft: number;
  /** Lundi de la semaine, en millisecondes. */
  monday: number;
};

const dayIndex = (d: Date) => (d.getDay() + 6) % 7;

export async function loadCircleWeek(userId: string, force = false): Promise<CircleWeek | null> {
  const [circle, mine] = await Promise.all([loadCircleRhythm(force), loadMyWeekData(userId)]);
  // Une des deux lectures a raté : on n'affiche rien plutôt qu'un tableau faux (« 0 / 1 », tout le monde à zéro).
  if (!circle || !mine.ok) return null;

  const monday = mondayOf();
  const dayOf = (at: number | null) => (at === null ? null : dayIndex(new Date(at)));

  const myDays = new Set(mine.dates.map(d => new Date(d).toDateString()));
  const posted = currentWeekKeys().map(k => myDays.has(k));
  const quota = quotaFor(mine.goals, monday);
  const done = posted.filter(Boolean).length;
  const myAt = validatedAt(mine.dates, quota);
  const at = new Map<string, number | null>([[userId, myAt]]);

  const rows: WeekRow[] = [{
    id: userId, me: true, full_name: '', avatar_url: null, posted, quota, done, weekDone: done >= quota,
    left: Math.max(0, quota - done), validatedDay: dayOf(myAt), rank: null, place: null, daysAgo: null, canNudge: false,
  }];
  const nudge = new Set(circle.toNudge.map(f => f.id));
  for (const f of circle.friends) {
    if (f.daysAgo === null) continue; // rien posté depuis 30 jours : il n'est pas dans la semaine
    at.set(f.id, f.validatedAt);
    rows.push({
      id: f.id, me: false, full_name: f.full_name, avatar_url: f.avatar_url, posted: f.posted, quota: f.quota, done: f.done,
      weekDone: f.weekDone, left: Math.max(0, f.quota - f.done), validatedDay: dayOf(f.validatedAt), rank: null, place: null,
      daysAgo: f.daysAgo, canNudge: FEATURES.manualNudges && !f.weekDone && nudge.has(f.id),
    });
  }

  const arrived = rows.filter(r => r.weekDone).sort((a, b) => (at.get(a.id) ?? Infinity) - (at.get(b.id) ?? Infinity));
  arrived.forEach((r, i) => { r.rank = i + 1; });
  // En course : la plus grande part de sa propre semaine déjà faite d'abord (2 sur 3 passe avant 2 sur 4), puis celui
  // à qui il reste le moins de séances ; à égalité, moi avant les autres, puis la séance la plus récente.
  // (Essai sur le cercle de Yllan le 03/12/2026 : trier d'abord sur ce qu'il reste mettait sept « 0 / 1 » devant son « 2 / 4 ».)
  const running = rows.filter(r => !r.weekDone).sort((a, b) =>
    b.done / b.quota - a.done / a.quota || a.left - b.left || Number(b.me) - Number(a.me)
    || (a.daysAgo ?? 99) - (b.daysAgo ?? 99) || a.full_name.localeCompare(b.full_name));

  // Le classement de l'onglet Cercle (refait le 17/12/2026 à la demande de Yllan) : il se joue sur l'objectif de chacun.
  // D'abord ceux qui ont atteint leur objectif de la semaine, dans l'ordre où ils l'ont atteint ; puis ceux qui en sont le
  // plus près. Avant, au taux brut, « 2 séances sur 1 » passait devant « 3 sur 4 » : dépasser son objectif comptait
  // plus que l'atteindre.
  [...rows].filter(r => r.done > 0).sort((a, b) => byGoal(a, b, at)).forEach((r, i) => { r.place = i + 1; });

  return { rows: [...arrived, ...running], validated: arrived.length, total: rows.length, daysLeft: 7 - dayIndex(new Date()), monday: monday.getTime() };
}

type GoalRow = Pick<WeekRow, 'id' | 'done' | 'quota' | 'me' | 'full_name'>;

/** Part de son objectif de la semaine déjà faite, plafonnée à 1 : dépasser son objectif ne fait pas monter. */
export const goalShare = (r: { done: number; quota: number }) => Math.min(1, r.done / Math.max(1, r.quota));

/** Ordre du classement à l'objectif : le meilleur d'abord. Objectif atteint : le premier arrivé passe devant (puis
 *  le plus de séances). Pas encore atteint : la plus grande part faite, puis le moins de séances qui restent. */
export function byGoal(a: GoalRow, b: GoalRow, at?: Map<string, number | null>): number {
  const pa = goalShare(a), pb = goalShare(b);
  if (pa !== pb) return pb - pa;
  const tie = Number(b.me) - Number(a.me) || a.full_name.localeCompare(b.full_name);
  if (pa >= 1) return ((at?.get(a.id) ?? Infinity) - (at?.get(b.id) ?? Infinity)) || b.done - a.done || tie;
  return (a.quota - a.done) - (b.quota - b.done) || tie;
}
