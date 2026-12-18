import { useState, useEffect, useRef } from 'react';
import { Linking, AppState, View, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import * as Updates from 'expo-updates';
import { useFonts, Inter_300Light, Inter_400Regular, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, Inter_900Black } from '@expo-google-fonts/inter';
import { supabase, storedUserId } from './src/lib/supabase';
import { registerForPushNotifications } from './src/lib/notifications';
import { syncPushToken } from './src/lib/notifAsk';
import { handleAuthUrl, ensureProfile } from './src/lib/googleAuth';
import { cacheClearAll } from './src/lib/cache';
import { forgetContactsOnReiz } from './src/lib/contacts';
import { resetSignedCache } from './src/lib/storage';
import { resetUserCards } from './src/lib/posts';
import { resetCloseCircle } from './src/lib/closeCircle';
import { resetFlames } from './src/lib/flames';
import { resetCircleRhythm } from './src/lib/rhythm';
import { resetInviteLink } from './src/lib/invites';
import { setMe } from './src/lib/me';
import { authBusy } from './src/lib/authBusy';
import { stopAllPresence, pauseAutoPresence } from './src/lib/presence'; // importe aussi la tâche de détection d'arrivée
import { syncGym, forgetGym } from './src/lib/rendezVous'; // importe aussi la tâche de la salle retenue (phase 55)
import { captureInviteFromUrl, consumePendingInvite, inviteNotice, parseInviteRef, profileFromUrl } from './src/lib/invites';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { Splash } from './src/screens/Splash';
import { Onboarding } from './src/screens/Onboarding';
import { Main } from './src/screens/Main';
import { WhatsNewModal } from './src/components/WhatsNewModal';
import { CircleWidgetsNews } from './src/components/CircleWidgetsNews';
import { FindFriendsPrompt } from './src/components/FindFriendsPrompt';
import { WelcomeFlow, welcomePending } from './src/components/WelcomeFlow';
import { WELCOME_FLOW, QUICK_START } from './src/constants';
import { QuickStart } from './src/components/QuickStart';
import { PostScreen } from './src/screens/PostScreen';
import { track } from './src/lib/track';
import { registerLiveActivityToken, endExpiredLiveActivities, forgetLiveActivityToken } from './src/lib/liveActivity';
import { FEATURES } from './src/lib/features';
import { saveLanguage } from './src/lib/language';
import { mark } from './src/lib/perf';
import { watchRecovery } from './src/lib/passwordReset';
import { NewPasswordModal } from './src/components/PasswordTools';
import { ChoiceSheetHost } from './src/components/ChoiceSheet';

// Au-delà, le fil est rechargé au retour dans l'app (liens de photos neufs, posts du jour).
const STALE_AFTER_MS = 3 * 3600 * 1000;
// Une mise à jour à distance téléchargée s'applique au retour dans l'app après au moins ce temps en arrière-plan
// (avant, il fallait fermer et rouvrir l'app deux fois : personne ne voyait les nouveautés). Jamais pendant une
// publication en cours, pour ne pas perdre le texte.
const APPLY_UPDATE_AFTER_MS = 30 * 1000;

export default function App() {
  return (
    <ErrorBoundary>
      {/* Fournit les encoches/home indicator réels de l'appareil à tous les écrans */}
      <SafeAreaProvider>
        <AppInner />
        {/* Android : les fenêtres à plus de 3 choix (voir lib/choose.ts). Ne s'affiche jamais sur iPhone. */}
        <ChoiceSheetHost />
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

function AppInner() {
  const [fontsLoaded] = useFonts({ Inter_300Light, Inter_400Regular, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, Inter_900Black });
  const [screen, setScreen] = useState('splash');
  const [checkingAuth, setCheckingAuth] = useState(true);
  // Onglet à ouvrir quand l'utilisateur tape une notification push
  const [navIntent, setNavIntent] = useState<string | null>(null);
  // Dernière destination donnée par l'appui sur une notification, et son heure : le retour dans l'app qui suit cet appui
  // peut recharger le fil (longue absence) ou l'app (mise à jour), et ne doit pas la perdre (05/12/2026).
  const lastIntent = useRef<{ type: string; at: number } | null>(null);
  // Dernière publication (1.6) : le fil propose alors d'activer les notifications, si elles ne le sont pas.
  const [postedAt, setPostedAt] = useState<number | null>(null);
  // Ami à identifier d'office quand on répond à une séance en duo.
  const [postDuoWith, setPostDuoWith] = useState<string | null>(null);
  // Objectif à choisir d'office quand un moment Reiz en parle (« Plus que 2 séances »).
  const [postObjective, setPostObjective] = useState<string | null>(null);
  // Remonter Main recharge le fil : utile quand l'accueil vient de créer la photo ou le premier objectif.
  const [mainKey, setMainKey] = useState(0);
  // Retour du lien « mot de passe oublié » : la session est ouverte, on demande le nouveau mot de passe par-dessus le fil.
  const [recovery, setRecovery] = useState(false);
  useEffect(() => watchRecovery(() => setRecovery(true)), []);
  const notifListener = useRef<any>(null);
  const responseListener = useRef<any>(null);
  const registeredUserId = useRef<string | null>(null);
  // Date de création du compte connecté : un compte de moins de 2 heures est dans l'accueil, qui affiche lui-même
  // « Tu as rejoint BDS ENSEA » (lien de groupe) ; les autres ont une fenêtre (inviteNotice : ami ou groupe).
  const userCreatedAt = useRef<string | null>(null);
  const youngAccount = (createdAt = userCreatedAt.current) =>
    !!createdAt && Date.now() - new Date(createdAt).getTime() < 2 * 3600 * 1000;
  // Carte du duo touchée alors que l'app démarrait : on ouvre la publication une fois connecté.
  const pendingDuo = useRef<string | null>(null);
  // Carte de la semaine touchée app fermée : la publication s'ouvre dès l'entrée dans le compte (comme pendingDuo).
  const pendingPost = useRef(false);
  // Mise à jour à distance déjà téléchargée (expo-updates la récupère au lancement) : appliquée au prochain retour
  // dans l'app, depuis le fil uniquement.
  const { isUpdatePending } = Updates.useUpdates();
  const updateReady = useRef(false);
  updateReady.current = isUpdatePending;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  // Nouvel inscrit : la mise à jour téléchargée pendant le premier lancement s'applique tout de suite, tant qu'il n'a pas
  // de compte. Constaté le 17/11/2026 : le seul compte créé après la 1.4 avait fait toute son inscription avec
  // l'ancien accueil, celui embarqué dans le build, parce que la mise à jour n'arrivait qu'au retour suivant dans le fil.
  // Sur l'écran du prénom, seulement dans les 20 premières secondes : après, il est en train d'écrire.
  const startedAt = useRef(Date.now());
  useEffect(() => {
    // Connexion Apple, Google ou e-mail en cours : la mise à jour attend (elle se fera au retour dans le fil).
    if (!isUpdatePending || checkingAuth || authBusy()) return;
    if ((screen === 'splash' && !authBusy()) || (screen === 'onboarding' && Date.now() - startedAt.current < 20 * 1000)) {
      Updates.reloadAsync().catch(() => {});
    }
  }, [isUpdatePending, screen, checkingAuth]);

  // Compte tout neuf : la demande d'autorisation du système attend l'écran d'accueil qui explique pourquoi (sinon elle tombe sans contexte).
  const maybeRegisterPush = async (user: { id: string; created_at?: string }) => {
    if (registeredUserId.current === user.id) return;
    registeredUserId.current = user.id;
    // Jeton de l'Activité en direct du duo : il ne demande aucune autorisation, on le range tout de suite.
    // Cartes rangées (FEATURES) : on retire le jeton du serveur pour qu'aucune carte ne soit plus lancée.
    if (FEATURES.duoLockScreenCards || FEATURES.weekGauge) registerLiveActivityToken(); else forgetLiveActivityToken().catch(() => {});
    if (!FEATURES.autoPresence) pauseAutoPresence();
    syncGym(); // la salle retenue : surveillance relancée si besoin (iPhone, rendez-vous)
    saveLanguage(user.id);
    if (await welcomePending(user)) return;
    registerForPushNotifications(user.id);
  };

  useEffect(() => {
    // Deep link d'invitation : capture le lien d'ouverture (app fermée) puis ceux reçus
    // app ouverte. Le ref est consommé après connexion (cf. onAuthStateChange ci-dessous).
    // Carte du duo (Activité en direct) touchée : reiz://duo/<id de l'ami> ouvre la publication avec lui identifié.
    const openDuo = (url: string | null) => {
      // Widget de l'écran d'accueil touché (1.9.0) : reiz://ouvrir/<page>. « publier » rejoint la publication
      // ci-dessous ; les autres pages passent par la destination du fil, comme une notification.
      const widget = url?.match(/^reiz:\/\/ouvrir\/([a-z]+)/i)?.[1]?.toLowerCase();
      if (widget) track('widget_open', { page: widget });
      if (widget && widget !== 'publier') {
        const intent = ({ profil: 'my_profile', objectifs: 'my_objectives', cercle: 'circle_tab', fil: 'feed' } as Record<string, string>)[widget];
        if (intent) setNavIntent(intent);
        return;
      }
      // Carte « semaine » (jauge de fin de semaine) touchée : reiz://post ouvre la publication.
      if (widget === 'publier' || /^reiz:\/\/post\b/i.test(url || '')) {
        track('post_open', { from: widget ? 'widget' : 'week_card' });
        // Rien d'une publication précédente (ami du duo, objectif d'une notification) ne reste coché.
        setPostDuoWith(null);
        setPostObjective(null);
        pendingPost.current = true;
        setScreen(s => {
          if (s !== 'main' && s !== 'post') return s; // pas encore entré : l'entrée dans le compte s'en charge
          pendingPost.current = false;
          return 'post';
        });
        return;
      }
      const id = url?.match(/^reiz:\/\/duo\/([0-9a-f-]{36})/i)?.[1];
      if (!id) return;
      setPostDuoWith(id);
      pendingDuo.current = id;
      track('post_open', { from: 'duo_card' });
      setScreen(s => {
        if (s !== 'main' && s !== 'post') return s; // pas encore connecté : enter() s'en chargera
        pendingDuo.current = null;
        return 'post';
      });
    };
    // Lien de profil (@pseudo) ouvert par un membre déjà connecté : son profil s'ouvre, au lieu d'une demande d'ami
    // envoyée d'office (16/12/2026, partage du profil d'un ami ou d'un ambassadeur). Vrai si le lien a été pris.
    const openProfileLink = async (url: string | null): Promise<boolean> => {
      if (!parseInviteRef(url) || !(await storedUserId())) return false;
      const id = await profileFromUrl(url).catch(() => null);
      if (!id) return false;
      track('profile_link_open', {});
      // Pas de changement d'écran : la destination attend le fil (en pleine publication, elle s'ouvrira au retour).
      setNavIntent(`profile:${id}`);
      return true;
    };
    Linking.getInitialURL().then(async (url) => {
      handleAuthUrl(url);
      if (await openProfileLink(url)) return;
      captureInviteFromUrl(url, registeredUserId.current); openDuo(url);
    });
    const linkSub = Linking.addEventListener('url', async ({ url }) => {
      handleAuthUrl(url);
      if (await openProfileLink(url)) return;
      captureInviteFromUrl(url, registeredUserId.current).then(r => {
        if (r?.status === 'friends') setMainKey(k => k + 1);
        if (!youngAccount()) inviteNotice(r);
      }).catch(() => {});
      openDuo(url);
    });
    // Une carte du duo dont l'heure est passée ne reste pas affichée.
    endExpiredLiveActivities();
    // Retour dans l'app après une longue absence : le fil affiché date d'hier, avec des liens de photos qui ont pu
    // expirer (les photos ne chargeaient plus, vu dans les journaux du serveur le 23/10). On le recharge, liens neufs.
    let backgroundAt = 0;
    // Retour dans l'app par l'appui sur une notification, à l'instant (l'appui arrive souvent juste avant ce retour).
    const tappedJustNow = () => !!lastIntent.current && Date.now() - lastIntent.current.at < 5000;
    const appStateSub = AppState.addEventListener('change', st => {
      if (st === 'background') backgroundAt = Date.now();
      if (st !== 'active') return;
      // Notifications activées dans les Réglages du téléphone pendant l'absence : on range le jeton (1.6).
      if (registeredUserId.current) syncPushToken(registeredUserId.current).catch(() => {});
      // Pas de rechargement pour la mise à jour quand on revient par une notification : il effaçait sa destination.
      // La mise à jour s'appliquera au retour suivant.
      if (updateReady.current && screenRef.current === 'main' && backgroundAt && Date.now() - backgroundAt > APPLY_UPDATE_AFTER_MS && !tappedJustNow()) {
        Updates.reloadAsync().catch(() => {});
        return;
      }
      endExpiredLiveActivities();
      if (backgroundAt && Date.now() - backgroundAt > STALE_AFTER_MS) {
        setMainKey(k => k + 1);
        // Destination de la notification déjà donnée au fil qu'on remplace : on la redonne au fil neuf, sinon le tableau
        // de la semaine, l'Activité ou l'onglet Amis se perdaient avec l'ancien fil.
        if (tappedJustNow()) setNavIntent(lastIntent.current!.type);
      }
      backgroundAt = 0;
    });

    // Apple / Google : la ligne `users` n'existe pas encore à la première connexion.
    // On la crée AVANT d'entrer dans l'app, sinon le fil se charge sans profil.
    // Une seule fois par compte : le renouvellement du jeton (toutes les heures) ne doit rien relancer, et surtout
    // pas ramener sur le fil quelqu'un qui est en train d'écrire un post (c'était le cas avant le 25/10/2026).
    const enteredUser = { id: null as string | null };
    const enter = async (user: any) => {
      if (enteredUser.id === user.id) return;
      enteredUser.id = user.id;
      const viaEmail = (user?.app_metadata?.providers || [user?.app_metadata?.provider]).includes('email');
      if (!viaEmail) await ensureProfile(user).catch(() => {});
      maybeRegisterPush(user);
      // Invitation : lien reçu, ou lien ouvert juste avant l'installation. Amis d'office : le fil se recharge.
      userCreatedAt.current = user.created_at ?? null;
      consumePendingInvite(user.id, user.created_at).then(r => {
        if (r.status === 'friends') setMainKey(k => k + 1);
        if (!youngAccount(user.created_at)) inviteNotice(r);
      }).catch(() => {});
      setScreen(s => (s === 'post' ? s : pendingDuo.current || pendingPost.current ? 'post' : 'main'));
      pendingDuo.current = null;
      pendingPost.current = false;
    };

    // Ouverture rapide : une session est enregistrée sur le téléphone, on entre tout de suite (le fil gardé en
    // mémoire s'affiche) sans attendre que Supabase renouvelle le jeton par le réseau. Le serveur ne répond qu'avec
    // un jeton valide, et une session refusée ramène à l'accueil (INITIAL_SESSION ci-dessous).
    storedUserId().then(id => {
      mark('session:locale');
      if (!id) return;
      setScreen(s => (s === 'splash' ? (pendingPost.current || pendingDuo.current ? 'post' : 'main') : s));
      pendingPost.current = false;
      pendingDuo.current = null;
      setCheckingAuth(false);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') {
        mark('session:confirmee');
        setCheckingAuth(false);
        if (session) { enter(session.user); return; }
        // Pas de session valide. Si elle est encore enregistrée (renouvellement impossible hors ligne), on garde
        // l'app ouverte : supabase-js réessaiera tout seul. Sinon, retour à l'accueil.
        storedUserId().then(id => { if (!id) setScreen(s => (s === 'main' || s === 'post' ? 'splash' : s)); });
        return;
      }
      if (event === 'SIGNED_IN' && session) { enter(session.user); return; }
      if (event === 'SIGNED_OUT') {
        enteredUser.id = null;
        registeredUserId.current = null;
        userCreatedAt.current = null;
        stopAllPresence(); // plus de détection d'arrivée pour un compte déconnecté
        forgetGym(); // ni de salle retenue (le compte suivant ne doit pas recevoir son rendez-vous)
        cacheClearAll(); forgetContactsOnReiz(); resetSignedCache(); resetUserCards(); resetCloseCircle(); // rien de ce compte ne reste affiché pour le suivant
        // Audit du 30/11/2026 : ces quatre mémoires-là restaient. Le compte suivant, sans photo de profil, voyait la
        // photo du précédent s'envoler sur ses propres réactions.
        setMe({ avatar: null, name: null }); resetFlames(); resetCircleRhythm(); resetInviteLink();
        // Ni ami de duo, ni objectif, ni destination de notification du compte précédent (audit du 16/12).
        setPostDuoWith(null); setPostObjective(null); setPostedAt(null); setNavIntent(null);
        pendingDuo.current = null; pendingPost.current = false;
        setScreen('splash');
      }
      // Lancement sans réseau avec un jeton expiré : la session arrive d'abord vide, puis le jeton est renouvelé au
      // retour du réseau, sans autre signal que celui-ci. Sans cette ligne, l'entrée dans le compte (jeton de
      // notifications, langue, invitation en attente) n'avait jamais lieu de toute la session (audit du 30/11/2026).
      if (event === 'TOKEN_REFRESHED' && session && !enteredUser.id) { enter(session.user); return; }
      // USER_UPDATED : rien à faire.
    });

    notifListener.current = Notifications.addNotificationReceivedListener(() => {});
    // Deep link : taper une notification ouvre le bon onglet (envoyé dans data.type par les edge functions)
    // Un même appui peut arriver deux fois (par l'écouteur, et par le « dernier appui » relu au lancement) : traité une fois.
    let handledTap = '';
    const onNotificationTap = async (response: Notifications.NotificationResponse, launch = false) => {
      const tap = `${response.notification.request.identifier}|${response.notification.date}`;
      if (tap === handledTap) return;
      handledTap = tap;
      try { Notifications.clearLastNotificationResponse(); } catch { /* binaire trop ancien : rien à effacer */ }
      const type = (response.notification.request.content.data as any)?.type;
      // Aucun compte sur ce téléphone (déconnecté, notification encore affichée) : on ne quitte pas l'écran d'accueil.
      // Avant le 30/11/2026, toucher la notification ouvrait un fil vide, sans bouton pour se connecter.
      if (!(await storedUserId())) return;
      track('notif_open', { type: type ? String(type) : null, launch });
      // Moment Reiz : directement l'écran de publication (il affiche le compte à rebours).
      if (type === 'moment') {
        track('post_open', { from: 'moment' });
        setPostDuoWith(null);
        setPostObjective((response.notification.request.content.data as any)?.objective_id ?? null);
        setScreen('post');
        return;
      }
      if (type) {
        // En train d'écrire une séance : on y reste, la notification s'ouvrira au retour dans le fil. Avant, toucher une
        // bannière « X a réagi » fermait la publication : photo et légende perdues.
        setScreen(s => (s === 'post' ? s : 'main'));
        // « X a commenté », « X a réagi » : l'Activité ouvre directement le post concerné (avant : seulement la liste).
        const notifId = (response.notification.request.content.data as any)?.notificationId;
        const intent = type === 'activity' && notifId ? `activity:${notifId}` : String(type);
        setNavIntent(intent);
        lastIntent.current = { type: intent, at: Date.now() };
      }
    };
    responseListener.current = Notifications.addNotificationResponseReceivedListener(onNotificationTap);
    // App fermée, lancée par l'appui sur une notification : iOS transmet l'appui avant que l'écouteur ci-dessus existe,
    // l'événement se perd, et seul le « dernier appui » du module le garde. Constaté le 05/12/2026 avec le bilan du
    // cercle (le fil s'ouvrait seul) : toutes les notifications touchées app fermée finissaient sur le fil.
    try {
      const last = Notifications.getLastNotificationResponse();
      if (last) onNotificationTap(last, true);
    } catch { /* binaire trop ancien : seul l'écouteur reste */ }

    return () => {
      authListener.subscription.unsubscribe();
      notifListener.current?.remove();
      responseListener.current?.remove();
      linkSub.remove();
      appStateSub.remove();
    };
  }, []);

  if (checkingAuth || !fontsLoaded) return null;
  mark('ecran:' + screen);
  // Ouvre la publication. `from` dit d'où (bouton, carte du profil, fil vide, accueil...) pour le back-office.
  const openPost = (opts?: { duoWith?: string; from?: string }) => {
    track('post_open', { from: opts?.from ?? (opts?.duoWith ? 'duo' : 'button') });
    setPostDuoWith(opts?.duoWith ?? null);
    setPostObjective(null);
    setScreen('post');
  };

  if (screen === 'splash') return <Splash onNext={() => setScreen('onboarding')} />;
  if (screen === 'onboarding') return <Onboarding onNext={() => setScreen('main')} onBack={() => setScreen('splash')} />;
  // Publier par-dessus le fil (FEATURES.postLayer, 17/12/2026) : Main reste monté à la même place, l'écran Publier se
  // pose dessus. « Retour » retrouve le fil tel quel (onglet, profil ouvert, position). Publier repart d'un fil neuf
  // (mainKey), comme avant, pour montrer la séance en haut. Les fenêtres d'accueil attendent, comme avant.
  if (FEATURES.postLayer && (screen === 'main' || screen === 'post')) {
    const posting = screen === 'post';
    return (
      <>
        <Main key={mainKey} onPost={openPost} navIntent={navIntent} onNavIntentHandled={() => setNavIntent(null)} postedAt={postedAt} covered={posting} />
        {!posting && (
          <>
            <WhatsNewModal />
            <CircleWidgetsNews onOpenCircle={() => setNavIntent('circle_tab')} />
            <NewPasswordModal visible={recovery} onClose={() => setRecovery(false)} />
            {!WELCOME_FLOW ? <FindFriendsPrompt /> : QUICK_START ? <QuickStart onChanged={() => setMainKey(k => k + 1)} /> : <WelcomeFlow onChanged={() => setMainKey(k => k + 1)} />}
          </>
        )}
        {posting && (
          <View style={[StyleSheet.absoluteFill, { zIndex: 100, elevation: 100, backgroundColor: '#0a0a0a' }]}>
            <PostScreen
              duoWith={postDuoWith}
              objectiveId={postObjective}
              onBack={() => setScreen('main')}
              onPublish={(next) => { if (next) setNavIntent(next); else setPostedAt(Date.now()); setMainKey(k => k + 1); setScreen('main'); }}
            />
          </View>
        )}
      </>
    );
  }
  if (screen === 'main') return (
    <>
      <Main key={mainKey} onPost={openPost} navIntent={navIntent} onNavIntentHandled={() => setNavIntent(null)} postedAt={postedAt} />
      <WhatsNewModal />
      <CircleWidgetsNews onOpenCircle={() => setNavIntent('circle_tab')} />
      <NewPasswordModal visible={recovery} onClose={() => setRecovery(false)} />
      {/* 1.4 : onboarding express (objectif en une phrase, invitation). L'ancien accueil reste derrière QUICK_START. */}
      {!WELCOME_FLOW ? <FindFriendsPrompt /> : QUICK_START ? <QuickStart onChanged={() => setMainKey(k => k + 1)} /> : <WelcomeFlow onChanged={() => setMainKey(k => k + 1)} />}
    </>
  );
  // Après un objectif atteint, « Nouvel objectif » ouvre la création d'objectif dans Main.
  if (screen === 'post') return <PostScreen duoWith={postDuoWith} objectiveId={postObjective} onBack={() => setScreen('main')} onPublish={(next) => { if (next) setNavIntent(next); else setPostedAt(Date.now()); setScreen('main'); }} />;
  return null;
}
