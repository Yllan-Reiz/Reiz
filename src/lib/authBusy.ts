// Quelqu'un est en train de se connecter (formulaire « J'ai déjà un compte » ouvert, ou connexion en cours).
// App.tsx s'en sert pour ne pas redémarrer l'app à ce moment-là pour appliquer une mise à jour : avant le 30/11/2026,
// après une réinstallation, l'app pouvait se relancer pendant qu'on tapait son e-mail et son mot de passe.
let busy = false;
export const setAuthBusy = (value: boolean) => { busy = value; };
export const authBusy = () => busy;
