# Reiz 1.8.0 : compte rendu du build

Branche `v1.6-fil-decouverte`. Écrit le 11/12/2026.

## Pourquoi ce build

Tout ce qui suit est déjà arrivé aux membres par mise à jour à distance (iPhone et Android, le 11/12). Le build ne
sert pas à eux : il sert aux NOUVEAUX inscrits. Un nouvel inscrit fait son accueil sur le code embarqué dans la
version de l'App Store, la mise à jour à distance ne lui arrive qu'à son retour suivant dans l'app. Le build 1.7.0
(22) date du 02/12. Sans nouveau build, un étudiant qui arrive par le lien de groupe d'un BDS :

- ne voit pas « Tu as rejoint BDS ENSEA. Tu es ami avec ses n autres membres. », mais « Tu es déjà ami avec BDS ENSEA,
  qui t'a invité. » ;
- garde le bouton « Plus tard » sur l'écran des notifications (8 inscrits sur 10 le touchaient, mesure du 08/12) ;
- ne voit la carte du défi des promos qu'à sa deuxième ouverture de l'app.

À lancer avant le premier BDS (défi prévu début janvier), et avant les fêtes : la vérification d'Apple prend en
général un jour, souvent plus fin décembre.

## Ce qu'il y a dedans

Nouveau depuis le build 22 (commits `0b0299a` à `c6e0c8a`, plus la carte en relief) :

1. **Lien de groupe et défi des promos** (`aee38c4`, interrupteurs `groupLinks` et `promoChallenge`) : un lien qui
   rend ami avec tout le groupe, fenêtre « Tu as rejoint X », carte du défi en haut du fil, classement de la semaine,
   notification du dimanche 19 h. Aucun groupe ni défi créé à ce jour.
2. **Lien d'ami direct** : toucher le lien d'un ami = amis tout de suite, fenêtre « Léa et toi, vous êtes amis ».
3. **Nouvelle carte d'invitation** au style Reiz (`c6e0c8a`) et « Un clic et vous êtes amis » dans l'onglet Amis.
4. **Carte en relief** (11/12, `src/components/TiltCard.tsx`, interrupteur `CARD_TILT` en tête de
   `ShareProfileSheet.tsx`) : la carte suit le doigt, s'incline jusqu'à 12 degrés, monte un peu, un reflet passe dessus,
   un petit tic de vibration au toucher, et elle revient à plat avec un léger rebond quand on lâche. iPhone seulement
   (Android garde la carte à plat tant qu'elle n'y a pas été vue). Immobile si « Réduire les animations » est activé.
   L'image partagée n'a pas de reflet ni d'inclinaison : elle est prise sur la carte elle-même.
5. **Notifications** : « Léa et Hugo ont posté aujourd'hui. Et toi ? » avec sa carte sur l'écran verrouillé (15
   minutes), « Il ne manque que toi », relance dès le 2e jour, plus de « Plus tard » sur l'écran des notifications de
   l'accueil, l'appui sur une notification qui lance l'app fermée ouvre la bonne page.
6. **Semaine du cercle** : réservée au compte de Yllan (`circleWeek` à `false`), rien de visible pour les autres.
7. **Ton rendez-vous** (11/12, interrupteurs `rendezVous` et `rendezVousGym` dans `src/lib/features.ts`, côté
   serveur `RENDEZ_VOUS` en tête de `send-push`) : Reiz apprend l'heure et les jours où chacun poste, et lui fait
   signe 15 minutes avant. Les posts des amis attendent ce moment, puis le premier sonne « Hugo vient de poster / Et
   toi ? ». Rangée « Ton rendez-vous » dans Réglages, carte « Tu t'entraînes plutôt… » dans le fil quand les heures
   varient trop. Sur iPhone, « Retenir ma salle » : l'arrivée à la salle déclenche le rappel 15 minutes après.
   Base : `supabase/phase55-rendez-vous.sql`.
8. **Sport sans photo** : la pastille du sport (profil, amis) montre le mot seul, plus la petite photo
   (`SPORT_PHOTO` en tête de `SportBadge.tsx`).
9. **La flamme qui compte** (12/12, `2c5dc38`, interrupteur `flameCount`) : séances d'affilée, 6 flammes de 5 à 100,
   3 jours sans poster permis.
10. **Objectif course** (12/12, `474cd01` et `3e697ce`, interrupteurs `raceGoal` et `raceIntro`) : « courir 10 km en
    moins de 50 min » donne 3 sorties par semaine et l'épreuve visée ; chaque post peut noter km et temps ; page
    montrée une fois aux coureurs. Base : `phase57-course.sql` (appliquée le 12/12).

## La version

- `version` : 1.8.0. Numéro de build : attribué par EAS (`autoIncrement`, 23 attendu).
- `runtimeVersion` : reste `"1.2.0"`. Aucun fichier natif n'a changé depuis le build 22 (`package.json`, `eas.json`
  et les plugins sont identiques au commit `3d891f4`). Seule autre différence dans `app.json` : le texte de la demande
  de position « Toujours » parle maintenant aussi du rappel à l'arrivée à la salle (il ne sera vu qu'avec ce build ;
  les versions déjà installées gardent l'ancien texte, qui reste juste). Une seule mise à jour à distance continue de
  servir toutes les versions installées.

## Vérifié

- Types (`tsc`) sans erreur, paquet iPhone exporté sans erreur (`expo export --platform ios`). Config lue par Expo :
  version 1.8.0, runtime 1.2.0.
- Carte en relief au simulateur (compte réel, aucun partage envoyé) : filmée en 402 et en 320 de large. Elle
  s'incline du bon côté, rien n'est coupé pendant l'inclinaison, elle revient à plat en lâchant.

## Jamais testé en réel

- La carte en relief sous un vrai doigt (au simulateur, le toucher est simulé) et le tic de vibration.
- Une inscription complète par un lien de groupe sur ce build : c'est le premier essai à faire sur TestFlight, une
  fois un groupe d'essai créé.
- Android avec un vrai compte.

## Pour publier

1. Mise en ligne du rendez-vous, dans cet ordre : la base (`phase55-rendez-vous.sql`) d'abord, puis les fonctions
   `notify-moment` et `send-push`, puis `eas update`. Les fonctions lisent les nouvelles colonnes : les publier avant
   la base les casserait.
   **Fait le 12/12/2026 vers 1 h 50**, avec l'accord de Yllan : migration `phase55_rendez_vous`, puis les deux
   fonctions, puis `eas update` iPhone et Android, groupe `c5834dbc-7fed-42b4-a6b8-c66133f74a9a` (avec la carte en
   relief). Retour arrière de l'app : republier les groupes d'avant, iPhone `c871c540-ee5f-45e5-8906-76d19a1976ab`,
   Android `c297abc3-f886-4767-b10e-4a475041ef45`. Retour arrière du serveur : `RENDEZ_VOUS = false` dans send-push et
   redéployer, ou les versions du commit `e49f7de`.
2. Commit (version 1.8.0, BUILD-1.8.md, carte en relief, rendez-vous).
3. Build iOS : `eas build --platform ios --profile production --auto-submit --non-interactive`.
4. App Store Connect : créer la version 1.8.0, rattacher le build 23, coller les nouveautés ci-dessous dans les cinq
   langues. C'est Yllan qui clique « Ajouter pour vérification ». Publication réglée sur « manuellement » : après
   l'accord d'Apple, il faut cliquer pour publier.
5. La carte en relief part aussi aux membres actuels par `eas update` (iPhone), si Yllan le veut.

## Nouveautés pour l'App Store

Cinq langues : français (principale), anglais (États-Unis), espagnol (Espagne), espagnol (Mexique) et hébreu. Les
libellés reprennent ceux de l'app (« One tap and you're friends », « Un toque y ya sois amigos »). L'hébreu vouvoie
au pluriel, comme les textes déjà en place.

Français :

Invite tes amis en un clic.

Nouvelle carte d'invitation : ton ami scanne le code ou touche le lien, et vous êtes amis tout de suite.
Entre avec ta promo ou ton club : un seul lien, et tu retrouves tout le groupe.
Ton rendez-vous : Reiz apprend l'heure où tu t'entraînes et te fait signe juste avant, avec les posts de tes amis.
Ta flamme compte tes séances d'affilée.
Pour la course : vise un 10 km, un semi ou un marathon, et toutes tes sorties comptent.
Quand tes amis ont posté leur séance, tu le sais.
Les notifications ouvrent la bonne page, même quand l'app est fermée.

Anglais :

Invite your friends in one tap.

New invite card: your friend scans the code or taps the link, and you're friends right away.
Join with your class or your club: one link, and the whole group is there.
Your time: Reiz learns when you train and nudges you just before, with your friends' posts.
Your flame counts your workouts in a row.
For runners: aim for a 10K, a half or a marathon, and every run counts.
When your friends post their workout, you know.
Notifications open the right page, even when the app is closed.

Espagnol :

Invita a tus amigos con un toque.

Nueva tarjeta de invitación: tu amigo escanea el código o toca el enlace, y ya sois amigos.
Entra con tu promo o tu club: un solo enlace y tienes a todo el grupo.
Tu cita: Reiz aprende a qué hora entrenas y te avisa justo antes, con las publicaciones de tus amigos.
Tu llama cuenta tus sesiones seguidas.
Para correr: apunta a un 10K, una media o un maratón, y todas tus salidas cuentan.
Cuando tus amigos publican su sesión, te enteras.
Las notificaciones abren la página correcta, incluso con la app cerrada.

Espagnol (Mexique) :

Invita a tus amigos con un toque.

Nueva tarjeta de invitación: tu amigo escanea el código o toca el enlace, y ya son amigos.
Entra con tu generación o tu club: un solo enlace y tienes a todo el grupo.
Tu cita: Reiz aprende a qué hora entrenas y te avisa justo antes, con las publicaciones de tus amigos.
Tu llama cuenta tus sesiones seguidas.
Para correr: apunta a un 10K, un medio maratón o un maratón, y todas tus salidas cuentan.
Cuando tus amigos publican su sesión, te enteras.
Las notificaciones abren la página correcta, incluso con la app cerrada.

Hébreu :

הזמינו חברים בלחיצה אחת.

כרטיס הזמנה חדש: החבר שלכם סורק את הקוד או לוחץ על הקישור, ואתם חברים מיד.
הצטרפו עם המחזור או המועדון שלכם: קישור אחד, וכל הקבוצה איתכם.
הזמן שלכם: Reiz לומדת מתי אתם מתאמנים ומזכירה לכם רגע לפני, עם הפוסטים של החברים.
הלהבה שלכם סופרת את האימונים ברצף.
לרצים: כוונו ל-10 ק"מ, לחצי מרתון או למרתון, וכל ריצה נחשבת.
כשהחברים שלכם מפרסמים את האימון שלהם, אתם יודעים.
ההתראות פותחות את הדף הנכון, גם כשהאפליקציה סגורה.
