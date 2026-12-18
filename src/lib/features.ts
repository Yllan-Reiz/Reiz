// Fonctions rangées le 05/11/2026 (1.3 « plus simple ») : le code reste en place, seuls les écrans et les boutons
// disparaissent. Pour en rallumer une, repasser sa ligne à `true` et publier une mise à jour à distance.
// Raison : sur 30 jours, presque personne d'autre que l'équipe ne s'en servait (voir le back-office).
import { Platform } from 'react-native';
import Constants from 'expo-constants';

/** Le build installé (pas la mise à jour à distance) est-il au moins major.minor ? Inconnu : non. */
function atLeastBuild(major: number, minor: number): boolean {
  const m = /^(\d+)\.(\d+)/.exec(String(Constants.nativeAppVersion ?? ''));
  if (!m) return false;
  const a = Number(m[1]), b = Number(m[2]);
  return a > major || (a === major && b >= minor);
}

export const FEATURES = {
  /** Badges de profil et leur validation par un ami (ProfileTags). */
  profileTags: false,
  /** Épingler un post sur son profil (menu « ... » d'un post). */
  pinPosts: false,
  /** Boutons « Relancer » : coup de coude à un ami à l'arrêt, relance d'une demande d'ami envoyée.
   *  Rangé le 05/11, rallumé le 17/11/2026 : le serveur prévient déjà deux amis quand quelqu'un décroche (« X n'a pas
   *  posté depuis 7 jours »), mais sans ce bouton ils ne pouvaient rien faire (1 relance en 12 jours, 13 avant). */
  manualNudges: true,
  /** Défis duo (duel de la semaine) : bandeau du fil, carte du profil d'un ami, invitations dans l'Activité. */
  duels: false,
  /** Cartes du duo sur l'écran verrouillé (Activité en direct iOS). */
  duoLockScreenCards: false,
  /** Détection automatique de l'arrivée à la salle (position en arrière-plan). « Je suis à la salle » manuel reste. */
  autoPresence: false,
  /** Parcours d'un objectif ouvert depuis le fil et les profils. Rangé le 05/11, rallumé le 15/11/2026 à la demande de
   *  Yllan (objectif fini visible dans le fil et sur le profil). */
  journeyEverywhere: true,
  /** Rythme fini affiché dans le fil du cercle (15/11/2026), avec le parcours en images. */
  circleWins: true,
  /** Feuille « Nouvel objectif » refaite (15/11/2026) : la phrase en grand, des exemples à toucher, un seul bouton en bas
   *  (TalkGoal). À `false`, l'ancienne feuille revient telle quelle (SentenceGoal et le bouton « Créer » en haut). */
  talkGoal: true,
  /** Onglet des objectifs en lignes compactes dès 3 objectifs (15/11/2026) : on touche une ligne pour l'ouvrir en
   *  grande carte. À `false`, toutes les grandes cartes reviennent, comme avant. */
  compactObjectives: true,
  /** Flou du fil tant qu'on n'a rien posté depuis 7 jours (15/11/2026). Les 3 premiers jours d'un compte ne sont pas
   *  floutés. À `false`, le fil est toujours net. */
  weeklyBlur: true,
  /** Fil de découverte (26/11/2026, idée de Yllan) : tant qu'on a peu d'amis (moins de DISCOVER_MAX_FRIENDS), le bas
   *  du fil montre la dernière séance de chaque membre, floutée (empreinte seulement, phase 39). « Ajoute X pour voir »
   *  envoie la demande d'ami. À `false`, plus de section ni de calcul d'empreinte à la publication. */
  discoverFeed: true,
  /** Astuces « Le savais-tu ? » un jour sur deux dans l'Activité, à la place de « Ton cercle cette semaine ». */
  activityTips: true,
  /** Jauge de fin de semaine sur l'écran verrouillé (15/11/2026) : l'iPhone redonne son jeton de carte au serveur
   *  (notify-moment lance la carte). À `false` avec duoLockScreenCards à `false`, le jeton est effacé à l'ouverture. */
  weekGauge: true,
  /** Moment Reiz, rangé le 15/11/2026 : bandeau « 10 minutes pour être à l'heure » à la publication et mention
   *  « À l'heure / En retard » dans le fil (3 posts à l'heure sur 27 en 30 jours). Le rappel du jour reste envoyé. */
  momentReiz: false,

  // ---- Essai « testeurs fictifs » (19/11/2026, branche essai-testeurs-fictifs, compte rendu dans
  // TEST-TESTEURS-FICTIFS-2026-11-19.md). Chaque ligne passée à `false` ramène l'écran d'avant, tel quel.
  // Lot 1
  /** « Mot de passe oublié ? » sur les deux écrans de connexion (lien par e-mail, puis nouveau mot de passe dans l'app).
   *  MASQUÉ le 20/11/2026 : l'envoi de l'e-mail est vérifié, mais le lien qui rouvre l'app et le nouveau mot de passe
   *  n'ont pas encore été testés de bout en bout. À repasser à `true` une fois ce test fait. */
  forgotPassword: false,
  /** « Plus tard » sur le premier objectif de l'accueil (avant : bouton gris sans sortie). */
  skipFirstGoal: true,
  /** Phrase pas comprise : « Garder ma phrase telle quelle » crée un objectif libre, 3 fois par semaine, corrigeable. */
  keepMySentence: true,
  /** Un mot sous chaque icône de la barre du bas (Accueil, Objectifs, Amis, Profil). */
  navLabels: true,
  /** Écran de publication sans objectif : un bouton « Créer un objectif » à la place de la phrase seule. */
  createGoalFromPost: true,
  /** Apple et Google sur l'écran « Déjà un compte ? » de l'inscription. */
  socialOnLogin: true,
  /** « Partager en story ? » seulement au premier post, aux duos et quand d'autres objectifs avancent (avant : à chaque post). */
  rareStoryPrompt: true,
  // Lot 3
  /** Quelqu'un sans aucun objectif (venu suivre un proche) garde le fil net et peut réagir. */
  supporters: true,
  /** Moins de 5 amis : le fil montre 7 jours au lieu de 24 heures. */
  weekFeedSmallCircle: true,
  /** Réglages : « Me proposer aux autres membres » toujours visible et nommé pour ce qu'il fait (il coupe aussi
   *  « Nouveaux sur Reiz », les recommandations et la recherche, pas seulement les contacts). */
  discoverableForAll: true,
  /** Vidéo préparée en avance (20/11/2026) : dès qu'elle est choisie, elle est allégée et envoyée pendant qu'on écrit
   *  la légende. À « Publier », il ne reste presque rien à attendre. À `false` : tout repart à l'appui sur Publier. */
  videoPrepare: true,
  /** Import rapide d'une vidéo de la galerie, sur iPhone (30/11/2026, signalé par Yllan : « ça charge 3, 4 min »).
   *  Avant, l'iPhone recopiait puis réencodait la vidéo ENTIÈRE avant de la rendre à Reiz, qui n'en gardait ensuite que
   *  25 secondes : l'attente dépendait de la durée de la vidéo d'origine, sans aucun signe de chargement à l'écran.
   *  Maintenant l'iPhone fait choisir d'abord le passage à garder (son propre écran de coupe), et ne prépare que ce
   *  passage. L'éditeur de Reiz (recadrer, pivoter, couper le son) ne s'ouvre plus tout seul après l'import : il reste
   *  sur le bouton « Modifier » de l'aperçu.
   *  Mesuré au simulateur, vidéo de 4 minutes en 4K : 3 min 06 avant, une vingtaine de secondes maintenant.
   *  PAS ENCORE ESSAYÉ SUR UN VRAI IPHONE. À `false` : comme avant. Code : PostScreen.tsx. */
  fastVideoImport: true,
  // Lot 4
  /** Un écran d'une phrase avant la demande de notifications du téléphone, à la fin de l'accueil. */
  notifsExplainer: true,

  // ---- 1.6 (29/11/2026). Chaque ligne passée à `false` ramène l'app d'avant, telle quelle.
  /** Demande de notifications au bon moment : en fermant l'Activité après une réaction, juste après un post, et à
   *  l'ouverture (rythme appris, sinon demande régulière tous les 7 jours). Ceux qui les ont refusées sont envoyés vers
   *  les réglages du téléphone (NotifNudge, src/lib/notifAsk.ts). */
  notifAskInContext: true,
  /** Étape « Ta photo » dans l'accueil express, entre l'objectif et le lien d'invitation (la 1.4 l'avait retirée :
   *  30 membres sur 69 avaient une photo au 29/11). */
  quickPhotoStep: true,
  /** Féliciter un ami sous la carte « Objectif terminé » du fil (4 réactions, une notification « X te félicite »), et
   *  voir qui t'a félicité sur ta propre carte. Demande la phase 41 (congratulate_win, my_congrats). */
  congratsWins: true,

  // ---- 1.7 (30/11/2026)
  /** Écran des notifications de l'inscription refait : juste après l'objectif (plus en dernier, après le lien), il
   *  montre le rappel de séance tiré de l'objectif écrit, et la demande du téléphone part au toucher. Mesure du
   *  30/11 : 5 inscrits sur 6 passaient l'ancien écran. À `false`, l'ancien écran revient, en fin d'inscription.
   *  REMIS À `false` le 30/11 à la demande de Yllan : l'écran « Activer les notifications » de base reste, et la 1.6
   *  redemande ensuite au bon moment (les deux mondes). */
  notifsAfterGoal: false,

  // ---- 08/12/2026 (les 30 membres sans notifications). Chaque ligne à `false` ramène l'app d'avant, telle quelle.
  /** Mesure du 08/12 : sur les 10 derniers inscrits qui ont vu l'écran des notifications de l'accueil, 8 ont touché
   *  « Plus tard » (en 3 à 5 secondes) et aucun ne les a activées ensuite. Le bouton « Plus tard » disparaît : un seul
   *  bouton, « Continuer », qui ouvre la question de l'iPhone (on peut toujours y répondre non, c'est elle qui décide).
   *  Touche l'accueil : n'atteint les nouveaux qu'avec un build App Store (une mise à jour à distance arrive trop tard). */
  notifsNoLater: true,
  /** La demande à l'ouverture de l'app (NotifNudge, « launch ») dès le 2e jour au lieu d'attendre une semaine : ceux qui
   *  ont touché « Plus tard » à l'accueil partaient avant qu'on la leur repose. Toujours 7 jours entre deux demandes. */
  notifAskFromDay2: true,

  // ---- Enquête du 02/12/2026 (« pourquoi personne ne s'ajoute »)
  /** Étape « Qui tu connais ici ? » dans l'accueil express, juste avant le lien d'invitation : les ambassadeurs, les
   *  amis de celui qui t'a invité, les membres qui postent en ce moment. Mesure du 02/12 : 25 membres sans ami le soir
   *  de leur inscription, 20 n'en ont toujours aucun, et l'accueil ne proposait personne (seulement un lien à
   *  envoyer). L'étape est sautée d'elle-même s'il n'y a personne à proposer. À `false` : l'accueil d'avant, tel quel.
   *  Comme tout l'accueil, n'atteint les nouveaux inscrits qu'avec un nouveau build. Code : QuickStart.tsx,
   *  WelcomeSuggestions.tsx. */
  quickPeopleStep: true,
  /** Rangée « Tu connais peut-être » dans le fil, sous le cercle du jour : les amis de tes amis, ceux qui ont le plus
   *  d'amis en commun d'abord (fonction suggest_friends, déjà en place). Mesure du 02/12 : 211 paires de membres avec
   *  au moins deux amis en commun n'étaient pas reliées, et ces suggestions n'existaient que dans l'onglet Amis.
   *  Rien ne s'affiche à moins de deux personnes ; la croix du titre la retire pour 14 jours. À `false` : le fil
   *  d'avant, tel quel. Code : KnowThemCarousel.tsx, Main.tsx. */
  feedSuggestions: true,
  /** Carte « Cercle du jour » en haut du fil (qui de ton cercle a posté aujourd'hui). RETIRÉE le 02/12/2026 à la
   *  demande de Yllan : avec la rangée « Tu connais peut-être », le haut du fil devenait trop chargé. La carte n'est
   *  affichée nulle part ailleurs. À `true` : elle revient à sa place, telle quelle (code intact : CircleTodayCard.tsx). */
  feedCircleToday: false,

  // ---- Audit du 30/11/2026 (AUDIT-2026-11-30.md). Chaque ligne passée à `false` ramène l'app d'avant, telle quelle.
  /** Photos et vidéos plus nettes à l'envoi. Photo : 2048 px au lieu de 1440 (elle était agrandie de 20 à 60 % dans le
   *  cadre du fil d'un iPhone récent). Photo de profil : 1080 px au lieu de 720, et plus de double compression. Vidéo :
   *  1080p à 3,5 Mb/s au lieu de 720p à 1,5 Mb/s, et la caméra de Reiz filme en haute qualité (sur iPhone, le réglage
   *  « Medium » d'avant filmait en 480 x 360). Poids : environ x2 par photo et x2,3 par vidéo (réglages : MEDIA dans
   *  src/lib/storage.ts). À `false` : les réglages d'avant. Ne touche pas aux médias déjà publiés. */
  hdMedia: true,
  /** Fil : l'empreinte floue de la séance (déjà calculée pour le fil de découverte) s'affiche à la place du cadre gris
   *  pendant que la photo ou la vidéo arrive. À `false` : le cadre gris et l'icône de lecture d'avant. */
  feedPlaceholders: true,

  // ---- Navigation fluide (30/11/2026, suite de l'audit). À `false` : l'ancienne navigation, telle quelle.
  /** Les écrans qui sont derrière restent montés au lieu d'être démontés puis reconstruits.
   *  1. Le profil d'un ami (et la pile de profils) s'ouvre en calque par-dessus la page : au retour, la recherche de
   *     l'onglet Amis, le défilement et le fil sont intacts (avant : recherche vidée, onglet rechargé, fil en haut).
   *  2. Le post ouvert depuis l'Activité s'ouvre en calque par-dessus la liste, qui ne repart plus du haut.
   *  3. Les onglets déjà visités restent en mémoire : cachés, animations et vidéos à l'arrêt, mise à jour discrète
   *     au retour (avant : chaque changement d'onglet reconstruisait l'écran).
   *  4. Les cartes du haut du fil (cercle du jour, mise en route) reviennent de la mémoire du téléphone dès
   *     l'ouverture : elles ne poussent plus les posts vers le bas en arrivant.
   *  Vérifié au simulateur iPhone. Le code : src/components/Layers.tsx et Main.tsx.
   *  ANDROID : coupée pour l'instant (01/12/2026). Elle n'a jamais pu y être essayée (l'émulateur du projet n'a pas
   *  de compte connecté), et le dernier changement d'écran publié sans essai Android avait donné des cartes noires.
   *  Android garde donc l'ancienne navigation. Pour l'y allumer une fois essayée : remplacer la ligne par
   *  `smoothNav: true,`. */
  smoothNav: Platform.OS !== 'android',

  // ---- Publier par-dessus le fil (17/12/2026, audit du 16/12 point 3). Le « + » ouvrait l'écran Publier À LA PLACE du
  //  fil : en revenant sans publier, tout se rechargeait (une vingtaine de requêtes), on repartait en haut du fil et on
  //  perdait l'onglet ou le profil d'où on venait. Allumée : le fil reste monté dessous, figé (vidéos arrêtées, aucune
  //  fenêtre ne s'ouvre seule), et « Retour » le retrouve tel quel. Après une publication, le fil repart à neuf comme
  //  avant, pour afficher la séance en haut. À `false` : l'ancien échange d'écrans, code intact.
  //  ANDROID : coupée tant qu'elle n'y a pas été essayée (même règle que smoothNav).
  postLayer: Platform.OS !== 'android',
  /** L'onglet Cercle (17/12/2026, demande de Yllan) à la place de l'onglet Objectifs, que presque personne n'ouvrait :
   *  le défi en cours et la semaine du cercle (ouverte à tous avec lui). Les objectifs passent sur le profil
   *  (bouton « Nouvel objectif »). À `false` : l'onglet Objectifs revient, code intact (components/ObjectivesTab.tsx).
   *  ANDROID : coupé tant qu'il n'y a pas été essayé (même règle que smoothNav).
   *  17/12/2026 : d'abord pour Yllan seul (CIRCLE_TAB_TESTERS), à sa demande, puis ouvert à tous sur iPhone dans la 1.9
   *  (décision de Yllan le 17/12 au soir). Toujours passer par `circleTabOn(pseudo)`. */
  circleTab: true,

  /** Fenêtre « Ton cercle, partout » (18/12/2026, components/CircleWidgetsNews.tsx) : feuille en verre animée qui
   *  présente le Cercle et les widgets, une fois, sur iPhone, à partir de la version installée 1.9.1. */
  newsCircleWidgets: true,

  // ---- Stickers de story (01/12/2026, idée de Yllan d'après Hevy et Strava). À `false` : l'écran « Partager en
  // story » d'avant, tel quel.
  /** Dans « Partager en story », on glisse à droite de la story photo pour trouver des stickers à fond transparent
   *  (résumé de séance, calendrier du mois, semaine validée, série, séance), à copier puis coller sur sa propre story.
   *  Un sticker n'apparaît que s'il a quelque chose à montrer (lib/stickers.ts). Le partage en story est aussi mesuré
   *  pour la première fois (événements story_open, story_share, sticker_copy, sticker_save).
   *  Dessin : components/StorySticker.tsx ; écran : components/StoryStickers.tsx ; maquette dans
   *  ~/Desktop/Projet-Reiz/Reiz/design/stickers-story.
   *  ANDROID : coupé tant que l'écran n'y a pas été essayé (même règle que la navigation fluide). */
  storyStickers: Platform.OS !== 'android',
  /** Écran de fin de séance (01/12/2026, d'après Hevy, dont l'écran de fin de séance EST le visuel à partager).
   *  Après « Publier », au lieu du retour direct au fil : « Séance postée », le sticker en grand sur sa photo, un bouton
   *  « Story Instagram » (copie le sticker puis ouvre Instagram, il reste à coller) et « Terminé ». Aucune question
   *  posée. Ne remplace que le retour silencieux : premier post, duo et défi gardent leur fenêtre.
   *  OUVERT À TOUS SUR IPHONE le 01/12/2026 à midi, à la demande de Yllan (« Oui, à tous »), après un essai sur son
   *  seul compte le matin. Au moment de l'ouverture, ni le parcours après une vraie publication ni l'ouverture
   *  d'Instagram n'avaient été vus sur un vrai iPhone : à surveiller dans `events` (story_open avec celebrate,
   *  celebrate_close, sticker_instagram). Trop de fermetures immédiates = l'écran lasse, comme la question du 19/11.
   *  Pour le recouper à quelques comptes : remettre `__DEV__ && Platform.OS !== 'android'` (CELEBRATION_TESTERS reste).
   *  Dans le code, toujours passer par `celebrationOn(pseudo)`, jamais par cette ligne. */
  postCelebration: Platform.OS !== 'android',

  // ---- Ambassadeurs (01/12/2026, demande de Yllan). À `false` : plus aucun sceau ni section, l'app d'avant.
  /** Les membres de la table `ambassadors` (phase 45) :
   *  1. portent le sceau bleu des comptes certifiés à côté de leur nom (fil, profils, listes d'amis, commentaires),
   *     et une pastille « Ambassadeur Reiz » sous le nom de leur profil ;
   *  2. sont publics : les posts de leurs objectifs réglés sur « Public » entrent dans le fil de tous les membres,
   *     amis ou non, et ne sont jamais floutés. Leurs nouveaux objectifs sont Publics d'office ;
   *  3. ont leur grande carte en tête de l'onglet Amis (« Ambassadeurs Reiz » : dernière séance, jauge, série),
   *     et passent en premier dans les suggestions de l'inscription.
   *  La liste se règle dans la base, pas ici. Tant que la table est vide (ou absente), rien ne change à l'écran.
   *  Code : lib/ambassadors.ts (les règles y sont détaillées), components/Ambassador.tsx, Main.tsx (le fil).
   *  ANDROID : allumé aussi (une image et des lignes de liste déjà utilisées ailleurs, pas de nouvel écran), mais
   *  jamais vu sur un vrai Android au 01/12/2026. Pour le couper là-bas : `Platform.OS !== 'android'`. */
  ambassadors: true,

  // ---- La semaine du cercle (03/12/2026, enquête « pourquoi peu de monde revient »). À `false` : rien à l'écran.
  /** Du lundi au dimanche, chacun joue son propre objectif (son nombre de séances par semaine) :
   *  1. une pastille dans l'en-tête du fil, à côté de la cloche : « 2 / 5 », combien ont validé leur semaine ;
   *  2. en la touchant, le tableau de la semaine par-dessus le fil : ceux qui ont validé, par ordre d'arrivée
   *     (le premier qui valide est premier), puis ceux qui sont encore en course, sans rang ; ta ligne y est aussi.
   *  Comptent dans la semaine : toi, et tes amis qui ont posté au moins une fois sur les 30 derniers jours.
   *  Tout est calculé sur le téléphone avec ce que l'app lit déjà (lib/rhythm.ts), rien n'est ajouté au serveur.
   *  Pas encore fait : le bilan du dimanche à 18 h (notification à tout le cercle) et la carte d'arrivée d'un nouveau.
   *  Maquette : design/semaine-du-cercle. Code : lib/circleWeek.ts, components/CircleWeek.tsx, Main.tsx (l'en-tête).
   *  Dans le code, toujours passer par `circleWeekOn(pseudo)`, jamais par cette ligne. */
  circleWeek: false,

  // ---- Lien de groupe (11/12/2026, enquête « pourquoi personne ne s'ajoute »). À `false` : l'app d'avant, telle quelle.
  /** Un groupe qui se connaît déjà (BDS, promo, club) entre d'un coup : qui touche le lien du groupe devient ami avec
   *  tous ses membres (phase 52, côté serveur : marche même avec l'app d'avant, sans message). Ici, seulement ce qu'on
   *  voit : une fenêtre « Tu as rejoint BDS ENSEA » pour qui a déjà l'app (ou « complet », « fermé »), et dans
   *  l'accueil d'un nouvel inscrit « Tu as rejoint BDS ENSEA. Tu es ami avec ses 23 autres membres. » au lieu de
   *  « Tu es déjà ami avec BDS ENSEA, qui t'a invité. ». L'accueil, comme toujours, n'atteint les nouveaux inscrits
   *  qu'avec un nouveau build. Code : lib/invites.ts (groupNotice, recentInvite), App.tsx, QuickStart.tsx. */
  groupLinks: true,
  // ---- Défi des promos (11/12/2026, demande de Yllan : « il faut le rendez-vous »). À `false` : rien ne s'affiche.
  /** Pour les seuls membres d'un groupe inscrit à un défi (phase 53) : une carte en haut du fil (« Ta promo est 2e.
   *  Encore 3 séances pour passer devant ENSEA 2A. ») et le classement des promos, semaine par semaine et au général.
   *  Pour tous les autres, dont Yllan et ses amis, rien ne change. Code : lib/challenge.ts, components/PromoChallenge.tsx. */
  promoChallenge: true,

  // ---- Le rendez-vous (11/12/2026, demande de Yllan : « il faut donner un point de rendez-vous à chacun »). Le gros du
  // travail est sur le serveur (phase 55 : notify-moment apprend l'heure et les jours, send-push garde les posts d'amis
  // jusqu'au rendez-vous). Ici, seulement ce qu'on voit. Tant que la phase 55 n'est pas appliquée, rien ne s'affiche.
  /** 1. la petite carte du fil « Tu t'entraînes plutôt… » (le matin, le midi, le soir), pour ceux dont les heures
   *     bougent trop, une fois ; 2. la ligne « Ton rendez-vous » dans Réglages, partie Entraînement.
   *  Code : lib/rendezVous.ts, components/RendezVous.tsx. À `false` : ni carte ni ligne. */
  rendezVous: true,
  /** La salle retenue (iPhone) : après un post, « Tu es à ta salle là ? » ; à l'arrivée, le téléphone prévient le
   *  serveur (sans la position) et le rendez-vous part 15 minutes après. Le code natif est déjà dans le build (la même
   *  détection que « Je suis à la salle », rangée le 05/11). ANDROID : rien, le rendez-vous appris seulement. */
  // Seulement à partir du build 1.8 (17/12/2026) : avant, la demande de position « Toujours » montrait l'ancien texte
  // d'iOS, qui ne parle pas de la salle (règle 5.1.1 d'Apple).
  rendezVousGym: Platform.OS === 'ios' && atLeastBuild(1, 8),
  /** « Tu es à ta salle là ? » en fenêtre au milieu de l'écran (15/12/2026, demande de Yllan : « en haut du fil, ça se
   *  voit pas trop »). false = l'ancienne carte en haut du fil (GymAskCard), restée telle quelle. */
  gymAskPopup: true,
  /** La flamme qui compte (12/12/2026, demande de Yllan : « un chiffre qui augmente quand on continue de poster,
   *  comme sur Snapchat », et six flammes qui changent aux paliers 5, 15, 25, 50, 75, 100). Séances d'affilée, 3 jours
   *  sans poster permis (src/lib/flameCount.ts, base : phase56-flamme.sql). false = l'ancienne flamme rouge. */
  flameCount: true,
  /** L'objectif course (12/12/2026, remarque de Soinic : « pour faire 10 km, il fait du 13 km ») : « courir 10 km en
   *  moins de 50 min » devient 3 sorties par semaine + l'épreuve visée ; chaque post note sa sortie (km, temps) ; la
   *  carte montre le meilleur temps et la plus longue sortie (src/lib/race.ts, base : phase57-course.sql).
   *  En ligne le 12/12/2026 (phase 57 appliquée). false = comme avant. */
  raceGoal: true,
  /** La page « objectif course » (12/12/2026) : une seule fois, à l'ouverture, pour les membres qui courent déjà
   *  (components/RaceIntroModal.tsx). false = personne ne la voit. */
  raceIntro: true,
} as const;

/** Les comptes qui essaient la semaine du cercle tant que l'interrupteur est éteint (03/12/2026 : Yllan seul). */
export const CIRCLE_WEEK_TESTERS = ['yllan'];

/** Vrai si ce compte voit la pastille et le tableau de la semaine du cercle. */
/** Les comptes qui essaient l'onglet Cercle dans l'app publiée (17/12/2026 : Yllan seul, à sa demande). */
export const CIRCLE_TAB_TESTERS = ['yllan'];

/** Vrai si ce compte a l'onglet Cercle à la place de l'onglet Objectifs. Jamais sur Android pour l'instant. */
export function circleTabOn(username?: string | null): boolean {
  if (Platform.OS === 'android') return false;
  return FEATURES.circleTab || (!!username && CIRCLE_TAB_TESTERS.includes(username.toLowerCase()));
}

export function circleWeekOn(username?: string | null): boolean {
  return FEATURES.circleWeek || (!!username && CIRCLE_WEEK_TESTERS.includes(username.toLowerCase()));
}

/** Les comptes qui essaient l'écran de fin de séance dans l'app publiée (01/12/2026 : Yllan seul, à sa demande). */
export const CELEBRATION_TESTERS = ['yllan'];

/** Vrai si ce compte a l'écran de fin de séance et le bouton « Story Instagram ». Jamais sur Android pour l'instant. */
export function celebrationOn(username?: string | null): boolean {
  if (Platform.OS === 'android') return false;
  return FEATURES.postCelebration || (!!username && CELEBRATION_TESTERS.includes(username.toLowerCase()));
}

/** Fil de découverte : en dessous de ce nombre d'amis acceptés, tout le monde ; au-dessus, seulement des amis d'amis. */
export const DISCOVER_MAX_FRIENDS = 5;
