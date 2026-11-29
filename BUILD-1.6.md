# Reiz 1.6.0 : compte rendu du build

Branche `v1.6-fil-decouverte`. Écrit le 29/11/2026.

## Pourquoi ce build

Le build 1.5.0 (20), en ligne sur l'App Store depuis le 20/11, a été fait le 17/11 à 16 h 44 (commit 748ebde). La
cloche des notifications est arrivée 36 minutes plus tard (fedf6d8, 17 h 20). Tout nouvel inscrit démarre donc sur
l'ancienne version, avec le cœur en haut à droite. La mise à jour à distance ne s'applique que si elle a fini de se
télécharger dans les 20 premières secondes de l'accueil (`App.tsx`), sinon au retour suivant dans l'app. Ce build
embarque tout le code actuel : cloche, fil de découverte, et les nouveautés ci-dessous.

## Ce qu'il y a dedans

1. **Rappels au rythme appris** (serveur, `supabase/functions/notify-moment`). Les jours où on poste vraiment (2 des
   3 dernières semaines) s'ajoutent aux jours choisis dans les objectifs. Sans jours choisis, ils remplacent le
   « tous les jours ». L'heure est apprise jour par jour (le lundi à 7 h, le samedi à 11 h). Marche aussi pour les
   anciennes versions de l'app : il suffit de déployer la fonction.
2. **Notifications demandées au bon moment** (`src/components/NotifNudge.tsx`, `src/lib/notifAsk.ts`) : en fermant
   l'Activité quand un ami a réagi (« Nathan a réagi à ton post »), et juste après un post. Ceux qui les ont refusées
   sont envoyés vers les réglages du téléphone, et le jeton est enregistré au retour dans l'app.
   Mélangé à une demande à l'ouverture (2e passe, demande de Yllan) : avec un rythme appris, « Reiz a compris ton
   rythme : lundi, mardi, mercredi et vendredi, vers 20 h 15 » ; sinon une demande régulière. Jamais la première
   semaine d'un compte, jamais par-dessus le Quoi de neuf. Moments clés espacés de 2 jours, ouverture de 7 jours,
   8 demandes au plus en tout. La carte « Ton profil » garde aussi sa ligne « Active les notifications ».
3. **Étape « Ta photo »** dans l'accueil express, entre l'objectif et le lien d'invitation, avec un « Plus tard ».
4. **Quoi de neuf** réécrit (`src/lib/changelog.ts`, id `maj-1.9-rythme`).
5. **Féliciter un ami** sous la carte « Objectif terminé » du fil (`src/components/CircleWinsCard.tsx`) : 4 réactions
   (👏 🔥 🏆 💪). Une touche envoie « Eli te félicite 👏 », une seule fois par objectif, et la carte affiche « Tu as
   félicité Eli ». Sur ta propre carte : « Nathan et Eli te félicitent ». Demande la phase SQL 41
   (`supabase/phase41-feliciter.sql`) et `send-push` redéployée. Interrupteur `congratsWins`.

Les points 2, 3 et 5 ont chacun un interrupteur dans `src/lib/features.ts` (`notifAskInContext`, `quickPhotoStep`,
`congratsWins`).

Pas dans ce build : les vidéos groupées par objectif (idée à préciser).

## La version

- `version` : 1.6.0.
- `runtimeVersion` : reste `"1.2.0"`. Seul ajout depuis le build 20 : `blurhash`, bibliothèque JavaScript pure. Aucun
  module natif, aucune permission. Une seule mise à jour à distance continue de servir la 1.2.0, la 1.5.0 et la 1.6.0.

## Vérifié

- Types (`tsc`) et lint sans erreur.
- Au simulateur (build de développement, compte réel, aperçu sans écriture) : le Quoi de neuf, l'étape photo avec et
  sans photo, le choix appareil photo ou galerie, l'enchaînement vers le lien, la barre en 4 étapes, et la fenêtre de
  notifications après l'Activité et à l'ouverture avec le rythme appris (forcées le temps de l'essai, le simulateur
  n'ayant pas de notifications).
- Les jours appris, calculés en SQL sur les vrais comptes : la première règle (remplacer les jours choisis) aurait
  retiré à un membre actif 2 de ses 4 jours. Corrigée avant tout envoi.

## Jamais testé en réel

- La notification « te félicite » de bout en bout (envoi coupé pendant l'essai pour ne rien envoyer à Eli). Au
  simulateur : la rangée de réactions, le message d'échec, et l'état « Tu as félicité Eli ».
- La fenêtre de notifications sur un vrai iPhone, dans les deux cas (jamais demandé, déjà refusé).
- L'envoi réel de la photo depuis l'accueil avec un compte neuf.
- Les rappels appris : à suivre dans la table `moments` après le déploiement (essai à blanc : `?dry=1`, qui liste le
  rythme de chacun).
- Largeur 320 points : pas de simulateur à cette taille, mise en page en colonne simple.

## Pour publier

1. FAIT le 29/11 au soir : `send-push` (v23) et `notify-moment` (v11) déployées, puis `phase41-feliciter.sql`
   appliquée (fonctions réservées aux comptes connectés). Essai à blanc de `notify-moment` : réponse 200, rythme de
   chacun listé (par exemple « objectifs lun mar jeu sam + appris lun mar mer ven »).
2. FAIT : build iOS 1.6.0 (21) terminé, envoi à App Store Connect terminé sans erreur. Reste à créer la version
   1.6.0 dans App Store Connect, y rattacher le build 21 et soumettre à Apple.
3. `eas update --channel production` pour donner le Quoi de neuf et la demande de notifications aux versions déjà
   installées.
