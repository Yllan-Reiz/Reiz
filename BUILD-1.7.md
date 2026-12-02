# Reiz 1.7.0 : compte rendu du build

Branche `v1.6-fil-decouverte`. Écrit le 02/12/2026.

## Pourquoi ce build

Enquête du 02/12 (« pourquoi personne ne s'ajoute ») : 25 membres n'avaient aucun ami le soir de leur inscription,
20 n'en ont toujours aucun. Depuis le 10/11, sur 14 inscrits, aucun n'a eu 3 amis en 24 heures. L'inscription ne
proposait personne, seulement un lien à envoyer.

Un nouvel inscrit fait son inscription sur le code embarqué dans la version de l'App Store. La mise à jour à distance
ne lui arrive que si elle finit de se télécharger pendant l'accueil, sinon à son retour suivant dans l'app. Le build
1.6.0 (21) date du 29/11 : l'écran « Tu connais quelqu'un ? » n'y est pas. Ce build embarque tout le code actuel.

## Ce qu'il y a dedans

Nouveau depuis le 02/12 :

1. **Étape « Tu connais quelqu'un ? »** dans l'accueil express, entre la photo et le lien d'invitation
   (`src/components/QuickStart.tsx`, `WelcomeSuggestions.tsx`). Jusqu'à 8 personnes : ambassadeurs, amis d'amis (donc
   les amis de celui qui t'a invité), membres qui postent en ce moment, même sport, nouveaux. Sautée s'il n'y a
   personne à proposer. Interrupteur `quickPeopleStep`.
2. **Liste « Tu connais peut-être » en haut du fil** (`src/components/KnowThemCarousel.tsx`) : les amis de tes amis,
   dans un cadre de deux lignes et demie qui défile de haut en bas, avec un fondu noir. Interrupteur
   `feedSuggestions`. La carte « Cercle du jour » est retirée du fil (`feedCircleToday` à `false`).
3. **Notification « Léa vient d'arriver sur Reiz. Vous avez Tom en commun. »** (serveur : `phase46-ami-arrive.sql`,
   `send-push` v26) et sa ligne dans l'Activité, qui ouvre le profil.
4. **Les plus actifs proposés d'abord** partout où Reiz propose des gens (serveur : `phase47-actifs-d-abord.sql`).
5. **Mesure des demandes d'ami** avec leur provenance (`friend_request {from}`, `friend_answer`, `friend_search`,
   `contacts_open`, `welcome_people`, `suggest_view`, `suggest_hide`).
6. **Texte de confidentialité** de l'app complété en français, anglais et espagnol.

Déjà parti par mise à jour à distance depuis le build 1.6, et désormais embarqué : l'audit du 30/11 (photos et
vidéos plus nettes, 20 bugs et 13 lenteurs), la navigation fluide sur iPhone, l'import vidéo rapide, les stickers de
story, l'écran de fin de séance, les ambassadeurs.

## La version

- `version` : 1.7.0. Numéro de build : attribué par EAS (`autoIncrement`, 22 attendu).
- `runtimeVersion` : reste `"1.2.0"`. Aucun fichier natif n'a changé depuis le build 21 (`package.json`, les
  modules, les plugins et `app.json` hors numéro de version sont identiques au commit `fedbfe5`). Une seule mise à
  jour à distance continue de servir toutes les versions installées.

## Vérifié

- Types (`tsc`) et lint sans erreur.
- Au simulateur (build de développement, compte réel) : l'étape « Tu connais quelqu'un ? » dans Réglages puis
  « Revoir l'accueil » (aperçu sans écriture, aucune demande partie, contrôlé en base) ; la liste du fil, son
  défilement et ses fondus (avec des lignes d'essai ajoutées puis retirées, le compte de Yllan n'ayant que deux
  suggestions) ; le fil sans « Cercle du jour ».
- Côté serveur : la notification d'arrivée essayée à blanc entre comptes de test, puis annulée ; les quatre
  classements contrôlés sur les fonctions en ligne (les premiers proposés ont 20, 19, 13, 10 posts).

## Jamais testé en réel

- Une inscription complète avec un compte neuf sur ce build : c'est le premier essai à faire sur TestFlight.
- « Ajouter » et les croix de la liste du fil (le simulateur est sur le vrai compte de Yllan).
- Un vrai envoi de la notification d'arrivée, et sa ligne dans l'Activité.
- Un écran de 320 points de large, et Android.

## Le test de quatre semaines

Yllan garde l'amitié mutuelle le temps de voir. Quatre semaines après la sortie de ce build sur l'App Store :

| Chiffre | Départ | Seuil pour garder le modèle |
|---|---|---|
| Nouveaux inscrits avec 3 amis en 24 h | 0 sur 14 depuis le 10/11 | au moins 1 sur 3 |
| Posteurs par semaine | 12 ou 13 | plus de 18 |

Si aucun des deux ne bouge, on ouvre le modèle (côté public, suivi sans accord). Avec moins de 20 nouveaux inscrits
sur la période, le test ne prouve rien : le sujet devient le nombre d'arrivées.

## Pour publier

1. FAIT le 02/12 : `send-push` v26 déployée, phases 46 et 47 appliquées, mises à jour à distance sur iPhone (groupes
   `be1d6882` puis `3f107be2`), page de confidentialité du site publiée.
2. À faire : commiter ce passage en 1.7.0, puis `npx eas-cli@latest build --platform ios --profile production
   --auto-submit`.
3. Dans App Store Connect : créer la version 1.7.0, y rattacher le build, coller les nouveautés ci-dessous, soumettre.
4. Une fois la version en ligne : s'inscrire avec un compte neuf, vérifier dans `events` une ligne `welcome_step` avec
   `step = people` et `flow = quick`, et noter la date de départ du test.
5. Android : rien n'a été publié ni essayé le 02/12.

## Nouveautés pour l'App Store (proposition)

Retrouve plus vite ceux que tu connais.

Dès l'inscription, Reiz te propose des personnes à ajouter.
Dans ton fil, une liste « Tu connais peut-être » avec les amis de tes amis.
Quand un nouveau rejoint le cercle d'un de tes amis, tu es prévenu.
Photos et vidéos plus nettes, navigation plus fluide.
