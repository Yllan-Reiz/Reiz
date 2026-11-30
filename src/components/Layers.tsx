import { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { FEATURES } from '../lib/features';
import { ScreenActive } from '../lib/screenActive';

// Navigation fluide (30/11/2026, FEATURES.smoothNav).
// Reiz n'a pas de bibliothèque de navigation : avant, ouvrir un écran remplaçait le précédent, qui était démonté
// puis reconstruit au retour (recherche vidée, fil remis en haut, une dizaine de requêtes relancées).
// Ici, deux briques pour garder monté ce qui est derrière :
//   Pane  : un onglet. Monté à sa première visite, caché ensuite quand ce n'est pas le sien.
//   Layer : un écran posé par-dessus la page (profil d'un ami, post ouvert depuis l'Activité).
//
// Deux choix faits après essai au simulateur (iPhone 17 Pro, iOS 26.4), à ne pas défaire sans retester :
//   1. Un calque arrive d'un coup, sans fondu, comme avant. Un fondu d'opacité sur un écran qui contient du verre
//      natif (Liquid Glass) lui fait perdre sa teinte, et il ne la retrouve pas à la fin du fondu.
//   2. La page sous un calque n'est PAS cachée, seulement recouverte. La cacher puis la remontrer fait l'inverse :
//      ses cartes de verre reprennent leur teinte, et la page n'a plus la même tête au retour qu'à l'aller.
// Un onglet, lui, est caché (`display: 'none'`) : il garde son état et sa position de défilement mais n'est plus
// dessiné, ne reçoit plus les touchers et n'est plus lu par VoiceOver. Le fondu des onglets de Main le remet ensuite
// dans le même état qu'à sa première visite.

/** Un onglet gardé monté. Interrupteur éteint : rien n'est ajouté autour, l'ancien arbre reste tel quel. */
export function Pane({ shown, active = shown, children }: {
  /** C'est l'onglet à l'écran. */
  shown: boolean;
  /** À l'écran ET rien par-dessus (ni profil, ni Activité) : ses animations ont le droit de tourner. */
  active?: boolean;
  children: ReactNode;
}) {
  if (!FEATURES.smoothNav) return <>{children}</>;
  return (
    <ScreenActive.Provider value={active}>
      <View style={shown ? styles.pane : styles.paneHidden}>{children}</View>
    </ScreenActive.Provider>
  );
}

/** Un écran en calque par-dessus la page, qui reste montée (et intacte) dessous. */
export function Layer({ children, zIndex = 30, active = true }: {
  children: ReactNode;
  zIndex?: number;
  /** C'est le calque du dessus (un profil peut en recouvrir un autre). */
  active?: boolean;
}) {
  return (
    <ScreenActive.Provider value={active}>
      {/* iPhone : VoiceOver ne lit que le calque du dessus, pas ce qui est resté dessous. */}
      <View accessibilityViewIsModal={active} style={[StyleSheet.absoluteFill, { zIndex }]}>
        {children}
      </View>
    </ScreenActive.Provider>
  );
}

/** Ce qui est sous un calque : toujours là, mais plus lu par VoiceOver (iPhone) ni TalkBack (Android). */
export const underLayer = (covered: boolean) => ({
  accessibilityElementsHidden: covered,
  importantForAccessibility: covered ? ('no-hide-descendants' as const) : ('auto' as const),
});

const styles = StyleSheet.create({
  pane: { flex: 1 },
  paneHidden: { flex: 1, display: 'none' },
});
