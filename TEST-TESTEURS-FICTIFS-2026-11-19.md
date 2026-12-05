# Reiz testé par 7 personnes fictives (19/11/2026)

Branche lue : `v1.4-onboarding-express` (dernier commit 14504fd), version 1.5.0 du code.

## Comment ce test a été fait

Les sept testeurs n'existent pas. Je leur ai fait suivre le parcours réel de l'app en lisant le code écran par écran
(accueil, inscription, premier objectif, invitation, fil, publication, amis, profil, réglages), avec tous les textes
français tels qu'ils s'affichent. Trois choses ont été vérifiées pour de vrai, pas seulement lues :

- le moteur « ton objectif en une phrase » a tourné sur 69 phrases que ces personnes auraient tapées ;
- la page d'invitation en ligne (reiz-landing.netlify.app/invite.html) a été relue telle qu'elle est publiée ;
- la fiche App Store publique a été relue (version, âge, description).

Rien n'a été lancé sur un téléphone, aucun compte n'a été créé, rien n'a été modifié dans le code. Les points qui
demandent un vrai téléphone pour être sûrs sont listés à la fin.

## En bref

Le cœur de cible (18 à 25 ans, salle, iPhone) passe bien : inscription en un écran, objectif compris, première séance
en trois gestes. Dès qu'on sort de ce profil, ça coince, et presque toujours aux mêmes endroits :

1. Un mot de passe oublié, et le compte est perdu : il n'existe aucun « mot de passe oublié ».
2. Sur Android, on ne peut pas entrer : la page d'invitation dit « Bientôt sur Android » et ne garde rien de la personne.
3. Le premier objectif est obligatoire, sans « Plus tard », et le moteur ne comprend pas 4 phrases sur 10.
4. Le message d'invitation dit « Suis-moi », mais celui qui vient juste pour suivre doit inventer un objectif, puis
   voit tout flouté au bout de 3 jours et ne peut plus réagir.
5. La barre du bas n'a que des icônes, sans un mot : les plus de 40 ans cherchent où sont leurs objectifs et leurs amis.

## Le groupe

| Testeur | Âge | Vie | Sport | Téléphone | Arrive par |
|---|---|---|---|---|---|
| Inès | 16 | lycéenne, vit sur TikTok et Snapchat | danse, gainage | iPhone SE | une story Instagram |
| Karim | 22 | étudiant en STAPS, salle 5 fois par semaine | musculation, Hyrox | iPhone 15 | la pub Reiz (cœur de cible) |
| Mehdi | 29 | livreur, horaires variables, peu de réseau | foot à 5 le dimanche | Android (Xiaomi) | le lien de Karim sur WhatsApp |
| Sophie | 34 | infirmière de nuit, deux enfants | yoga, pilates, reprise | iPhone 12 | une recherche App Store |
| Thomas | 41 | cadre commercial, déjà sur Strava, pressé | course, semi-marathon | iPhone 16 | un collègue lui en parle |
| Nadia | 52 | assistante maternelle, pas d'Instagram, méfiante | marche, aquagym | Android (Samsung A15) | le lien de sa fille Inès |
| Gérard | 68 | retraité, texte du téléphone agrandi | vélo, gym douce | iPhone 11 | son petit-fils Karim : « suis-moi papy » |

## Le passage de chaque testeur

### Karim, 22 ans : tout passe
- Accueil sobre, « Commencer », prénom, « Continuer avec Apple » : compte créé en deux gestes.
- « muscu 4x/sem » : compris (Séance musculation, 4 fois par semaine). « 100 kg au bench » : compris (record, 100 kg).
- « Hyrox en mars » : compris à moitié. Reiz répond « Entraînement Hyrox, 3 fois par semaine » pour 4 semaines. La date
  « en mars » est ignorée et son titre est remplacé par un nom générique.
- « push pull legs » et « sèche pour l'été » : pas compris.
- Invitation par WhatsApp en un geste, première séance avec photo : rien à signaler.
- Agacement : après chaque publication, la fenêtre « Publié. Tu veux la partager en story ? » revient, à chaque fois.

Verdict : reste. C'est pour lui que l'app est faite.

### Inès, 16 ans : passe, mais deux surprises
- Inscription avec Google : l'app la sort vers Safari, puis demande « Ouvrir dans Reiz ? ». Elle s'en sort.
- « danse 3x par semaine » : compris. « gainage tous les jours » : Reiz répond **Natation**, tous les jours, avec le
  nageur. Elle rit, fait une capture, puis corrige. « faire le grand écart » : pas compris.
- Onglet Amis : une rangée « Nouveaux sur Reiz » lui montre des inconnus à ajouter, et elle y figure elle aussi dès son
  inscription, avec prénom et photo. Elle reçoit des demandes d'adultes qu'elle ne connaît pas.
- Elle cherche sa liste d'amis dans l'onglet Amis : elle n'y est pas (elle est dans le profil).

Verdict : reste si ses copines viennent. Le sujet des inconnus proposés à une mineure est à traiter (voir G5).

### Mehdi, 29 ans, Android : bloqué à la porte
- Il touche le lien de Karim sur WhatsApp. La page affiche un gros bouton blanc « Ouvrir dans Reiz » : rien ne se passe
  (l'app n'est pas installée). Dessous, en gris : « Bientôt sur Android », non cliquable. Aucun moyen de laisser son
  adresse pour être prévenu. Il ferme.
- S'il obtient la version de test : inscription Google ou e-mail seulement, pas de souci majeur.
- « foot à 5 le dimanche » : Reiz comprend Football, mais **3 fois par semaine**. Il joue une fois. « five le jeudi
  soir » : pas compris.
- Il veut importer une vidéo du match : dans la fenêtre « Photo ou vidéo », Android n'affiche que 3 des 5 choix.
  « Importer une vidéo » et « Annuler » n'apparaissent pas.
- Il ouvre « Signaler le post » par curiosité : la fenêtre propose Spam, Contenu inapproprié, Autre, **sans
  « Annuler »**, et elle ne se ferme pas autrement. Il est obligé d'envoyer un signalement pour sortir.

Verdict : perdu avant même le téléchargement. C'est le plus gros trou de l'entonnoir.

### Sophie, 34 ans : passe avec frottements
- Elle choisit « Continuer avec un e-mail ». Un seul champ mot de passe, sans œil pour le relire.
- « yoga 2 fois par semaine » : compris. « pilates le mardi et le jeudi » : Reiz répond **3 fois par semaine** (les
  jours nommés ne sont pas lus). « me remettre en forme » et « perdre du poids » : pas compris, et Reiz propose trois
  objectifs tout prêts, dont « Préparer un Hyrox ». Le bouton « Continuer » reste gris, il n'y a pas de « Plus tard ».
- Trois semaines plus tard, nouveau téléphone, mot de passe oublié : « Email ou mot de passe incorrect. » Aucun lien
  pour le retrouver. **Son compte est perdu.**
- Sans photo, la fenêtre « Pas de photo, pas de preuve. Ton cercle va croire que tu étais sur le canapé » : elle
  sourit la première fois, moins la troisième (elle ne veut pas se photographier en sortant de garde).

Verdict : repart au premier mot de passe oublié.

### Thomas, 41 ans : passe, mais ne retrouve pas ses objectifs
- Inscription Apple : parfaite.
- « courir un semi-marathon » : Reiz répond « Course à pied, 3 fois par semaine ». Le mot « semi » disparaît.
- « courir 10 km en moins de 50 min » : record de 10 km, le temps visé est perdu.
- « 40 km par semaine » : record de **40 km au total**, alors qu'il parlait d'un volume chaque semaine.
- Dans l'app : cinq boutons en bas, aucun mot. La grille (objectifs) ne lui dit rien, il la prend pour un menu. Le
  bonhomme avec un plus (Amis) et le bonhomme seul (Profil) se ressemblent.
- Les mots changent d'un écran à l'autre : « Valider une séance », « Publie ton premier post », « Poste ta
  progression », « + Mise à jour », « Ta mise à jour est en ligne ». Il se demande si ce sont cinq choses différentes.

Verdict : reste une semaine, compare à Strava, lâche si son cercle est vide (le fil ne montre que les dernières 24 h).

### Nadia, 52 ans, Android : bloquée à la porte, puis perdue
- Lien de sa fille : adresse en « netlify.app » qu'elle ne connaît pas, page qui ne dit pas qui l'invite (« Tu es
  invité dans un cercle Reiz »), bouton principal qui ne fait rien, « Bientôt sur Android ». Elle pense à une arnaque.
- Avec la version de test : « marcher 30 minutes par jour » devient un record de **30 minutes au total**. « 10 000 pas
  par jour » devient « Marche, 3 fois par semaine ». « aquagym le mardi » : pas compris, on lui propose un Hyrox.
- Juste après, le téléphone demande d'autoriser les notifications, sans un mot d'explication avant. Elle refuse.
- Dans les réglages : « Gérer les notifications : Réglages iPhone ». Elle a un Samsung.
- Des inconnus lui sont proposés en amis. Elle cherche comment ne plus apparaître : le seul réglage s'appelle « Me
  proposer à mes contacts », elle ne fait pas le lien.

Verdict : ne serait pas entrée seule.

### Gérard, 68 ans : venu pour suivre, repart
- Il vient pour une seule chose : voir les séances de son petit-fils. Le message disait « Suis-moi ».
- Apple, prénom : passe. Puis « Ton premier objectif ». Il n'en a pas. Il écrit « suivre mon petit-fils » : pas
  compris. Pas de « Plus tard », bouton gris, pas de croix. Il finit par toucher « Séance de sport, 3 fois par
  semaine » pour sortir de l'écran.
- « gym douce 2 fois par semaine » (essai suivant) : Reiz répond « Séance **musculation** ».
- Les petits textes gris (aides, dates, « Tu as tout vu pour aujourd'hui ») sont peu lisibles pour lui, et son réglage
  « texte agrandi » est plafonné sur la plupart des titres et boutons.
- Trois jours plus tard il n'a rien posté (ce n'était pas le but) : toutes les photos de Karim sont floutées, « Poste ta
  séance pour voir ». Les boutons de réaction ont disparu avec. Il ne peut plus ni voir ni encourager.
- En touchant son nom sur le profil, il passe en modification sans l'avoir voulu.

Verdict : désinstalle. Or c'est exactement la personne que l'invitation va chercher.

## Les blocages, du plus grave au moins grave

### Bloquants (la personne abandonne ou ne peut plus avancer)

| N° | Problème | Qui tombe dessus | Où dans le code |
|---|---|---|---|
| B1 | Aucun « mot de passe oublié ». Un compte créé par e-mail est perdu au premier oubli. | Sophie, toute inscription par e-mail | `src/screens/Splash.tsx:36`, `src/screens/Onboarding.tsx:98` (aucun appel de réinitialisation dans tout le code) |
| B2 | Android : la page d'invitation est une impasse (« Bientôt sur Android », rien à remplir). | Mehdi, Nadia | page en ligne `invite.html` |
| B3 | Page d'invitation : le bouton principal « Ouvrir dans Reiz » ne fait rien pour quelqu'un qui n'a pas l'app, c'est-à-dire presque tous les invités. « Télécharger l'app » est le bouton secondaire. | Mehdi, Nadia, tout nouvel invité | page en ligne `invite.html` |
| B4 | Premier objectif obligatoire à l'accueil : pas de « Plus tard », pas de croix, bouton gris tant que rien n'est compris. Seule sortie : un des trois objectifs tout prêts (dont un Hyrox). | Gérard, Nadia, Sophie | `src/components/QuickStart.tsx:230` |
| B5 | Qui ne poste pas ne voit rien : au bout de 3 jours de compte, sans séance depuis 7 jours, les photos du cercle sont floutées et les réactions retirées. Contredit le « Suis-moi » de l'invitation. | Gérard, tout proche venu encourager, un blessé, quelqu'un en vacances | `src/screens/Main.tsx:187`, `src/components/FeedCard.tsx:557` |
| B6 | Android : toute fenêtre de plus de 3 choix est coupée à 3, et ne se ferme pas hors des boutons. « Signaler » n'a plus d'« Annuler » (signalement forcé), « Photo ou vidéo » perd « Importer une vidéo », « Retirer » et « Annuler ». | Mehdi, Nadia, les testeurs Play | `src/components/FeedCard.tsx:269` et `:359`, `src/screens/PostScreen.tsx:321`, `src/screens/FriendProfileScreen.tsx:160`, `src/components/PresenceCard.tsx:110`, `src/components/PresencePanel.tsx:40` |

### Gênants (la personne avance, mais se trompe ou s'agace)

| N° | Problème | Où dans le code |
|---|---|---|
| G1 | Le moteur d'objectif comprend de travers les phrases hors salle (détail plus bas). | `src/lib/sentence.ts` |
| G2 | Barre du bas : cinq icônes sans mot, et sans libellé pour la lecture d'écran (VoiceOver dit « bouton »). | `src/components/NavTab.tsx:7`, `src/screens/Main.tsx:899` |
| G3 | Cinq mots pour le même geste (séance, post, progression, mise à jour, publication) et quatre pour les gens (amis, cercle, cercle proche, proches), plus « Qui te suit ? ». | `src/i18n/fr.ts` (soloCard.post, setup.post, post.title, main.addUpdate, post.publishedText) |
| G4 | La liste de ses amis n'est pas dans l'onglet Amis, mais dans le profil. | `src/components/FriendsGlassView.tsx:14` |
| G5 | Tout nouvel inscrit est montré à tous dans « Nouveaux sur Reiz », mineurs compris. Le réglage qui le coupe s'appelle « Me proposer à mes contacts » et n'apparaît que sur certaines versions. La fiche App Store est classée 4+ alors que les CGU disent 15 ans. | `src/components/FriendsGlassView.tsx:295`, `src/screens/SettingsScreen.tsx:167` |
| G6 | Depuis l'écran du prénom, « Déjà un compte ? Se connecter » n'offre que e-mail et mot de passe : quelqu'un inscrit avec Apple ou Google n'y trouve pas son bouton. | `src/screens/Onboarding.tsx:98` |
| G7 | La demande de notifications tombe 0,6 seconde après l'accueil, sans écran qui dit à quoi elles servent. Un refus est difficile à rattraper. | `src/components/QuickStart.tsx:159` |
| G8 | « Partager en story ? » revient après chaque publication. | `src/screens/PostScreen.tsx:516` |
| G9 | Publier sans objectif : « Aucun objectif. Crée-en un dans Mes objectifs. » sans bouton, alors qu'aucun onglet ne s'appelle ainsi, et bouton Publier gris sans explication. | `src/screens/PostScreen.tsx:602` |
| G10 | Lisibilité : 41 styles de texte en gris foncé sur noir (contraste entre 2,6 et 4,4 pour 4,5 recommandé), souvent en taille 11 ou 12, et 45 textes dont l'agrandissement est plafonné. | `src/styles.ts`, écrans |
| G11 | Mot de passe : 6 caractères à l'inscription, 8 dans les réglages. Un seul champ, sans œil, donc une faute de frappe verrouille le compte (voir B1). | `src/screens/Onboarding.tsx:39`, `src/screens/SettingsScreen.tsx:266` |
| G12 | Le fil ne montre que les dernières 24 h : avec un ou deux amis, il est presque toujours vide. | `src/screens/Main.tsx:55` |

### Détails

- Sur Android, des textes parlent d'iPhone (« Réglages iPhone », « réglages de ton iPhone »).
- Toucher son nom sur le profil ouvre sa modification (`src/screens/ProfileScreen.tsx:340`).
- Profil sans objectif : « Aller à mes objectifs » mène à un second écran avec un second bouton.
- La fiche App Store en ligne (1.2.0) vante encore le badge « À l'heure » du Moment Reiz, rangé depuis.
- Le lien d'invitation est en netlify.app et ne nomme pas celui qui invite : méfiance chez les plus prudents.
- Un compte seul voit deux cartes qui demandent presque la même chose (« Ta semaine » et « Ton profil »).

## Le moteur « ton objectif en une phrase », testé pour de vrai

Sur les 50 premières phrases : 22 bien comprises, 13 comprises de travers, 15 pas comprises.

| Ce que la personne écrit | Ce que Reiz répond | Ce qu'il faudrait |
|---|---|---|
| gainage tous les jours | Natation, tous les jours | Gainage (le mot contient « nag », pris pour « nage ») |
| ménage, jardinage | Natation | rien, ou un objectif libre |
| gym douce 2 fois par semaine | Séance musculation | Gym douce |
| pilates le mardi et le jeudi | 3 fois par semaine (deviné) | 2 fois, rappels mardi et jeudi |
| foot à 5 le dimanche, rando le dimanche | 3 fois par semaine | 1 fois, rappel le dimanche |
| marcher 30 minutes par jour | record de 30 min au total | tous les jours |
| 10000 pas par jour | record de 10 000 pas au total | tous les jours |
| 10 000 pas par jour (avec l'espace) | Marche, 3 fois par semaine | tous les jours |
| 50 pompes par jour | record de 50 répétitions | tous les jours |
| 40 km par semaine | record de 40 km | un volume par semaine |
| tous les 2 jours | titre « Tous les », 2 fois par semaine | 4 fois par semaine |
| Hyrox en mars, courir un semi en mars | 3 fois par semaine pendant 4 semaines | garder la date |
| courir un semi-marathon | titre « Course à pied » | garder les mots de la personne |
| me remettre en forme, perdre du poids, aquagym, abdos, bouger plus, pétanque, golf, five | pas compris | un objectif libre avec ces mots |

Trois causes expliquent presque tout : « par jour » n'est pas reconnu comme une fréquence, les jours de la semaine ne
sont pas lus, et quand une activité est reconnue le titre écrit par la personne est jeté.

## Ce qui marche bien

- L'entrée : un logo, un bouton, un prénom, Apple. Un compte en moins de 20 secondes.
- Les phrases du cœur de cible sont comprises du premier coup, et le + et le − corrigent le rythme sans retaper.
- Une séance d'un rythme se publie sans rien régler : « Séance 1 sur 12 », photo, Publier.
- Un compte seul n'a jamais un écran vide : sa semaine et l'invitation en un geste (WhatsApp, SMS).
- La galerie s'ouvre sans demander d'autorisation, et une caméra refusée propose le bouton vers les réglages.
- Retour arrière pendant l'accueil : l'objectif écrit est gardé, jamais créé en double.
- Supprimer son compte, exporter ses données, bloquer, signaler : tout existe.
- Les erreurs techniques sont traduites en phrases claires.

## Pistes, par ordre de priorité

### Lot 1 : à faire tout de suite (code de l'app, livrable par mise à jour à distance)

1. **Mot de passe oublié** sur les deux écrans de connexion (envoi d'un lien par e-mail), et un œil sur le champ.
2. **« Plus tard » sur le premier objectif**, et quand la phrase n'est pas comprise, proposer « Garder ma phrase telle
   quelle » (objectif libre, 3 fois par semaine, corrigeable) au lieu de trois objectifs tout prêts.
3. **Moteur de phrase** : reconnaître « par jour », compter les jours nommés (et les poser en jours de rappel),
   corriger « nag » (gainage, ménage, jardinage), sortir « gym douce » de la musculation, garder le titre de la
   personne.
4. **Un mot sous chaque icône** de la barre du bas (Accueil, Objectifs, Amis, Profil) et un libellé pour la lecture
   d'écran, bouton + compris.
5. **Fenêtres Android** : remplacer les fenêtres à plus de 3 choix par une feuille maison (signalement, photo ou
   vidéo, menu du post, lieux).
6. **Bouton « Créer un objectif »** dans l'écran de publication quand il n'y en a aucun.
7. **Apple et Google** sur l'écran « Déjà un compte » de l'inscription.
8. **Story** : la proposer au premier post et aux objectifs atteints, pas à chaque séance.

À savoir : les changements d'accueil n'atteignent les nouveaux inscrits de façon sûre qu'avec le build 1.5.0, en
attente chez Apple.

### Lot 2 : le site (une publication Netlify)

9. **Page d'invitation** : bouton principal « Télécharger Reiz » quand l'app n'est pas là, une phrase qui dit ce
   qu'est Reiz et que c'est gratuit, et le prénom de celui qui invite.
10. **Android** : un champ « Préviens-moi quand Reiz arrive sur Android » (la table de liste d'attente existe déjà),
    pour ne plus perdre ces invités.

### Lot 3 : des choix à trancher par toi

11. **Le proche qui vient suivre** (Gérard) : soit un vrai mode « je suis là pour encourager » (pas d'objectif exigé,
    pas de flou, réactions permises), soit changer le message d'invitation pour qu'il ne promette plus « Suis-moi ».
    Aujourd'hui l'invitation et l'app disent le contraire l'une de l'autre.
12. **Inconnus proposés** : ne montrer un nouvel inscrit dans « Nouveaux sur Reiz » que s'il le veut, renommer le
    réglage, et accorder l'âge de la fiche App Store avec les 15 ans des CGU.
13. **Un seul mot** pour le geste de base (« séance » est le plus clair) et un seul pour les gens (« amis », avec
    « proches » pour l'étoile).
14. **Le fil de 24 h** : pour un cercle de moins de 5 amis, montrer la semaine.

### Lot 4 : confort de lecture

15. Remonter les gris foncés à un gris lisible, passer les aides en taille 13, et laisser le texte grandir davantage.
16. Un écran d'une phrase avant la demande de notifications.

## À confirmer sur un vrai téléphone

- Android : le retour dans l'app après la connexion Google (le navigateur externe doit rouvrir Reiz).
- Android : l'aspect exact des fenêtres coupées à 3 choix (la règle vient de React Native, la coupe est certaine,
  l'ordre des boutons affichés est à voir).
- Si la confirmation par e-mail est active côté Supabase : dans ce cas l'inscription par e-mail aurait un souci de plus
  (profil créé avant la session). À vérifier dans le tableau de bord Supabase.
- Le rendu avec le texte du téléphone agrandi au maximum (Gérard).
