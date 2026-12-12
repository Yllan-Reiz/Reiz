// Un objectif en une phrase (1.4, 12/11/2026).
// « Je m'entraîne 3 fois par semaine à la salle » devient { Séance musculation, 3 par semaine, musculation }.
// Tout se fait sur le téléphone, par règles : instantané, hors ligne, et la même phrase donne toujours le même
// résultat. Français, anglais, espagnol et hébreu.
//
// Deux sortes d'objectifs sortent d'une phrase :
//   rythme : une activité et une fréquence (« 3 fois par semaine »). Sans fréquence dite, 3 par semaine est proposé.
//   record : un chiffre mesurable sans fréquence (« 100 kg au bench », « courir 10 km »).
// Rien de reconnu (ni activité ni chiffre) : null, et l'écran propose des objectifs tout prêts.
//
// Fichier pur (aucun import de l'app) : il se teste seul avec node.

export type ParsedGoal = {
  kind: 'rhythm' | 'record';
  /** Clé de l'activité reconnue (titre traduit par l'écran : sentence.act.<key>), null si aucune. */
  activity: string | null;
  /** Catégorie rangée en base (objectives.category) : les sports du profil quand c'est possible. */
  category: string;
  emoji: string;
  /** Titre libre tiré de la phrase, utilisé quand aucune activité n'est reconnue ou pour un record. */
  text: string;
  /** Rythme : séances par semaine (1 à 7). `guessed` : la phrase ne donnait pas de fréquence. */
  perWeek?: number;
  guessed?: boolean;
  /** Mesure dite dans la phrase (« 10 km », « 100 kg ») : la cible d'un record, un détail du titre d'un rythme. */
  amount?: number;
  unit?: string;
  /** Objectif tout prêt : son nom vient de la discipline (clé i18n), et sa durée aussi (en semaines). */
  titleKey?: string;
  weeks?: number;
  /** Jours dits dans la phrase (« le mardi et le jeudi »), 1 = lundi : ils deviennent les jours de rappel. */
  days?: number[];
  /** La phrase se lit telle quelle comme un titre (« Pilates le mardi et le jeudi ») : on garde les mots de la personne. */
  ownWords?: boolean;
  /** Course, vélo, natation avec une distance (« courir 10 km en moins de 50 min ») : l'épreuve visée, en plus du
   *  rythme. min = null : juste la finir. Voir src/lib/race.ts (phase 57, 12/12/2026). */
  race?: { km: number; min: number | null };
};

type Activity = { key: string; category: string; emoji: string; re: RegExp; /** Activité sans nom à elle dans l'app : le mot de la personne sert de titre, même seul (« Gainage »). */ own?: boolean };

// L'ordre compte : le plus précis d'abord (« cours de yoga » avant « je cours », « footing » avant « foot »).
const ACTIVITIES: Activity[] = [
  { key: 'hyrox', category: 'hyrox', emoji: '🛷', re: /hyrox|sled|wall ?ball|הייר/i },
  { key: 'crossfit', category: 'crossfit', emoji: '🏋️', re: /cross ?fit|\bwod\b|קרוספיט/i },
  // Essai du 19/11/2026 : « gym douce » partait en musculation (\bgym), « aquabike » en vélo, « gainage » en natation.
  { key: 'sport', category: 'autre', emoji: '💪', re: /gym(?:nastique)? douce|gymnastique|aqua ?(?:gym|bike|fitness)|gainage|abdos|renfo|cardio/i, own: true },
  { key: 'pilates', category: 'yoga', emoji: '🧘', re: /pilates|פילאטיס/i },
  { key: 'yoga', category: 'yoga', emoji: '🧘', re: /yoga|stretch|[ée]tirement|mobilit|estiramiento|יוגה|מתיחות/i },
  { key: 'danse', category: 'danse', emoji: '💃', re: /dans[eé]|danc|bail[ea]|zumba|ריקוד|לרקוד/i },
  { key: 'boxe', category: 'combat', emoji: '🥊', re: /box|אגרוף/i },
  { key: 'combat', category: 'combat', emoji: '🥋', re: /\bmma\b|\bjjb\b|\bbjj\b|jiu|judo|karat|krav|lutte|lucha|grappl|muay|kick|taekwondo|combat|martial|ג'ודו|קרב|קראטה/i },
  { key: 'natation', category: 'natation', emoji: '🏊', re: /(?<![a-zà-ÿ])nag|natation|nataci|nadar|nado|piscin|swim|longueur|שחי|לשחות|בריכה/i },
  { key: 'cyclisme', category: 'cyclisme', emoji: '🚴', re: /(?<![a-zà-ÿ])v[ée]lo|cycl|ciclis|bici|bike|biking|gravel|spinning|rpm\b|אופניים|ספינינג/i },
  { key: 'running', category: 'running', emoji: '🏃', re: /courir|\bje cours\b|\bcours \d|course|footing|jogg|\brun|marathon|marat[oó]n|\bsemi\b|trail|sprint|correr|corro|carrera|ריצ|לרוץ|\bרץ\b/i },
  { key: 'street', category: 'street-workout', emoji: '🤸', re: /street|calisth|calisten|traction|dominad|pull.?up|push.?up|pompes|flexion|\bdips\b|muscle.?up|מתח|שכיבות/i },
  { key: 'escalade', category: 'escalade', emoji: '🧗', re: /escalad|grimp|climb|\bbloc\b|boulder|טיפוס/i },
  { key: 'football', category: 'football', emoji: '⚽', re: /foot(?!ing)|f[uú]tbol|soccer|futsal|כדורגל/i },
  { key: 'basket', category: 'basket', emoji: '🏀', re: /basket|b[aá]squet|baloncesto|כדורסל/i },
  { key: 'padel', category: 'raquette', emoji: '🎾', re: /padel|pádel|פאדל/i },
  { key: 'tennis', category: 'raquette', emoji: '🎾', re: /tennis|tenis|squash|badminton|ping|טניס/i },
  { key: 'marche', category: 'marche', emoji: '🚶', re: /march[eé]|rando|walk|hik|camin|senderis|\d\s*pas\b|steps|pasos|הליכה|ללכת|צעדים/i },
  { key: 'musculation', category: 'musculation', emoji: '🏋️', re: /muscu|\bsalle\b|\bgym|gimnasio|fitness|halt[èe]re|pesas|bench|squat|sentadilla|deadlift|soulev|d[ée]velopp|\bforce\b|fuerza|strength|weights?|lift|חדר כושר|משקולות|כושר/i },
  { key: 'sport', category: 'autre', emoji: '💪', re: /entra[iî]n|entren|\btrain|work ?out|\bsport|deporte|ejercicio|exercice|exercise|s[ée]ance|session|sesi[oó]n|אימון|להתאמן|מתאמן|ספורט/i },
];

// Mots de la vie courante, hors sport : seulement l'emoji, le titre reste la phrase.
const EXTRA_EMOJI: [RegExp, string][] = [
  [/m[ée]dit|mindful|מדיטציה/i, '🧘'],
  [/\blire\b|lecture|\bread|\bleer\b|livre|book|libro|לקרוא|ספר/i, '📚'],
  [/dorm|sommeil|sleep|sue[ñn]o|שינה|לישון/i, '😴'],
  [/\beau\b|boire|water|agua|hydrat|hidrat|מים/i, '💧'],
  [/cuisin|cook|cocin|manger|meal|repas|לבשל/i, '🥗'],
];

const WORDS: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7,
  one: 1, once: 1, two: 2, twice: 2, three: 3, four: 4, five: 5, seven: 7,
  uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7,
  'פעם': 1, 'אחת': 1, 'פעמיים': 2, 'שתיים': 2, 'שלוש': 3, 'ארבע': 4, 'חמש': 5, 'שש': 6, 'שבע': 7,
};
const NUM = `(\\d{1,3}|${Object.keys(WORDS).join('|')})`;
const toNum = (s: string) => WORDS[s.toLowerCase()] ?? Number(s);

// Ce qui se compte « par semaine ».
const COUNT = '(?:x|fois|s[ée]ances?|sessions?|entra[iî]nements?|sorties?|jours?|times?|days?|workouts?|runs?|veces|vez|sesiones|sesi[oó]n|d[ií]as?|entrenos?|entrenamientos?|פעמים|אימונים|ימים)';
const WEEK = '(?:sem(?:aines?)?\\b\\.?|hebdo\\w*|weeks?\\b|wk\\b|weekly|semanas?\\b|semanal\\w*|שבוע)';
const MONTH = '(?:mois\\b|months?\\b|monthly|mes\\b|meses\\b|חודש)';
const PER = '(?:\\/|par|per|a|an|por|chaque|each|every|cada|à la|a la|la|al|ב)';

const FREQ_WEEK = new RegExp(`${NUM}\\s*${COUNT}?\\s*${PER}\\s*${WEEK}`, 'i');
const FREQ_MONTH = new RegExp(`${NUM}\\s*${COUNT}?\\s*${PER}\\s*${MONTH}`, 'i');
const FREQ_BARE = new RegExp(`${NUM}\\s*${COUNT}(?![a-zà-ÿ])`, 'i');
const TWICE = /\b(once|twice)\b/i;
const HE_TWICE = /פעמיים|פעם (?:אחת )?בשבוע/;
const EVERY_DAY = /tous les jours|chaque jour|par jour|\/ ?(?:jour|j)(?![a-zà-ÿ])|quotidien|au quotidien|every ?day|daily|each day|(?:per|a) day|\/ ?day|cada d[ií]a|todos los d[ií]as|(?:al|por) d[ií]a|a diario|diari[oa]|כל יום|ביום/i;
const EVERY_OTHER = /un jour sur deux|tous les (?:2|deux) jours|every other day|every (?:2|two) days|d[ií]a por medio|cada (?:2|dos) d[ií]as|יום כן יום לא/i;
const WEEKEND = /week-?ends?|fin(?:es)? de semana|סוף ?שבוע|סופ"ש/i;
// Les jours nommés (« le mardi et le jeudi », « on Mondays ») : autant de séances par semaine, et les jours de rappel.
const WEEKDAYS: RegExp[] = [
  /(?<![a-zà-ÿ])(?:lundis?|mondays?|lunes)(?![a-zà-ÿ])/i,
  /(?<![a-zà-ÿ])(?:mardis?|tuesdays?|martes)(?![a-zà-ÿ])/i,
  /(?<![a-zà-ÿ])(?:mercredis?|wednesdays?|mi[ée]rcoles)(?![a-zà-ÿ])/i,
  /(?<![a-zà-ÿ])(?:jeudis?|thursdays?|jueves)(?![a-zà-ÿ])/i,
  /(?<![a-zà-ÿ])(?:vendredis?|fridays?|viernes)(?![a-zà-ÿ])/i,
  /(?<![a-zà-ÿ])(?:samedis?|saturdays?|s[áa]bados?)(?![a-zà-ÿ])/i,
  /(?<![a-zà-ÿ])(?:dimanches?|sundays?|domingos?)(?![a-zà-ÿ])/i,
];
const namedDays = (text: string): number[] => WEEKDAYS.flatMap((re, i) => (re.test(text) ? [i + 1] : []));

// Une mesure : « 100 kg », « 10 km », « 45 min »...
const UNITS: [RegExp, string][] = [
  [/^(kg|kgs|kilos?|kilogram\w*|ק"ג|קילו)$/i, 'kg'],
  [/^(km|kms|kilom[eèé]tr\w*|ק"מ|קילומטר\w*)$/i, 'km'],
  [/^(min|mins|minutes?|minutos?|דקות)$/i, 'min'],
  [/^(reps?|r[ée]p[ée]titions?|repeticiones|pompes|tractions|squats|abdos|חזרות)$/i, 'reps'],
  [/^(pas|steps|pasos|צעדים)$/i, 'pas'],
  [/^(h|heures?|hours?|horas?|שעות)$/i, 'h'],
  [/^(lbs?|livres|pounds?)$/i, 'lbs'],
  [/^(cal|kcal|calories?|calor[ií]as)$/i, 'cal'],
];
const AMOUNT = /(\d+(?:[.,]\d+)?)\s*([a-zA-ZÀ-ÿ"֐-׿]+)/g;

// Débuts de phrase qui ne font pas partie du titre : « je veux », « mon objectif est de », « I want to »...
const LEAD = /^\s*(?:mon objectif(?: est| c'est)?(?: de| d')?|mi objetivo es|my goal is(?: to)?|objectif\s*:?|je (?:veux|vais|voudrais|dois|compte|souhaite)(?: me| m')?|j'aimerais|j'ai envie de|je (?:m'|me )|j'|i (?:want|will|would like|need|plan)(?: to)?|i'?ll|i |quiero|voy a|me gustar[ií]a|debo|tengo que|אני רוצה|אני (?:הולך|הולכת)|המטרה שלי(?: היא)?)\s*/i;
const TRAIL = /[\s,.;:!?-]+$/;
// Débuts qui laissent un titre lisible une fois retirés (« je veux courir un semi » donne « Courir un semi »). Les
// autres phrases à la première personne (« je m'entraîne... », « je vais à la salle ») ne font pas un titre.
const FIRST_PERSON = /^\s*(?:je\b|j'|i\b|i'|yo\b|me\b|אני)/i;
const MODAL_LEAD = /^\s*(?:je (?:veux|voudrais|dois|compte|souhaite)|j'aimerais|j'ai envie de|i (?:want|would like|need|plan) to|quiero|me gustar[ií]a|debo|tengo que|אני רוצה)\b/i;
const readsAsTitle = (input: string) => !FIRST_PERSON.test(input) || MODAL_LEAD.test(input);

const clean = (s: string) => {
  let out = s.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) out = out.replace(LEAD, '');
  out = out.replace(TRAIL, '').replace(/^[\s,.;:-]+/, '').trim();
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : '';
};

function amountIn(input: string): { amount: number; unit: string; raw: string } | null {
  // « 10 000 pas » : sans l'espace des milliers, sinon le chiffre lu est « 000 ».
  const text = input.replace(/(\d)[ \u00a0\u202f](\d{3})(?!\d)/g, '$1$2');
  AMOUNT.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMOUNT.exec(text))) {
    const hit = UNITS.find(([r]) => r.test(m![2]));
    const amount = Number(m[1].replace(',', '.'));
    if (hit && amount > 0) return { amount, unit: hit[1], raw: m[0] };
  }
  return null;
}

// L'épreuve (phase 57) : course, vélo, natation avec une distance. Le temps visé : « en moins de 50 min », « sous
// 1 h 45 », « en 3h30 ». Le marathon et le semi sans distance dite valent 42,195 et 21,1 km.
const RACE_ACTS = ['running', 'cyclisme', 'natation'];
const RACE_TIME = /(?:(?:en )?moins de|sous|en dessous de|en|in under|under|in less than|in|en menos de|menos de|bajo)?\s*(\d{1,2})\s*(?:h|heures?|hours?|horas?)\s*(\d{1,2})?(?:\s*(?:min|mn))?(?![a-zà-ÿ])|(?:(?:en )?moins de|sous|en dessous de|en|in under|under|in less than|in|en menos de|menos de|bajo)?\s*(\d{1,3})\s*(?:min|mins|minutes?|mn|minutos?)(?![a-zà-ÿ])/i;
function raceIn(text: string, act: string | undefined, km: number | undefined): { km: number; min: number | null; raw: string } | null {
  if (!act || !RACE_ACTS.includes(act)) return null;
  let dist = km;
  if (!dist && act === 'running') {
    if (/semi[- ]?marat|\bsemi\b|media marat|half[- ]?marat/i.test(text)) dist = 21.1;
    else if (/marat/i.test(text)) dist = 42.195;
  }
  if (!dist) return null;
  const m = RACE_TIME.exec(text);
  const min = m ? (m[3] ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] || 0)) : null;
  return { km: dist, min: min && min > 0 && min <= 6000 ? min : null, raw: m ? m[0] : '' };
}

/** Fréquence par semaine dite dans la phrase, et le morceau de texte qui la dit. */
function frequencyIn(text: string): { perWeek: number; raw: string; days?: number[] } | null {
  let m = FREQ_WEEK.exec(text);
  if (m) { const n = toNum(m[1]); if (n >= 1 && n <= 14) return { perWeek: Math.min(n, 7), raw: m[0] }; }
  m = FREQ_MONTH.exec(text);
  if (m) { const n = toNum(m[1]); if (n >= 1 && n <= 31) return { perWeek: Math.max(1, Math.min(7, Math.round(n / 4.3))), raw: m[0] }; }
  m = EVERY_OTHER.exec(text);
  if (m) return { perWeek: 4, raw: m[0] };
  m = EVERY_DAY.exec(text);
  if (m) return { perWeek: 7, raw: m[0] };
  m = HE_TWICE.exec(text);
  if (m) return { perWeek: m[0].startsWith('פעמיים') ? 2 : 1, raw: m[0] };
  m = TWICE.exec(text);
  if (m) return { perWeek: toNum(m[1]), raw: m[0] };
  m = FREQ_BARE.exec(text);
  // « 4 séances » sans « par semaine » : un rythme tant que le chiffre tient dans une semaine.
  if (m) { const n = toNum(m[1]); if (n >= 1 && n <= 7) return { perWeek: n, raw: m[0] }; }
  // Les jours nommés restent dans le titre (raw vide) : « Pilates le mardi et le jeudi ».
  const days = namedDays(text);
  if (days.length > 0) return { perWeek: days.length, raw: '', days };
  m = WEEKEND.exec(text);
  if (m) return { perWeek: 2, raw: '', days: [6, 7] };
  return null;
}

export function parseSentence(input: string): ParsedGoal | null {
  const text = (input || '').replace(/\s+/g, ' ').trim();
  if (text.length < 2) return null;

  const act = ACTIVITIES.find(a => a.re.test(text)) ?? null;
  const freq = frequencyIn(text);
  // La mesure se cherche hors du morceau « 3 fois par semaine » (sinon « 3 h par semaine » se lit deux fois).
  const without = freq && freq.raw ? text.replace(freq.raw, ' ') : text;
  const measure0 = amountIn(without);
  // L'épreuve : la distance lue (km seulement) et le temps visé, retiré du titre.
  // Une distance seule (« 13km », « 10 km », la phrase de Soinic) : de la course à pied, le cas de loin le plus courant.
  const raceAct = act?.key ?? (measure0?.unit === 'km' ? 'running' : undefined);
  const race = raceIn(without, raceAct, measure0?.unit === 'km' ? measure0.amount : undefined);
  // « 10 km en 50 min » : la mesure est la distance, jamais les minutes de l'épreuve.
  const measure = race && measure0?.unit !== 'km' ? null : measure0;
  const without2 = race?.raw ? without.replace(race.raw, ' ') : without;
  const extra = EXTRA_EMOJI.find(([r]) => r.test(text))?.[1];
  const emoji = act?.emoji ?? extra ?? '🎯';
  const category = act?.category ?? 'autre';
  const rest = clean(without2);
  // Deux mots au moins et une phrase qui se lit comme un titre : on garde les mots de la personne.
  const ownWords = readsAsTitle(text) && (rest.split(' ').length >= 2 || (!!act?.own && rest.length >= 3));
  // Une fréquence chiffrée donnée avec des jours (« 2 fois par semaine, le mardi et le jeudi ») : les jours servent de rappel.
  const days = freq?.days ?? (freq ? namedDays(text) : []);

  // Une épreuve : un rythme (3 sorties par semaine d'office) qui vise une distance, et un temps si la phrase en dit un.
  if (race) {
    return {
      kind: 'rhythm', activity: raceAct!, category: act ? category : 'running', emoji: act ? emoji : '🏃', text: rest,
      perWeek: freq?.perWeek ?? 3, ...(freq ? {} : { guessed: true }),
      amount: race.km, unit: 'km', race: { km: race.km, min: race.min },
      ...(days.length > 0 && days.length < 7 ? { days } : {}), ...(ownWords ? { ownWords } : {}),
    };
  }
  if (freq) {
    // Une fréquence sans activité ni rien d'autre à dire (« 3 fois par semaine ») : du sport, par défaut.
    const activity = act?.key ?? (rest.length < 2 ? 'sport' : null);
    return {
      kind: 'rhythm', activity, category, emoji: activity === 'sport' && !act ? '💪' : emoji, text: rest,
      perWeek: freq.perWeek, amount: measure?.amount, unit: measure?.unit,
      ...(days.length > 0 && days.length < 7 ? { days } : {}), ...(ownWords ? { ownWords } : {}),
    };
  }
  // Un chiffre mesurable sans fréquence : un record (« 100 kg au bench », « courir 10 km »).
  if (measure) return { kind: 'record', activity: act?.key ?? null, category, emoji, text: rest, amount: measure.amount, unit: measure.unit };
  // Une activité reconnue sans chiffre : 3 fois par semaine, à corriger d'un geste.
  if (act) return { kind: 'rhythm', activity: act.key, category, emoji, text: rest, perWeek: 3, guessed: true, ...(ownWords ? { ownWords } : {}) };
  return null;
}

/**
 * La phrase gardée telle quelle quand rien n'est reconnu (essai du 19/11/2026) : un objectif libre, 3 fois par
 * semaine, que la personne corrige avec + et −. « Me remettre en forme », « aquagym », « pétanque »...
 */
export function freeGoal(input: string): ParsedGoal | null {
  const text = clean(input || '').slice(0, 80);
  if (text.length < 3) return null;
  const emoji = EXTRA_EMOJI.find(([r]) => r.test(text))?.[1] ?? '🎯';
  return { kind: 'rhythm', activity: null, category: 'autre', emoji, text, perWeek: 3, guessed: true };
}

/** Objectifs tout prêts, proposés quand la phrase n'est pas comprise (ou d'entrée, champ vide). */
// Trois objectifs tout prêts, chacun cohérent avec sa pratique (Yllan, 12/11/2026) : le nom, le rythme et la durée
// sont ceux du profil « Régulier » de la discipline (SportCarousel : Hyrox 4 séances sur 8 semaines, running 3 sur 8).
// Si les profils de SportCarousel changent, reporter les chiffres ici.
export const READY_GOALS: ParsedGoal[] = [
  { kind: 'rhythm', activity: 'sport', category: 'autre', emoji: '💪', text: '', perWeek: 3, weeks: 4 },
  { kind: 'rhythm', activity: 'hyrox', category: 'hyrox', emoji: '🛷', text: '', perWeek: 4, weeks: 8, titleKey: 'sports.hyrox.title' },
  { kind: 'rhythm', activity: 'running', category: 'running', emoji: '🏃', text: '', perWeek: 3, weeks: 8, titleKey: 'sports.running.title' },
];

/** Les sports qui existent aussi sur le profil (users.sport, recherche par sport dans l'onglet Amis). */
export const PROFILE_SPORTS = ['musculation', 'street-workout', 'hyrox', 'running', 'cyclisme', 'combat', 'natation'];
