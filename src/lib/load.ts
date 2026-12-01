// La charge d'une séance, lue dans sa légende (01/12/2026, demande de Yllan : « au squat 2x3 à 180 kg : 1080 kg »).
// Reiz ne fait pas saisir les séries : on lit ce que les gens écrivent déjà (« 3x6 a 120kg », « 155kg x2 »).
// Charge totale = séries x répétitions x poids, additionnée sur tout ce qui est écrit.
// Fonction pure, sans rien importer : essayable seule avec Node.
// Rien de reconnu : `null`, et le sticker montre autre chose. Mieux vaut ne rien afficher qu'un chiffre faux.

export type LoadSet = { sets: number; reps: number; weight: number };
export type Load = {
  /** Séries x répétitions x poids, tout additionné. */
  total: number;
  unit: 'kg' | 'lb';
  groups: LoadSet[];
  /** La série la plus lourde (à poids égal, celle qui a le plus de répétitions). */
  top: LoadSet;
  /** Le mouvement, s'il est écrit : « Squat », « Bench »... */
  exercise: string | null;
};

const NUM = String.raw`(\d{1,4}(?:[.,]\d{1,2})?)`;
const UNIT = String.raw`(kgs?|kilos?|lbs?)`;
const X = String.raw`\s*[x×*]\s*`;
// « 2x3 à 180kg », « 3 x 6 a 120 kg », « 4×8 @ 60kg », « 5x5 100kg » : séries, répétitions, poids.
const SETS_REPS_WEIGHT = new RegExp(String.raw`(?<![\d.,])(\d{1,2})${X}(\d{1,3})(?![\d.,])\s*(?:à|a|@|at|de|con|avec|with)?\s*${NUM}\s*${UNIT}(?![a-z])`, 'gi');
// « 5 x 225 lbs », « 8x60kg » : répétitions puis poids, une seule série.
const REPS_WEIGHT = new RegExp(String.raw`(?<![\d.,])(\d{1,3})${X}${NUM}\s*${UNIT}(?![a-z])`, 'gi');
// « 155kg x2 », « 100 kg x 5 x 3 » : poids, répétitions, puis séries s'il y en a.
const WEIGHT_REPS = new RegExp(String.raw`(?<![\d.,])${NUM}\s*${UNIT}${X}(\d{1,3})(?:${X}(\d{1,2}))?(?![\d.,]|\s*${UNIT})`, 'gi');
// « 170kg » tout seul : une barre, comptée seulement si un mouvement est nommé (sinon ce peut être un poids de corps).
const WEIGHT_ALONE = new RegExp(String.raw`(?<![\d.,])${NUM}\s*${UNIT}(?![a-z])`, 'i');

// Les mouvements dont le nom se dit pareil partout. L'ordre compte : le premier trouvé gagne.
const EXERCISES: [string, RegExp][] = [
  ['Squat', /\bsquats?\b/i],
  ['Bench', /\bbench\b|d[ée]velopp[ée] couch[ée]/i],
  ['Deadlift', /\bdead\s?lifts?\b|soulev[ée] de terre/i],
  ['Hip thrust', /\bhip\s?thrusts?\b/i],
  ['Rowing', /\browing\b/i],
  ['Curl', /\bcurls?\b/i],
  ['Dips', /\bdips\b/i],
];

const toNumber = (s: string) => parseFloat(s.replace(',', '.'));
const unitOf = (s: string): 'kg' | 'lb' => (s.toLowerCase().startsWith('l') ? 'lb' : 'kg');
const blank = (s: string, from: number, len: number) => s.slice(0, from) + ' '.repeat(len) + s.slice(from + len);

export function parseLoad(caption?: string | null): Load | null {
  if (!caption) return null;
  let text = caption;
  const found: (LoadSet & { unit: 'kg' | 'lb' })[] = [];

  for (const m of [...text.matchAll(SETS_REPS_WEIGHT)]) {
    found.push({ sets: +m[1], reps: +m[2], weight: toNumber(m[3]), unit: unitOf(m[4]) });
    text = blank(text, m.index, m[0].length); // déjà compté : ne pas le relire comme « 180kg » seul
  }
  for (const m of [...text.matchAll(REPS_WEIGHT)]) {
    found.push({ sets: 1, reps: +m[1], weight: toNumber(m[2]), unit: unitOf(m[3]) });
    text = blank(text, m.index, m[0].length);
  }
  for (const m of [...text.matchAll(WEIGHT_REPS)]) {
    found.push({ sets: m[4] ? +m[4] : 1, reps: +m[3], weight: toNumber(m[1]), unit: unitOf(m[2]) });
    text = blank(text, m.index, m[0].length);
  }

  const exercise = EXERCISES.find(([, re]) => re.test(caption))?.[0] ?? null;
  if (!found.length && exercise) {
    const m = text.match(WEIGHT_ALONE);
    if (m && toNumber(m[1]) >= 20) found.push({ sets: 1, reps: 1, weight: toNumber(m[1]), unit: unitOf(m[2]) });
  }

  // Une seule unité par séance : celle du premier poids écrit. Des chiffres impossibles (0 série, 0 kg) sont ignorés.
  const unit = found[0]?.unit;
  const groups = found.filter(g => g.unit === unit && g.sets > 0 && g.reps > 0 && g.weight > 0).map(({ sets, reps, weight }) => ({ sets, reps, weight }));
  if (!groups.length || !unit) return null;
  const total = Math.round(groups.reduce((s, g) => s + g.sets * g.reps * g.weight, 0) * 10) / 10;
  const top = groups.reduce((a, b) => (b.weight > a.weight || (b.weight === a.weight && b.sets * b.reps > a.sets * a.reps) ? b : a));
  return { total, unit, groups, top, exercise };
}
