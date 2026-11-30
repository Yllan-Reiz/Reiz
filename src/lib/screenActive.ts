import { createContext, useContext } from 'react';

// Navigation fluide (30/11/2026, FEATURES.smoothNav). Un écran peut rester monté sans être à l'écran : un onglet
// gardé en mémoire, ou une page recouverte par le profil d'un ami. `false` ici veut dire « monté mais caché » :
// les animations en boucle s'arrêtent, et au retour à `true` l'écran peut se mettre à jour en douce.
// Sans rien autour (interrupteur éteint), la valeur est toujours `true` : rien ne change.
export const ScreenActive = createContext(true);

export const useScreenActive = () => useContext(ScreenActive);
