// Quelqu'un est en train de se connecter (formulaire « J'ai déjà un compte » ouvert, ou connexion en cours).
// App.tsx s'en sert pour ne pas redémarrer l'app à ce moment-là pour appliquer une mise à jour : avant le 30/11/2026,
// après une réinstallation, l'app pouvait se relancer pendant qu'on tapait son e-mail et son mot de passe.
// 17/12/2026 : les connexions Apple et Google, et l'inscription par e-mail, se signalent aussi (holdAuth).
let busy = false;
let holds = 0;
export const setAuthBusy = (value: boolean) => { busy = value; };
export const authBusy = () => busy || holds > 0;
/** Pendant une connexion : pas de redémarrage pour une mise à jour. Appeler la fonction rendue à la fin. */
export function holdAuth(): () => void {
  holds++;
  let done = false;
  return () => { if (!done) { done = true; holds = Math.max(0, holds - 1); } };
}
