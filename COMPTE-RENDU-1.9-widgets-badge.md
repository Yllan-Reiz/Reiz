# Compte rendu pour la 1.9 : widgets et badge Pionnier (17/12/2026)

Écrit par la discussion « widgets » pour la discussion qui prépare la 1.9 dans ce dossier (branche
`essai/onglet-cercle`). Le but : tout réunir puis faire **un seul push et un seul build 1.9.0**.

## Où est le travail

- Dossier `~/Desktop/Projet-Reiz/Reiz-langues`, branche **`v1.6-fil-decouverte`**, rien n'est poussé.
- Deux commits, posés sur `81a9f7c` (le même point de départ que cette branche) :
  - `7bd81d9` : les 4 widgets iPhone et la version 1.9.0 ;
  - `9332eba` : les widgets qui ouvrent leur page, le badge Pionnier et BUILD-1.9.md.

Pour les récupérer ici, une fois le travail de l'onglet Cercle commité :

```bash
git merge refs/heads/v1.6-fil-decouverte
```

### Conflits possibles

Vérifié le 17/12 : les deux discussions touchent `src/screens/Main.tsx`, `src/screens/ProfileScreen.tsx` et
`src/i18n/{fr,en,es}.ts`, mais **pas aux mêmes lignes**. La fusion devrait passer seule.

Mes lignes, pour s'y retrouver :
- Main.tsx : deux lignes `my_profile` et `my_objectives`, juste après `new_objective`, dans l'effet des navIntent ;
- ProfileScreen.tsx : l'import de `usePioneer` en ligne 2 et `computeBadges(..., pioneer)` ;
- i18n : la clé `pioneer` dans `badgeNames` et dans `badges`.

## Ce que contient la 1.9 de mon côté

### 1. Quatre widgets d'écran d'accueil (natif, donc build obligatoire)

- Les 4 widgets : Ta flamme, Ta semaine, Ton cercle, Rendez-vous.
- Ils sont dans la DA de Reiz : noir, blanc seul, Inter, halo blanc.
- Où est le code :
  - `plugins/live-activity/LiveActivityWidgetBundle.swift`, copié dans l'extension par `plugins/withLiveActivityScheme.js` ;
  - le module local `modules/reiz-widget` ;
  - `plugins/withFlammeWidget.js`, qui ajoute le groupe `group.com.yllan.reiz`.
- L'appli nourrit les widgets depuis :
  - `src/lib/flameCount.ts` ;
  - `helpers.ts` (`loadWeekState`) ;
  - `rendezVous.ts` ;
  - `circleWidget.ts`, appelé par `loadFlames`.
- **Si l'onglet Cercle change la façon de choisir les membres du cercle**, mettre `src/lib/circleWidget.ts` à jour. Il reprend aujourd'hui le choix de CircleTodayCard : le cercle proche s'il compte au moins 2 personnes, sinon les 8 amis les plus réguliers.

### 2. Toucher un widget ouvre sa page

L'adresse est `reiz://ouvrir/<page>`. Elle est lue dans `App.tsx`, dans `openDuo`.

| Widget | Page ouverte | Comment |
|---|---|---|
| flamme | profil | navIntent `my_profile` |
| semaine | objectifs | navIntent `my_objectives` |
| cercle | fil | navIntent `feed` |
| rendez-vous | « Poste ta séance » | publication |

**Avec un onglet Cercle, le widget « Ton cercle » devrait sûrement l'ouvrir lui** et non le fil : changer
`fil: 'feed'` dans App.tsx, ou ajouter un navIntent pour le nouvel onglet dans Main.tsx.

### 3. Badge « Pionnier » des bêta-testeurs

- Il va aux **14 comptes créés avant le 10/10/2026**, sans applereview ni testuser.
- La liste (14 comptes) a été validée par Yllan. Elle est dans la base, table `pioneers`.
- La table `pioneers` (phase 65, `supabase/phase65-pionniers.sql`) est **DÉJÀ APPLIQUÉE en production**. Rien à faire côté base.
- Côté app :
  - `src/lib/pioneers.ts` ;
  - un badge spécial sans niveaux, en tête des badges, dans `ProfileSections.tsx` ;
  - l'image `assets/badges/pionnier.png`.
- Rien de natif : il pourrait aussi partir par `eas update`.

## Construction de la 1.9.0

- `app.json` est déjà en **1.9.0**. `runtimeVersion` reste 1.2.0, ne pas y toucher.
- Le numéro de build monte tout seul (dernier : 26).
- Les profils Apple ont maintenant les App Groups : `eas build --platform ios --profile production --auto-submit` devrait passer sans question.
- Le build 24 avait échoué à cause des App Groups, réparé au build 26.
- **Le build 26 est déjà sur App Store Connect**, mais il ne contient ni les widgets cliquables ni le badge, ni le travail de l'onglet Cercle. Il ne faut **pas** le soumettre à Apple : refaire un build après la fusion.
- Avant le build :
  - `npx tsc --noEmit` ;
  - un essai au simulateur. Les liens se testent avec `xcrun simctl openurl <appareil> reiz://ouvrir/profil`.
- `BUILD-1.9.md` contient les étapes et les nouveautés App Store en 5 langues. **Il faut y ajouter les nouveautés de l'onglet Cercle**, dans les 5 langues.
- C'est Yllan qui clique « Ajouter pour vérification » dans App Store Connect.

## Déjà fait, à ne pas refaire

- Migration phase 65 appliquée.
- Profils Apple régénérés avec le groupe d'apps.
- Commits locaux faits, rien n'est poussé sur GitHub. Le dépôt est public : aucune capture avec de vrais membres.
