// COPIE de supabase/functions/_shared/texts.ts : ne pas modifier ici (node supabase/functions/sync-texts.mjs).
// Textes des notifications envoyées par le serveur, dans la langue de chaque personne (users.language).
// SOURCE UNIQUE : chaque fonction en a une copie « texts.ts » à côté de son index.ts (le déploiement ne prend que
// le dossier de la fonction). Après une modification ici : node supabase/functions/sync-texts.mjs, puis redéployer.
// Ne jamais écrire de tiret cadratin ni de point médian dans ces textes.

export type Lang = 'fr' | 'en' | 'es' | 'he';
const LANGS: Lang[] = ['fr', 'en', 'es', 'he'];
// Vide (comptes d'avant la version 1.1) ou inconnu : français, comme avant.
export const asLang = (l?: string | null): Lang => (LANGS.includes(l as Lang) ? (l as Lang) : 'fr');

export function fill(s: string, p: Record<string, string | number> = {}) {
  return s.replace(/\{(\w+)\}/g, (m, k) => (p[k] == null ? m : String(p[k])));
}

const LOCALES: Record<Lang, string> = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', he: 'he-IL' };
export const locale = (l: Lang) => LOCALES[l];
// 251,5 en français et en espagnol, 251.5 en anglais et en hébreu.
export const num = (l: Lang, n: number) => new Intl.NumberFormat(LOCALES[l], { maximumFractionDigits: 1 }).format(Math.round(n * 10) / 10);

// Unités enregistrées en base en français.
const UNITS: Record<Lang, Record<string, string>> = {
  fr: {},
  en: { 'séances': 'sessions', fois: 'times', pas: 'steps' },
  es: { 'séances': 'sesiones', fois: 'veces', pas: 'pasos' },
  he: { 'séances': 'אימונים', fois: 'פעמים', pas: 'צעדים', km: 'ק״מ', kg: 'ק״ג', min: 'דק׳', h: 'שע׳', reps: 'חזרות' },
};
export const unit = (l: Lang, u?: string | null) => (u ? UNITS[l][u] ?? u : '');

// Lieu par défaut écrit par l'app dans la langue de celui qui prévient (« la salle », « the gym »...) :
// on le réécrit dans la langue de celui qui reçoit.
const DEFAULT_PLACES = ['la salle', 'the gym', 'el gimnasio', 'חדר הכושר'];
export const isDefaultPlace = (p?: string | null) => !!p && DEFAULT_PLACES.includes(p.trim().toLowerCase());

// Résultat de défi écrit en français par le serveur (duel_close_due) : « Victoire 5 à 3 ».
export function duelResult(l: Lang, preview?: string | null): { kind: 'win' | 'lose' | 'draw'; text: string } | null {
  const m = (preview || '').match(/^(Victoire|Défaite|Égalité) (\d+) à (\d+)$/);
  if (!m) return null;
  const kind = m[1] === 'Victoire' ? 'win' : m[1] === 'Défaite' ? 'lose' : 'draw';
  return { kind, text: fill(T[l].duelResult[kind], { a: m[2], b: m[3] }) };
}

type Texts = {
  someone: string; yourFriend: string; gif: string; quote: string;
  andTwo: string; andMore: string; andMoreOne: string;
  onPost: string; onPostObj: string;
  reactionTitle: string; reactionBodyCaption: string; reactionBody: string;
  commentTitle: string; replyTitle: string; commentLikeTitle: string;
  nudgeTitle: string; nudgeBody: string;
  nudgeAnsweredTitle: string; nudgeAnsweredBody: string;
  congratsTitle: string; congratsBody: string; congratsBodyNoObj: string;
  friendPostTitleObj: string; friendPostTitle: string; friendPostBody: string;
  objectiveDoneTitle: string; objectiveDoneBody: string; objectiveDoneBodyNoObj: string;
  friendPostMoreOne: string; friendPostMore: string;
  circlePostedOne: string; circlePosted: string; circlePostedBody: string;
  circleCardTitleOne: string; circleCardTitle: string; circleCardSubtitle: string;
  /** Rendez-vous (phase 55, 11/12/2026) : un ami poste après ton heure (une seule fois), arrivée à la salle. */
  circleAfterTitle: string; circleAfterBody: string; rdvGymTitle: string; rdvGymBody: string;
  flameOutTitle: string; flameOutBody: string;
  // « Il ne manque que toi » (notify-week-bilan, mode last, 07/12/2026)
  lastOneTitle: string; lastOneBodyOne: string; lastOneBody: string;
  duoTagTitle: string; duoTagBodyObj: string; duoTagBody: string;
  duoDoneTitle: string; duoDoneBody: string;
  atGymTitlePlace: string; atGymTitle: string; atGymBody: string; defaultPlace: string;
  tagEndorseTitle: string; tagEndorseBodyTag: string; tagEndorseBody: string;
  friendRequestTitle: string; friendRequestBody: string;
  friendAcceptTitle: string; friendAcceptBody: string;
  inviteJoinedTitle: string; inviteJoinedBody: string;
  friendJoinedTitle: string; friendJoinedBody: string; friendJoinedBodyNoFriend: string;
  challengeInviteTitle: string; challengeInviteBody: string;
  challengeAcceptTitle: string; challengeAcceptBody: string;
  challengeResultTitle: string; challengeResultBody: string;
  duelResult: { win: string; lose: string; draw: string };
  // Carte du duo (Activité en direct)
  cardTitle: string; cardSubtitle: string; cardAlertBodyObj: string; cardAlertBody: string; cardRemaining: string;
  cardOrangeTitle: string; cardOrangeBody: string; cardRedTitle: string; cardRedBody: string;
  // Rappels du duo (sans carte)
  duoLeft30: string; duoLeft10: string;
  duoRemind1Title: string; duoRemind1Body: string; duoRemind2Title: string; duoRemind2Body: string;
  // Rappel de 19 h
  dailyTitle: string; dailyBodyPosted: string; dailyBodyPostedOne: string; dailyBodyNobody: string;
  dailyStreakTitle: string; dailyStreakBodyPosted: string; dailyStreakBodyPostedOne: string; dailyStreakBody: string;
  dailyDuelTitle: string; dailyDuelBehind: string; dailyDuelAhead: string; dailyDuelTie: string;
  dailyFirstTitle: string; dailyFirstBodyPosted: string; dailyFirstBodyPostedOne: string; dailyFirstBody: string;
  // Encouragements
  almostTitlePct: string; almostTitle: string; almostBody: string;
  friendsPostedOne: string; friendsPostedTwo: string;
  gap3Title: string; gap3Body: string; gap7Title: string; gap7Body: string; gap14Title: string; gap14Body: string;
  first1Title: string; first1Body: string; first3Title: string; first3Body: string; first7Title: string; first7Body: string;
  friendWaitTitle: string; friendWaitBody: string; friendWaitManyTitle: string; friendWaitManyBody: string;
  momentBack: string; cheerTitle: string; cheerBody: string;
  // Rappel au hasard
  random: string[];
  // Moment Reiz (phase 29)
  weekRiskTitle: string; weekRiskBodyOne: string; weekRiskBody: string; weekCardTitleOne: string; weekCardTitle: string; weekCardSubtitle: string; dayCardTitle: string;
  momentSessionTitle: string; momentRecoveryTitle: string; momentSession: string[]; momentRecovery: string[];
  momentFriendsOne: string; momentFriends: string;
  // Bilan du cercle, le dimanche à 18 h (notify-week-bilan, 04/12/2026)
  weekBilanTitle: string; weekBilanCountOne: string; weekBilanCount: string; weekBilanNone: string; weekBilanAll: string;
  weekBilanFirst: string; weekBilanFirstYou: string; weekBilanYouDone: string; weekBilanOneLeft: string; weekBilanReset: string;
  // Défi des promos, le dimanche à 19 h (notify-promo-challenge, 11/12/2026). {rank} : « 2e », « 2nd », « 2.ª », « 2 ».
  promoTitle: string; promoWeekFirst: string; promoWeekTied: string; promoWeekRank: string;
  promoEndFirst: string; promoEndTied: string; promoEndRank: string; promoNobody: string;
  promoPassOne: string; promoPass: string; promoYourTurn: string; promoHold: string; promoReset: string; promoFinal: string;
};

export const T: Record<Lang, Texts> = {
  fr: {
    someone: "Quelqu'un", yourFriend: 'Ton ami', gif: 'GIF', quote: '« {text} »',
    andTwo: '{a} et {b}', andMore: '{a}, {b} et {n} autres', andMoreOne: '{a}, {b} et 1 autre',
    onPost: 'ton post', onPostObj: 'ton post {obj}',
    reactionTitle: '{name} a réagi {emoji}', reactionBodyCaption: 'Sur {post} : « {caption} »', reactionBody: 'Sur {post}',
    commentTitle: '{name} a commenté {post}', replyTitle: "{name} t'a répondu", commentLikeTitle: '{name} a aimé ton commentaire ❤️',
    congratsTitle: '{name} te félicite {emoji}', congratsBody: 'Pour ton objectif tenu : {obj}', congratsBodyNoObj: 'Pour ton objectif tenu.',
    nudgeTitle: '{name} te relance 💪', nudgeBody: "Ça fait quelques jours sans séance. Poste la prochaine, ton cercle t'attend.",
    nudgeAnsweredTitle: '{name} a posté après ta relance 🔥', nudgeAnsweredBody: 'Ta relance a marché. Va voir sa séance.',
    friendPostTitleObj: '{name} a posté : {obj}', friendPostTitle: '{name} vient de publier', friendPostBody: 'Viens voir sa progression et réagis.',
    objectiveDoneTitle: '🏆 {name} a atteint son objectif', objectiveDoneBody: '« {obj} ». Va lui dire bravo.', objectiveDoneBodyNoObj: 'Va lui dire bravo.',
    friendPostMoreOne: 'Et 1 autre post de ton cercle.', friendPostMore: 'Et {n} autres posts de ton cercle.',
    circlePostedOne: "{names} a posté aujourd'hui", circlePosted: "{names} ont posté aujourd'hui", circlePostedBody: 'Et toi ? Poste ta séance du jour.',
    circleCardTitleOne: '{names} a posté', circleCardTitle: '{names} ont posté', circleCardSubtitle: 'Et toi ? À ton tour',
    circleAfterTitle: '{name} vient de poster', circleAfterBody: 'Et toi ?', rdvGymTitle: 'Tu es à la salle', rdvGymBody: 'Ta photo du jour ?',
    flameOutTitle: "Ta flamme de {n} s'éteint ce soir", flameOutBody: 'Une séance et elle continue.',
    lastOneTitle: 'Il ne manque que toi', lastOneBodyOne: 'Tes {n} amis ont validé leur semaine. Une séance et ton cercle est au complet.', lastOneBody: 'Tes {n} amis ont validé leur semaine. Encore {left} séances et ton cercle est au complet.',
    duoTagTitle: "{name} t'a identifié dans sa séance 🤝", duoTagBodyObj: "{obj}. Poste la tienne dans l'heure pour valider le duo.", duoTagBody: "Poste la tienne dans l'heure pour valider le duo.",
    duoDoneTitle: "🤝 Duo validé avec {name}", duoDoneBody: "Vous avez posté tous les deux. Bien joué.",
    atGymTitlePlace: '{name} est à {place} 💪', atGymTitle: '{name} est à la salle 💪', atGymBody: "Viens t'entraîner avec {first}.", defaultPlace: 'la salle',
    tagEndorseTitle: '{name} a validé ton tag', tagEndorseBodyTag: '« {tag} » sur ton profil', tagEndorseBody: 'Va voir ton profil.',
    friendRequestTitle: '{name} veut rejoindre ton cercle', friendRequestBody: 'Accepte pour suivre ses progrès, et lui les tiens.',
    inviteJoinedTitle: '{name} a rejoint Reiz avec ton lien', inviteJoinedBody: 'Vous êtes amis. Va voir son objectif.',
    friendJoinedTitle: "{name} vient d'arriver sur Reiz", friendJoinedBody: 'Vous avez {friend} en commun. Vous vous connaissez ?', friendJoinedBodyNoFriend: 'Vous avez un ami en commun. Vous vous connaissez ?',
    friendAcceptTitle: '{name} a accepté ta demande', friendAcceptBody: 'Vous êtes dans le même cercle. Va voir ses objectifs.',
    challengeInviteTitle: '{name} te défie 🔥', challengeInviteBody: "Un duel d'une semaine : qui s'entraîne sur le plus de jours ? Réponds dans l'appli.",
    challengeAcceptTitle: '{name} relève ton défi 💪', challengeAcceptBody: "C'est parti pour 7 jours. Chaque jour où tu postes une séance compte.",
    challengeResultTitle: '{icon} Défi terminé contre {name}', challengeResultBody: 'Va voir le résultat.',
    duelResult: { win: 'Victoire {a} à {b}', lose: 'Défaite {a} à {b}', draw: 'Égalité {a} à {b}' },
    cardTitle: "{first} t'attend 🤝", cardSubtitle: 'Poste ta séance pour valider le duo',
    cardAlertBodyObj: '{obj}. Tu as une heure pour poster la tienne et valider le duo.', cardAlertBody: 'Tu as une heure pour poster la tienne et valider le duo.', cardRemaining: 'restant',
    cardOrangeTitle: '⏳ Plus que 20 min pour ton duo avec {who}', cardOrangeBody: 'Poste ta séance pour valider le duo.',
    cardRedTitle: '⏳ Dernières minutes pour ton duo avec {who}', cardRedBody: 'Poste ta séance maintenant pour valider le duo.',
    duoLeft30: 'environ 30 minutes', duoLeft10: 'environ 10 minutes',
    duoRemind1Title: '⏳ Ton duo avec {who} expire bientôt', duoRemind1Body: 'Il te reste {left} pour poster ta séance.',
    duoRemind2Title: '⏳ Dernière ligne droite pour ton duo avec {who}', duoRemind2Body: 'Il reste {left} : poste ta séance maintenant pour valider le duo.',
    dailyTitle: "⏰ Pas encore posté aujourd'hui", dailyBodyPosted: "{names} ont déjà posté aujourd'hui. Et toi ?", dailyBodyPostedOne: "{names} a déjà posté aujourd'hui. Et toi ?",
    dailyBodyNobody: "Personne n'a encore posté dans ton cercle. Montre l'exemple.",
    dailyStreakTitle: '🔥 Ta série de {n} semaines est en jeu', dailyStreakBodyPosted: "Une séance aujourd'hui et tu restes dans le rythme. {names} ont déjà posté.",
    dailyStreakBodyPostedOne: "Une séance aujourd'hui et tu restes dans le rythme. {names} a déjà posté.", dailyStreakBody: "Ta semaine se joue maintenant : une séance aujourd'hui et tu restes dans le rythme.",
    dailyDuelTitle: '⚔️ Ton duel contre {who}', dailyDuelBehind: "Il mène {theirs} à {mine}. Poste aujourd'hui pour revenir.",
    dailyDuelAhead: "Tu mènes {mine} à {theirs}. Poste aujourd'hui pour creuser l'écart.", dailyDuelTie: 'Égalité {mine} à {theirs}. Ta séance du jour fait la différence.',
    dailyFirstTitle: '📸 Ton premier post', dailyFirstBodyPosted: "{names} ont posté aujourd'hui. Ton cercle attend ta première photo.",
    dailyFirstBodyPostedOne: "{names} a posté aujourd'hui. Ton cercle attend ta première photo.", dailyFirstBody: 'Ton cercle attend ta première photo. Une seule suffit pour commencer.',
    almostTitlePct: 'Plus que {left} % 🔥', almostTitle: 'Plus que {left} {unit} 🔥', almostBody: '« {obj} » : {cur} / {target}{pct}. Tu y es presque.',
    friendsPostedOne: '{a} a posté ces derniers jours.', friendsPostedTwo: '{a} et {b} ont posté ces derniers jours.',
    gap3Title: 'Ça fait 3 jours 👀', gap3Body: 'Une petite séance suffit pour relancer la machine.',
    gap7Title: 'Une semaine sans poster', gap7Body: 'Reviens avec une séance, même courte.',
    gap14Title: 'Ton cercle pense à toi', gap14Body: 'Pose-toi un petit objectif et reprends en douceur.',
    first1Title: "Ton premier post t'attend 📸", first1Body: '« {obj} » commence avec une photo. Ton cercle la verra tout de suite.',
    first3Title: "Ton cercle ne t'a pas encore vu 👀", first3Body: "Une photo de ta séance pour « {obj} », et ils pourront t'encourager.",
    first7Title: 'Une semaine sur Reiz', first7Body: 'Poste ta première séance pour « {obj} ». Une seule suffit pour lancer ta série.',
    friendWaitTitle: '{name} attend ta réponse 👋', friendWaitBody: "Accepte sa demande pour vous suivre l'un l'autre sur Reiz.",
    friendWaitManyTitle: '{n} personnes attendent ta réponse 👋', friendWaitManyBody: '{names} veulent rejoindre ton cercle.',
    momentBack: "« {obj} » t'attend. Une petite séance suffit.", cheerTitle: "{name} n'a pas posté depuis {n} jours 👀", cheerBody: "Un petit coup de pouce de ta part ?",
    random: [
      'Ton cercle attend ta progression.',
      "Les meilleurs ne s'arrêtent jamais. Et toi ?",
      'Montre à ton cercle ce dont tu es capable.',
      "Ta streak t'attend. Lance-toi.",
      "Un petit update aujourd'hui ? Tes amis regardent.",
      'Ça fait un moment, où en es-tu ?',
      'Chaque jour compte. Poste ta progression.',
      'Ton cercle progresse. Tu ne veux pas rester en arrière ?',
    ],
    weekRiskTitle: "Ta semaine se joue aujourd'hui", weekRiskBodyOne: "Il te reste 1 séance à poster avant minuit pour tenir ta semaine.", weekRiskBody: "Encore {n} séances à poster cette semaine, et plus un jour de marge. Poste celle d'aujourd'hui.", weekCardTitleOne: "1 séance à faire", weekCardTitle: "{n} séances à faire", weekCardSubtitle: "Poste avant minuit pour tenir ta semaine",
    dayCardTitle: "Ta séance du jour",
    momentSessionTitle: "⚡ Ta séance du jour", momentRecoveryTitle: "🛌 Ta récup du jour",
    momentSession: [
      "C'est l'heure. Ta séance ne va pas se poster toute seule.",
      "Tu as jusqu'à minuit pour prouver que tu n'es pas sur le canapé.",
      "Ton objectif t'attend. Et il n'est pas très patient.",
      "La salle ou le canapé ? Tu as jusqu'à minuit pour nous montrer.",
      "Ton cercle regarde. Montre-lui ta séance avant minuit.",
      "Tu as dû t'entraîner aujourd'hui. N'oublie pas de poster ta séance.",
    ],
    momentRecovery: [
      "Étirements, sieste ou pizza ? Montre-nous, aujourd'hui c'est autorisé.",
      "Jour off. Une photo de ta récup et ta série continue.",
      "Le canapé compte aussi. Tu as 10 minutes pour le prouver.",
      "Récupérer, c'est s'entraîner. Montre ta récup du jour.",
    ],
    momentFriendsOne: "{names} a déjà posté.", momentFriends: "{names} ont déjà posté.",
    weekBilanTitle: "Bilan du cercle", weekBilanCountOne: "{n} sur {total} a validé sa semaine.", weekBilanCount: "{n} sur {total} ont validé leur semaine.",
    weekBilanNone: "Personne n'a encore validé sa semaine.", weekBilanAll: "Tout ton cercle a validé sa semaine : {n} sur {n}.",
    weekBilanFirst: "{name} a validé en premier.", weekBilanFirstYou: "Tu as validé en premier.", weekBilanYouDone: "Ta semaine est validée.",
    weekBilanOneLeft: "Il te manque 1 séance, tu as jusqu'à minuit.", weekBilanReset: "Lundi, tout repart à zéro.",
    promoTitle: "Défi {name}", promoWeekFirst: "Ta promo est 1re de la semaine {week}.", promoWeekTied: "Ta promo est à égalité en tête de la semaine {week}.",
    promoWeekRank: "Ta promo est {rank} de la semaine {week}.", promoEndFirst: "Dernier soir du défi : ta promo est 1re au général.",
    promoEndTied: "Dernier soir du défi : ta promo est à égalité en tête.", promoEndRank: "Dernier soir du défi : ta promo est {rank} au général.",
    promoNobody: "Aucune promo n'a encore de séance cette semaine. Une séance ce soir et la tienne passe en tête.",
    promoPassOne: "Encore 1 séance avant minuit pour passer devant {ahead}.", promoPass: "Encore {n} séances avant minuit pour passer devant {ahead}.",
    promoYourTurn: "Ta séance de ce soir compte encore.", promoHold: "Tout se joue avant minuit.", promoReset: "Lundi, tout repart à zéro.",
    promoFinal: "Le résultat tombe à minuit.",
  },
  en: {
    someone: 'Someone', yourFriend: 'Your friend', gif: 'GIF', quote: '"{text}"',
    andTwo: '{a} and {b}', andMore: '{a}, {b} and {n} others', andMoreOne: '{a}, {b} and 1 other',
    onPost: 'your post', onPostObj: 'your post {obj}',
    reactionTitle: '{name} reacted {emoji}', reactionBodyCaption: 'On {post}: "{caption}"', reactionBody: 'On {post}',
    commentTitle: '{name} commented on {post}', replyTitle: '{name} replied to you', commentLikeTitle: '{name} liked your comment ❤️',
    congratsTitle: '{name} congratulates you {emoji}', congratsBody: 'For the goal you kept: {obj}', congratsBodyNoObj: 'For the goal you kept.',
    nudgeTitle: '{name} is nudging you 💪', nudgeBody: "It's been a few days without a session. Post the next one, your circle is waiting.",
    nudgeAnsweredTitle: '{name} posted after your nudge 🔥', nudgeAnsweredBody: 'Your nudge worked. Go see the session.',
    friendPostTitleObj: '{name} posted: {obj}', friendPostTitle: '{name} just posted', friendPostBody: 'Come see their progress and react.',
    objectiveDoneTitle: '🏆 {name} reached their goal', objectiveDoneBody: '"{obj}". Go cheer them on.', objectiveDoneBodyNoObj: 'Go cheer them on.',
    friendPostMoreOne: 'Plus 1 more post from your circle.', friendPostMore: 'Plus {n} more posts from your circle.',
    circlePostedOne: '{names} posted today', circlePosted: '{names} posted today', circlePostedBody: "What about you? Post today's session.",
    circleCardTitleOne: '{names} posted', circleCardTitle: '{names} posted', circleCardSubtitle: 'Your turn to post',
    circleAfterTitle: '{name} just posted', circleAfterBody: 'What about you?', rdvGymTitle: "You're at the gym", rdvGymBody: "Today's photo?",
    flameOutTitle: 'Your {n} flame goes out tonight', flameOutBody: 'One session and it keeps going.',
    lastOneTitle: "You're the only one left", lastOneBodyOne: 'Your {n} friends have completed their week. One session and your circle is complete.', lastOneBody: 'Your {n} friends have completed their week. {left} more sessions and your circle is complete.',
    duoTagTitle: '{name} tagged you in their session 🤝', duoTagBodyObj: '{obj}. Post yours within the hour to confirm the duo.', duoTagBody: 'Post yours within the hour to confirm the duo.',
    duoDoneTitle: "🤝 Duo confirmed with {name}", duoDoneBody: "You both posted. Nice work.",
    atGymTitlePlace: '{name} is at {place} 💪', atGymTitle: '{name} is at the gym 💪', atGymBody: 'Go train with {first}.', defaultPlace: 'the gym',
    tagEndorseTitle: '{name} endorsed your tag', tagEndorseBodyTag: '"{tag}" on your profile', tagEndorseBody: 'Go check your profile.',
    friendRequestTitle: '{name} wants to join your circle', friendRequestBody: 'Accept to follow their progress, and they follow yours.',
    inviteJoinedTitle: '{name} joined Reiz with your link', inviteJoinedBody: "You're friends. Go see their goal.",
    friendJoinedTitle: '{name} just joined Reiz', friendJoinedBody: 'You both know {friend}. Do you know each other?', friendJoinedBodyNoFriend: 'You have a friend in common. Do you know each other?',
    friendAcceptTitle: '{name} accepted your request', friendAcceptBody: "You're in the same circle. Go see their goals.",
    challengeInviteTitle: '{name} challenges you 🔥', challengeInviteBody: 'A one-week duel: who trains on the most days? Reply in the app.',
    challengeAcceptTitle: '{name} accepted your challenge 💪', challengeAcceptBody: '7 days, here we go. Every day you post a session counts.',
    challengeResultTitle: '{icon} Challenge over against {name}', challengeResultBody: 'Go see the result.',
    duelResult: { win: 'Win {a} to {b}', lose: 'Loss {a} to {b}', draw: 'Tie {a} to {b}' },
    cardTitle: '{first} is waiting for you 🤝', cardSubtitle: 'Post your session to confirm the duo',
    cardAlertBodyObj: '{obj}. You have one hour to post yours and confirm the duo.', cardAlertBody: 'You have one hour to post yours and confirm the duo.', cardRemaining: 'left',
    cardOrangeTitle: '⏳ Only 20 min left for your duo with {who}', cardOrangeBody: 'Post your session to confirm the duo.',
    cardRedTitle: '⏳ Final minutes for your duo with {who}', cardRedBody: 'Post your session now to confirm the duo.',
    duoLeft30: 'about 30 minutes', duoLeft10: 'about 10 minutes',
    duoRemind1Title: '⏳ Your duo with {who} expires soon', duoRemind1Body: 'You have {left} left to post your session.',
    duoRemind2Title: '⏳ Final stretch for your duo with {who}', duoRemind2Body: '{left} left: post your session now to confirm the duo.',
    dailyTitle: "⏰ You haven't posted today", dailyBodyPosted: '{names} already posted today. What about you?', dailyBodyPostedOne: '{names} already posted today. What about you?',
    dailyBodyNobody: 'Nobody in your circle has posted yet. Lead the way.',
    dailyStreakTitle: '🔥 Your {n}-week streak is on the line', dailyStreakBodyPosted: 'One session today keeps you on pace. {names} already posted.',
    dailyStreakBodyPostedOne: 'One session today keeps you on pace. {names} already posted.', dailyStreakBody: 'Your week is decided now: one session today keeps you on pace.',
    dailyDuelTitle: '⚔️ Your duel against {who}', dailyDuelBehind: "They're leading {theirs} to {mine}. Post today to catch up.",
    dailyDuelAhead: "You're leading {mine} to {theirs}. Post today to pull ahead.", dailyDuelTie: "Tied {mine} to {theirs}. Today's session makes the difference.",
    dailyFirstTitle: '📸 Your first post', dailyFirstBodyPosted: '{names} posted today. Your circle is waiting for your first photo.',
    dailyFirstBodyPostedOne: '{names} posted today. Your circle is waiting for your first photo.', dailyFirstBody: 'Your circle is waiting for your first photo. Just one is enough to start.',
    almostTitlePct: 'Only {left}% to go 🔥', almostTitle: 'Only {left} {unit} to go 🔥', almostBody: '"{obj}": {cur} / {target}{pct}. You\'re almost there.',
    friendsPostedOne: '{a} posted in the last few days.', friendsPostedTwo: '{a} and {b} posted in the last few days.',
    gap3Title: "It's been 3 days 👀", gap3Body: 'One short session is enough to get going again.',
    gap7Title: 'A week without posting', gap7Body: 'Come back with a session, even a short one.',
    gap14Title: 'Your circle is thinking of you', gap14Body: 'Set yourself a small goal and ease back in.',
    first1Title: 'Your first post is waiting 📸', first1Body: '"{obj}" starts with one photo. Your circle will see it right away.',
    first3Title: "Your circle hasn't seen you yet 👀", first3Body: 'One photo of your session for "{obj}" and they can cheer you on.',
    first7Title: 'One week on Reiz', first7Body: 'Post your first session for "{obj}". Just one is enough to start your streak.',
    friendWaitTitle: '{name} is waiting for your answer 👋', friendWaitBody: 'Accept their request to follow each other on Reiz.',
    friendWaitManyTitle: '{n} people are waiting for your answer 👋', friendWaitManyBody: '{names} want to join your circle.',
    momentBack: "\"{obj}\" is waiting. One short session is enough.", cheerTitle: "{name} hasn't posted for {n} days 👀", cheerBody: "A little nudge from you?",
    random: [
      'Your circle is waiting for your progress.',
      'The best never stop. What about you?',
      "Show your circle what you're capable of.",
      'Your streak is waiting. Go for it.',
      'A quick update today? Your friends are watching.',
      "It's been a while, how's it going?",
      'Every day counts. Post your progress.',
      "Your circle is moving forward. Don't fall behind.",
    ],
    weekRiskTitle: "Your week is decided today", weekRiskBodyOne: "You have 1 session left to post before midnight to keep your week.", weekRiskBody: "{n} sessions left to post this week, and no spare day. Post today's.", weekCardTitleOne: "1 session to go", weekCardTitle: "{n} sessions to go", weekCardSubtitle: "Post before midnight to keep your week",
    dayCardTitle: "Your session of the day",
    momentSessionTitle: "⚡ Your session of the day", momentRecoveryTitle: "🛌 Your recovery of the day",
    momentSession: [
      "It's time. Your session won't post itself.",
      "You have until midnight to prove you're not on the couch.",
      "Your goal is waiting. And it's not very patient.",
      "Gym or couch? You have until midnight to show us.",
      "Your circle is watching. Show them your session before midnight.",
      "You must have trained today. Don't forget to post your session.",
    ],
    momentRecovery: [
      "Stretching, nap or pizza? Show us, today it's allowed.",
      "Day off. One photo of your recovery and your streak keeps going.",
      "The couch counts too. You've got 10 minutes to prove it.",
      "Recovery is training too. Show us your recovery of the day.",
    ],
    momentFriendsOne: "{names} already posted.", momentFriends: "{names} already posted.",
    weekBilanTitle: "Circle recap", weekBilanCountOne: "{n} of {total} has completed their week.", weekBilanCount: "{n} of {total} have completed their week.",
    weekBilanNone: "No one has completed their week yet.", weekBilanAll: "Your whole circle completed its week: {n} of {n}.",
    weekBilanFirst: "{name} got there first.", weekBilanFirstYou: "You got there first.", weekBilanYouDone: "Your week is complete.",
    weekBilanOneLeft: "You are 1 session short, you have until midnight.", weekBilanReset: "On Monday, it all starts over.",
    promoTitle: "{name} challenge", promoWeekFirst: "Your class is 1st in week {week}.", promoWeekTied: "Your class is tied for 1st in week {week}.",
    promoWeekRank: "Your class is {rank} in week {week}.", promoEndFirst: "Last night of the challenge: your class is 1st overall.",
    promoEndTied: "Last night of the challenge: your class is tied for 1st.", promoEndRank: "Last night of the challenge: your class is {rank} overall.",
    promoNobody: "No class has a session yet this week. One session tonight and yours takes the lead.",
    promoPassOne: "1 more session before midnight to pass {ahead}.", promoPass: "{n} more sessions before midnight to pass {ahead}.",
    promoYourTurn: "Your session tonight still counts.", promoHold: "It all comes down to midnight.", promoReset: "On Monday, it all starts over.",
    promoFinal: "The result is in at midnight.",
  },
  es: {
    someone: 'Alguien', yourFriend: 'Tu amigo', gif: 'GIF', quote: '«{text}»',
    andTwo: '{a} y {b}', andMore: '{a}, {b} y {n} más', andMoreOne: '{a}, {b} y 1 más',
    onPost: 'tu publicación', onPostObj: 'tu publicación {obj}',
    reactionTitle: '{name} ha reaccionado {emoji}', reactionBodyCaption: 'En {post}: «{caption}»', reactionBody: 'En {post}',
    commentTitle: '{name} ha comentado {post}', replyTitle: '{name} te ha respondido', commentLikeTitle: '{name} ha dado me gusta a tu comentario ❤️',
    congratsTitle: '{name} te felicita {emoji}', congratsBody: 'Por el objetivo que cumpliste: {obj}', congratsBodyNoObj: 'Por el objetivo que cumpliste.',
    nudgeTitle: '{name} te da un empujón 💪', nudgeBody: 'Llevas unos días sin sesión. Publica la próxima, tu círculo te espera.',
    nudgeAnsweredTitle: '{name} publicó tras tu empujón 🔥', nudgeAnsweredBody: 'Tu empujón funcionó. Mira su sesión.',
    friendPostTitleObj: '{name} ha publicado: {obj}', friendPostTitle: '{name} acaba de publicar', friendPostBody: 'Ven a ver su progreso y reacciona.',
    objectiveDoneTitle: '🏆 {name} ha alcanzado su objetivo', objectiveDoneBody: '«{obj}». Ve a darle la enhorabuena.', objectiveDoneBodyNoObj: 'Ve a darle la enhorabuena.',
    friendPostMoreOne: 'Y 1 publicación más de tu círculo.', friendPostMore: 'Y {n} publicaciones más de tu círculo.',
    circlePostedOne: '{names} ha publicado hoy', circlePosted: '{names} han publicado hoy', circlePostedBody: '¿Y tú? Publica tu sesión de hoy.',
    circleCardTitleOne: '{names} ha publicado', circleCardTitle: '{names} han publicado', circleCardSubtitle: '¿Y tú? Te toca',
    circleAfterTitle: '{name} acaba de publicar', circleAfterBody: '¿Y tú?', rdvGymTitle: 'Estás en el gimnasio', rdvGymBody: '¿Tu foto del día?',
    flameOutTitle: 'Tu llama de {n} se apaga esta noche', flameOutBody: 'Una sesión y sigue encendida.',
    lastOneTitle: 'Solo faltas tú', lastOneBodyOne: 'Tus {n} amigos han completado su semana. Una sesión y tu círculo está completo.', lastOneBody: 'Tus {n} amigos han completado su semana. {left} sesiones más y tu círculo está completo.',
    duoTagTitle: '{name} te ha etiquetado en su sesión 🤝', duoTagBodyObj: '{obj}. Publica la tuya antes de una hora para confirmar el dúo.', duoTagBody: 'Publica la tuya antes de una hora para confirmar el dúo.',
    duoDoneTitle: "🤝 Dúo confirmado con {name}", duoDoneBody: "Habéis publicado los dos. Bien hecho.",
    atGymTitlePlace: '{name} está en {place} 💪', atGymTitle: '{name} está en el gimnasio 💪', atGymBody: 'Ve a entrenar con {first}.', defaultPlace: 'el gimnasio',
    tagEndorseTitle: '{name} ha validado tu etiqueta', tagEndorseBodyTag: '«{tag}» en tu perfil', tagEndorseBody: 'Ve a ver tu perfil.',
    friendRequestTitle: '{name} quiere unirse a tu círculo', friendRequestBody: 'Acepta para seguir su progreso, y que siga el tuyo.',
    inviteJoinedTitle: '{name} se ha unido a Reiz con tu enlace', inviteJoinedBody: 'Ya sois amigos. Ve a ver su objetivo.',
    friendJoinedTitle: '{name} acaba de llegar a Reiz', friendJoinedBody: 'Tenéis a {friend} en común. ¿Os conocéis?', friendJoinedBodyNoFriend: 'Tenéis un amigo en común. ¿Os conocéis?',
    friendAcceptTitle: '{name} ha aceptado tu solicitud', friendAcceptBody: 'Estáis en el mismo círculo. Ve a ver sus objetivos.',
    challengeInviteTitle: '{name} te reta 🔥', challengeInviteBody: 'Un duelo de una semana: ¿quién entrena más días? Responde en la app.',
    challengeAcceptTitle: '{name} acepta tu reto 💪', challengeAcceptBody: 'Arrancan 7 días. Cuenta cada día en que publicas una sesión.',
    challengeResultTitle: '{icon} Reto terminado contra {name}', challengeResultBody: 'Ve a ver el resultado.',
    duelResult: { win: 'Victoria {a} a {b}', lose: 'Derrota {a} a {b}', draw: 'Empate {a} a {b}' },
    cardTitle: '{first} te espera 🤝', cardSubtitle: 'Publica tu sesión para confirmar el dúo',
    cardAlertBodyObj: '{obj}. Tienes una hora para publicar la tuya y confirmar el dúo.', cardAlertBody: 'Tienes una hora para publicar la tuya y confirmar el dúo.', cardRemaining: 'restante',
    cardOrangeTitle: '⏳ Solo quedan 20 min para tu dúo con {who}', cardOrangeBody: 'Publica tu sesión para confirmar el dúo.',
    cardRedTitle: '⏳ Últimos minutos para tu dúo con {who}', cardRedBody: 'Publica tu sesión ahora para confirmar el dúo.',
    duoLeft30: 'unos 30 minutos', duoLeft10: 'unos 10 minutos',
    duoRemind1Title: '⏳ Tu dúo con {who} caduca pronto', duoRemind1Body: 'Te quedan {left} para publicar tu sesión.',
    duoRemind2Title: '⏳ Recta final para tu dúo con {who}', duoRemind2Body: 'Quedan {left}: publica tu sesión ahora para confirmar el dúo.',
    dailyTitle: '⏰ Aún no has publicado hoy', dailyBodyPosted: '{names} ya han publicado hoy. ¿Y tú?', dailyBodyPostedOne: '{names} ya ha publicado hoy. ¿Y tú?',
    dailyBodyNobody: 'Nadie de tu círculo ha publicado todavía. Da ejemplo.',
    dailyStreakTitle: '🔥 Tu racha de {n} semanas está en juego', dailyStreakBodyPosted: 'Una sesión hoy y mantienes el ritmo. {names} ya han publicado.',
    dailyStreakBodyPostedOne: 'Una sesión hoy y mantienes el ritmo. {names} ya ha publicado.', dailyStreakBody: 'Tu semana se decide ahora: una sesión hoy y mantienes el ritmo.',
    dailyDuelTitle: '⚔️ Tu duelo contra {who}', dailyDuelBehind: 'Va ganando {theirs} a {mine}. Publica hoy para remontar.',
    dailyDuelAhead: 'Vas ganando {mine} a {theirs}. Publica hoy para ampliar la ventaja.', dailyDuelTie: 'Empate {mine} a {theirs}. Tu sesión de hoy marca la diferencia.',
    dailyFirstTitle: '📸 Tu primera publicación', dailyFirstBodyPosted: '{names} han publicado hoy. Tu círculo espera tu primera foto.',
    dailyFirstBodyPostedOne: '{names} ha publicado hoy. Tu círculo espera tu primera foto.', dailyFirstBody: 'Tu círculo espera tu primera foto. Basta con una para empezar.',
    almostTitlePct: 'Solo te queda un {left} % 🔥', almostTitle: 'Solo te quedan {left} {unit} 🔥', almostBody: '«{obj}»: {cur} / {target}{pct}. Ya casi lo tienes.',
    friendsPostedOne: '{a} ha publicado estos días.', friendsPostedTwo: '{a} y {b} han publicado estos días.',
    gap3Title: 'Ya van 3 días 👀', gap3Body: 'Basta una sesión corta para volver a arrancar.',
    gap7Title: 'Una semana sin publicar', gap7Body: 'Vuelve con una sesión, aunque sea corta.',
    gap14Title: 'Tu círculo piensa en ti', gap14Body: 'Márcate un objetivo pequeño y retoma con calma.',
    first1Title: 'Tu primera publicación te espera 📸', first1Body: '«{obj}» empieza con una foto. Tu círculo la verá enseguida.',
    first3Title: 'Tu círculo aún no te ha visto 👀', first3Body: 'Una foto de tu sesión para «{obj}» y podrán animarte.',
    first7Title: 'Una semana en Reiz', first7Body: 'Publica tu primera sesión para «{obj}». Basta con una para empezar tu racha.',
    friendWaitTitle: '{name} espera tu respuesta 👋', friendWaitBody: 'Acepta su solicitud para seguiros en Reiz.',
    friendWaitManyTitle: '{n} personas esperan tu respuesta 👋', friendWaitManyBody: '{names} quieren unirse a tu círculo.',
    momentBack: "«{obj}» te espera. Basta una sesión corta.", cheerTitle: "{name} lleva {n} días sin publicar 👀", cheerBody: "¿Un empujoncito de tu parte?",
    random: [
      'Tu círculo espera tu progreso.',
      'Los mejores nunca se detienen. ¿Y tú?',
      'Demuestra a tu círculo de lo que eres capaz.',
      'Tu racha te espera. ¡Vamos!',
      '¿Una actualización hoy? Tus amigos están mirando.',
      'Hace tiempo que no publicas, ¿cómo vas?',
      'Cada día cuenta. Publica tu progreso.',
      'Tu círculo avanza. ¿No querrás quedarte atrás?',
    ],
    weekRiskTitle: "Tu semana se decide hoy", weekRiskBodyOne: "Te queda 1 sesión por publicar antes de medianoche para cumplir tu semana.", weekRiskBody: "Te quedan {n} sesiones por publicar esta semana y ningún día de margen. Publica la de hoy.", weekCardTitleOne: "Te queda 1 sesión", weekCardTitle: "Te quedan {n} sesiones", weekCardSubtitle: "Publica antes de medianoche para cumplir tu semana",
    dayCardTitle: "Tu sesión del día",
    momentSessionTitle: "⚡ Tu sesión del día", momentRecoveryTitle: "🛌 Tu recuperación del día",
    momentSession: [
      "Es la hora. Tu sesión no se va a publicar sola.",
      "Tienes hasta medianoche para demostrar que no estás en el sofá.",
      "Tu objetivo te espera. Y no es muy paciente.",
      "¿Gimnasio o sofá? Tienes hasta medianoche para enseñárnoslo.",
      "Tu círculo está mirando. Enséñale tu sesión antes de medianoche.",
      "Seguro que hoy has entrenado. No olvides publicar tu sesión.",
    ],
    momentRecovery: [
      "¿Estiramientos, siesta o pizza? Enséñanoslo, hoy está permitido.",
      "Día libre. Una foto de tu recuperación y tu racha sigue.",
      "El sofá también cuenta. Tienes 10 minutos para demostrarlo.",
      "Recuperar también es entrenar. Enseña tu recuperación del día.",
    ],
    momentFriendsOne: "{names} ya ha publicado.", momentFriends: "{names} ya han publicado.",
    weekBilanTitle: "Balance del círculo", weekBilanCountOne: "{n} de {total} ha completado su semana.", weekBilanCount: "{n} de {total} han completado su semana.",
    weekBilanNone: "Nadie ha completado su semana todavía.", weekBilanAll: "Todo tu círculo ha completado su semana: {n} de {n}.",
    weekBilanFirst: "{name} lo logró antes que nadie.", weekBilanFirstYou: "Lo lograste antes que nadie.", weekBilanYouDone: "Tu semana está completada.",
    weekBilanOneLeft: "Te falta 1 sesión, tienes hasta medianoche.", weekBilanReset: "El lunes, todo vuelve a empezar.",
    promoTitle: "Desafío {name}", promoWeekFirst: "Tu promoción va 1.ª en la semana {week}.", promoWeekTied: "Tu promoción va empatada en cabeza en la semana {week}.",
    promoWeekRank: "Tu promoción va {rank} en la semana {week}.", promoEndFirst: "Última noche del desafío: tu promoción va 1.ª en la general.",
    promoEndTied: "Última noche del desafío: tu promoción va empatada en cabeza.", promoEndRank: "Última noche del desafío: tu promoción va {rank} en la general.",
    promoNobody: "Ninguna promoción tiene aún una sesión esta semana. Una sesión esta noche y la tuya pasa a liderar.",
    promoPassOne: "1 sesión más antes de medianoche para adelantar a {ahead}.", promoPass: "{n} sesiones más antes de medianoche para adelantar a {ahead}.",
    promoYourTurn: "Tu sesión de esta noche todavía cuenta.", promoHold: "Todo se decide antes de medianoche.", promoReset: "El lunes, todo vuelve a empezar.",
    promoFinal: "El resultado llega a medianoche.",
  },
  he: {
    someone: 'מישהו', yourFriend: 'החבר/ה שלך', gif: 'GIF', quote: '"{text}"',
    andTwo: '{a} ו{b}', andMore: '{a}, {b} ועוד {n}', andMoreOne: '{a}, {b} ועוד אחד',
    onPost: 'הפוסט שלך', onPostObj: 'הפוסט שלך {obj}',
    reactionTitle: '{name} הגיב/ה {emoji}', reactionBodyCaption: 'על {post}: "{caption}"', reactionBody: 'על {post}',
    commentTitle: '{name} הגיב/ה על {post}', replyTitle: '{name} השיב/ה לך', commentLikeTitle: '{name} אהב/ה את התגובה שלך ❤️',
    congratsTitle: '{name} מברך/ת אותך {emoji}', congratsBody: 'על היעד שעמדת בו: {obj}', congratsBodyNoObj: 'על היעד שעמדת בו.',
    nudgeTitle: '{name} נותן/ת לך דחיפה 💪', nudgeBody: 'עברו כמה ימים בלי אימון. פרסמו את הבא, המעגל מחכה.',
    nudgeAnsweredTitle: '{name} פרסם/ה אחרי הדחיפה שלך 🔥', nudgeAnsweredBody: 'הדחיפה עבדה. בואו לראות את האימון.',
    friendPostTitleObj: '{name} פרסם/ה: {obj}', friendPostTitle: '{name} פרסם/ה עכשיו', friendPostBody: 'בואו לראות את ההתקדמות ולהגיב.',
    objectiveDoneTitle: '🏆 {name} השיג/ה את היעד', objectiveDoneBody: '"{obj}". לכו להגיד כל הכבוד.', objectiveDoneBodyNoObj: 'לכו להגיד כל הכבוד.',
    friendPostMoreOne: 'ועוד פוסט אחד מהמעגל שלך.', friendPostMore: 'ועוד {n} פוסטים מהמעגל שלך.',
    circlePostedOne: '{names} פרסם/ה היום', circlePosted: '{names} פרסמו היום', circlePostedBody: 'ומה איתך? פרסמו את האימון של היום.',
    circleCardTitleOne: '{names} פרסם/ה', circleCardTitle: '{names} פרסמו', circleCardSubtitle: 'ומה איתך? תורך לפרסם',
    circleAfterTitle: '{name} פרסם/ה עכשיו', circleAfterBody: 'ומה איתך?', rdvGymTitle: 'את/ה בחדר הכושר', rdvGymBody: 'התמונה של היום?',
    flameOutTitle: 'הלהבה שלך ({n}) נכבית הלילה', flameOutBody: 'אימון אחד והיא ממשיכה.',
    lastOneTitle: 'רק אתם חסרים', lastOneBodyOne: '{n} החברים שלכם עמדו בשבוע. אימון אחד והמעגל שלכם מלא.', lastOneBody: '{n} החברים שלכם עמדו בשבוע. עוד {left} אימונים והמעגל שלכם מלא.',
    duoTagTitle: '{name} תייג/ה אותך באימון 🤝', duoTagBodyObj: '{obj}. פרסמו את שלכם תוך שעה כדי לאשר את הזוג.', duoTagBody: 'פרסמו את שלכם תוך שעה כדי לאשר את הזוג.',
    duoDoneTitle: "🤝 הזוג עם {name} אושר", duoDoneBody: "שניכם פרסמתם. כל הכבוד.",
    atGymTitlePlace: '{name} נמצא/ת ב{place} 💪', atGymTitle: '{name} בחדר הכושר 💪', atGymBody: 'בואו להתאמן עם {first}.', defaultPlace: 'חדר הכושר',
    tagEndorseTitle: '{name} אישר/ה את התג שלך', tagEndorseBodyTag: '"{tag}" בפרופיל שלך', tagEndorseBody: 'לכו לראות את הפרופיל.',
    friendRequestTitle: '{name} רוצה להצטרף למעגל שלך', friendRequestBody: 'אשרו כדי לעקוב אחרי ההתקדמות אחד של השני.',
    inviteJoinedTitle: '{name} הצטרף/ה ל-Reiz עם הקישור שלך', inviteJoinedBody: 'אתם חברים. לכו לראות את היעד.',
    friendJoinedTitle: '{name} הצטרף/ה ל-Reiz', friendJoinedBody: 'יש לכם את {friend} במשותף. אתם מכירים?', friendJoinedBodyNoFriend: 'יש לכם חבר משותף. אתם מכירים?',
    friendAcceptTitle: '{name} אישר/ה את הבקשה שלך', friendAcceptBody: 'אתם באותו מעגל. לכו לראות את היעדים.',
    challengeInviteTitle: '{name} מאתגר/ת אותך 🔥', challengeInviteBody: 'דו־קרב של שבוע: מי יתאמן ביותר ימים? ענו באפליקציה.',
    challengeAcceptTitle: '{name} קיבל/ה את האתגר שלך 💪', challengeAcceptBody: 'יוצאים ל-7 ימים. כל יום שבו מפרסמים אימון נחשב.',
    challengeResultTitle: '{icon} האתגר מול {name} הסתיים', challengeResultBody: 'לכו לראות את התוצאה.',
    duelResult: { win: 'ניצחון {a} מול {b}', lose: 'הפסד {a} מול {b}', draw: 'תיקו {a} מול {b}' },
    cardTitle: '{first} מחכה לך 🤝', cardSubtitle: 'פרסמו את האימון כדי לאשר את הזוג',
    cardAlertBodyObj: '{obj}. יש לכם שעה לפרסם את שלכם ולאשר את הזוג.', cardAlertBody: 'יש לכם שעה לפרסם את שלכם ולאשר את הזוג.', cardRemaining: 'נותרו',
    cardOrangeTitle: '⏳ נותרו רק 20 דק׳ לזוג עם {who}', cardOrangeBody: 'פרסמו את האימון כדי לאשר את הזוג.',
    cardRedTitle: '⏳ דקות אחרונות לזוג עם {who}', cardRedBody: 'פרסמו את האימון עכשיו כדי לאשר את הזוג.',
    duoLeft30: 'כ-30 דקות', duoLeft10: 'כ-10 דקות',
    duoRemind1Title: '⏳ הזוג עם {who} עומד לפוג', duoRemind1Body: 'נותרו לכם {left} לפרסם את האימון.',
    duoRemind2Title: '⏳ ישורת אחרונה לזוג עם {who}', duoRemind2Body: 'נותרו {left}: פרסמו את האימון עכשיו כדי לאשר את הזוג.',
    dailyTitle: '⏰ עוד לא פרסמתם היום', dailyBodyPosted: '{names} כבר פרסמו היום. ואתם?', dailyBodyPostedOne: '{names} כבר פרסם/ה היום. ואתם?',
    dailyBodyNobody: 'אף אחד במעגל עוד לא פרסם. תנו דוגמה.',
    dailyStreakTitle: '🔥 רצף של {n} שבועות על הכף', dailyStreakBodyPosted: 'אימון אחד היום ואתם בקצב. {names} כבר פרסמו.',
    dailyStreakBodyPostedOne: 'אימון אחד היום ואתם בקצב. {names} כבר פרסם/ה.', dailyStreakBody: 'השבוע מוכרע עכשיו: אימון אחד היום ואתם בקצב.',
    dailyDuelTitle: '⚔️ הדו־קרב שלך מול {who}', dailyDuelBehind: '{theirs} מול {mine} לטובתם. פרסמו היום כדי לחזור.',
    dailyDuelAhead: 'אתם מובילים {mine} מול {theirs}. פרסמו היום כדי להגדיל את הפער.', dailyDuelTie: 'תיקו {mine} מול {theirs}. האימון של היום יכריע.',
    dailyFirstTitle: '📸 הפוסט הראשון שלכם', dailyFirstBodyPosted: '{names} פרסמו היום. המעגל מחכה לתמונה הראשונה שלכם.',
    dailyFirstBodyPostedOne: '{names} פרסם/ה היום. המעגל מחכה לתמונה הראשונה שלכם.', dailyFirstBody: 'המעגל מחכה לתמונה הראשונה שלכם. אחת מספיקה כדי להתחיל.',
    almostTitlePct: 'נותרו רק {left}% 🔥', almostTitle: 'נותרו רק {left} {unit} 🔥', almostBody: '"{obj}": {cur} / {target}{pct}. כמעט שם.',
    friendsPostedOne: '{a} פרסם/ה בימים האחרונים.', friendsPostedTwo: '{a} ו{b} פרסמו בימים האחרונים.',
    gap3Title: 'עברו 3 ימים 👀', gap3Body: 'אימון קצר מספיק כדי לחזור לעניינים.',
    gap7Title: 'שבוע בלי לפרסם', gap7Body: 'חזרו עם אימון, גם קצר.',
    gap14Title: 'המעגל חושב עליכם', gap14Body: 'הציבו לעצמכם יעד קטן וחזרו בהדרגה.',
    first1Title: 'הפוסט הראשון שלכם מחכה 📸', first1Body: '"{obj}" מתחיל בתמונה אחת. המעגל יראה אותה מיד.',
    first3Title: 'המעגל עוד לא ראה אתכם 👀', first3Body: 'תמונה אחת מהאימון ל"{obj}", והם יוכלו לעודד אתכם.',
    first7Title: 'שבוע ב-Reiz', first7Body: 'פרסמו את האימון הראשון ל"{obj}". אחד מספיק כדי להתחיל רצף.',
    friendWaitTitle: '{name} מחכה לתשובה שלכם 👋', friendWaitBody: 'אשרו את הבקשה כדי לעקוב אחד אחרי השני ב-Reiz.',
    friendWaitManyTitle: '{n} אנשים מחכים לתשובה שלכם 👋', friendWaitManyBody: '{names} רוצים להצטרף למעגל שלכם.',
    momentBack: "\"{obj}\" מחכה לכם. אימון קצר מספיק.", cheerTitle: "{name} לא פרסם/ה כבר {n} ימים 👀", cheerBody: "דחיפה קטנה מכם?",
    random: [
      'המעגל שלך מחכה להתקדמות שלך.',
      'הטובים ביותר לא עוצרים. ואתם?',
      'הראו למעגל ממה אתם עשויים.',
      'הרצף שלך מחכה. קדימה.',
      'עדכון קטן היום? החברים צופים.',
      'עבר זמן, איפה אתם עומדים?',
      'כל יום נחשב. פרסמו את ההתקדמות.',
      'המעגל שלך מתקדם. לא רוצים להישאר מאחור?',
    ],
    weekRiskTitle: "השבוע שלכם מוכרע היום", weekRiskBodyOne: "נשאר לכם אימון אחד לפרסם לפני חצות כדי לעמוד בשבוע.", weekRiskBody: "נשארו {n} אימונים לפרסם השבוע, ואין יום מרווח. פרסמו את של היום.", weekCardTitleOne: "נשאר אימון אחד השבוע", weekCardTitle: "נשארו {n} אימונים השבוע", weekCardSubtitle: "פרסמו לפני חצות כדי לעמוד בשבוע",
    dayCardTitle: "האימון של היום",
    momentSessionTitle: "⚡ האימון של היום", momentRecoveryTitle: "🛌 ההתאוששות של היום",
    momentSession: [
      "הגיע הזמן. האימון לא יפורסם לבד.",
      "יש לכם עד חצות להוכיח שאתם לא על הספה.",
      "היעד מחכה לכם. והוא לא סבלני במיוחד.",
      "חדר כושר או ספה? יש לכם עד חצות להראות לנו.",
      "המעגל צופה. הראו לו את האימון לפני חצות.",
      "בטח התאמנתם היום. אל תשכחו לפרסם את האימון.",
    ],
    momentRecovery: [
      "מתיחות, שנ\"צ או פיצה? הראו לנו, היום מותר.",
      "יום חופש. תמונה אחת מההתאוששות והרצף ממשיך.",
      "גם הספה נחשבת. יש לכם 10 דקות להוכיח את זה.",
      "התאוששות היא גם אימון. הראו את ההתאוששות של היום.",
    ],
    momentFriendsOne: "{names} כבר פרסם/ה.", momentFriends: "{names} כבר פרסמו.",
    weekBilanTitle: "סיכום המעגל", weekBilanCountOne: "{n} מתוך {total} עמד/ה בשבוע.", weekBilanCount: "{n} מתוך {total} עמדו בשבוע.",
    weekBilanNone: "אף אחד עוד לא עמד בשבוע.", weekBilanAll: "כל המעגל שלכם עמד בשבוע: {n} מתוך {n}.",
    weekBilanFirst: "{name} הגיע/ה ראשון/ה.", weekBilanFirstYou: "הגעתם ראשונים.", weekBilanYouDone: "השבוע שלכם הושלם.",
    weekBilanOneLeft: "חסר לכם אימון אחד, יש לכם עד חצות.", weekBilanReset: "ביום שני הכול מתחיל מחדש.",
    promoTitle: "אתגר {name}", promoWeekFirst: "המחזור שלכם במקום הראשון בשבוע {week}.", promoWeekTied: "המחזור שלכם בתיקו על המקום הראשון בשבוע {week}.",
    promoWeekRank: "המחזור שלכם במקום {rank} בשבוע {week}.", promoEndFirst: "ערב אחרון באתגר: המחזור שלכם במקום הראשון בדירוג הכללי.",
    promoEndTied: "ערב אחרון באתגר: המחזור שלכם בתיקו על המקום הראשון.", promoEndRank: "ערב אחרון באתגר: המחזור שלכם במקום {rank} בדירוג הכללי.",
    promoNobody: "לאף מחזור עוד אין אימון השבוע. אימון אחד הערב והמחזור שלכם עובר להוביל.",
    promoPassOne: "עוד אימון אחד לפני חצות כדי לעקוף את {ahead}.", promoPass: "עוד {n} אימונים לפני חצות כדי לעקוף את {ahead}.",
    promoYourTurn: "האימון שלכם הערב עדיין נחשב.", promoHold: "הכול נקבע עד חצות.", promoReset: "ביום שני הכול מתחיל מחדש.",
    promoFinal: "התוצאה תתפרסם בחצות.",
  },
};

// « Enzo », « Enzo et Axel », « Enzo, Axel et 2 autres ».
export function names(l: Lang, list: string[]) {
  const t = T[l];
  if (list.length === 1) return list[0];
  if (list.length === 2) return fill(t.andTwo, { a: list[0], b: list[1] });
  return fill(list.length === 3 ? t.andMoreOne : t.andMore, { a: list[0], b: list[1], n: list.length - 2 });
}
