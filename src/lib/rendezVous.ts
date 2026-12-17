import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { supabase } from './supabase';
import { AUTO_DETECTION } from '../constants';
import { FEATURES } from './features';
import { t, tl, lang } from '../i18n';
import { setWidgetData } from '../../modules/reiz-widget';

// Le rendez-vous (11/12/2026, phase 55). Le serveur apprend l'heure et les jours de chacun (notify-moment) et l'écrit
// dans rdv_profile une fois par jour. L'app ne fait que le montrer, poser la petite question « le matin, le midi, le
// soir » à ceux dont les heures bougent trop, et, sur iPhone, retenir la salle.
//
// CONFIDENTIALITÉ (la salle) : la position de la salle reste UNIQUEMENT sur ce téléphone (AsyncStorage). À l'arrivée
// et au départ, le serveur reçoit seulement « arrivé » ou « reparti » (rdv_arrive), sans lieu ni coordonnées, et
// personne d'autre n'est prévenu. Rien ne démarre sans un toucher sur « Retenir ma salle » et les deux autorisations.

export type Slot = 'morning' | 'noon' | 'evening';
export type RdvProfile = { minutes: number | null; sure: boolean | null; days: number[] | null; slot: Slot | null };
/** ready = la phase 55 est en place (table lisible). profile = null : pas encore calculé (aucun objectif, ou trop tôt). */
export type RdvState = { ready: boolean; profile: RdvProfile | null };

export const SLOTS: Slot[] = ['morning', 'noon', 'evening'];
/** Aperçu au simulateur (__DEV__ seulement) : les écrans avec un faux profil, sans la base. Toujours `false` en publiant. */
const DEV_PREVIEW = __DEV__ && false;
export const GYM_SUPPORTED = Platform.OS === 'ios' && AUTO_DETECTION && FEATURES.rendezVous && FEATURES.rendezVousGym;

export async function loadRdv(): Promise<RdvState> {
  if (!FEATURES.rendezVous) return { ready: false, profile: null };
  if (DEV_PREVIEW) return { ready: true, profile: { minutes: 19 * 60, sure: false, days: [2, 4, 6], slot: null } };
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const uid = session?.user?.id;
    if (!uid) return { ready: false, profile: null };
    const { data, error } = await supabase.from('rdv_profile').select('minutes, sure, days, slot').eq('user_id', uid).maybeSingle();
    if (error) return { ready: false, profile: null }; // phase 55 pas encore appliquée
    const profile = (data as RdvProfile | null) ?? null;
    // Le widget « Ton rendez-vous » (17/12/2026) : l'heure et les jours appris (rien tant que c'est en apprentissage).
    setWidgetData('rdv', profile?.minutes != null && profile.sure !== null ? { minutes: profile.minutes, days: profile.days ?? [] } : null);
    return { ready: true, profile };
  } catch {
    return { ready: false, profile: null };
  }
}

/** Le créneau choisi (null = laisser Reiz deviner). Compte à partir de demain. */
export async function setSlot(slot: Slot | null): Promise<boolean> {
  try {
    const { error } = await supabase.rpc('rdv_set_slot', { p_slot: slot ?? 'auto' });
    return !error;
  } catch {
    return false;
  }
}

// ---------- Ce qu'on affiche ----------

/** « 19 h », « 18 h 45 » ; « 7 pm », « 6:45 pm » ; « 19:00 ». Arrondi à 5 minutes. */
export function clockLabel(minutes: number): string {
  const m = Math.round(minutes / 5) * 5;
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  if (lang() === 'fr') return mm ? `${h} h ${String(mm).padStart(2, '0')}` : `${h} h`;
  if (lang() === 'en') {
    const h12 = h % 12 || 12;
    const ap = h < 12 ? 'am' : 'pm';
    return mm ? `${h12}:${String(mm).padStart(2, '0')} ${ap}` : `${h12} ${ap}`;
  }
  return `${h}:${String(mm).padStart(2, '0')}`;
}

/** « mardi, jeudi et samedi » (1 = lundi). */
export function daysLabel(days: number[]): string {
  const names = tl('days.long');
  const list = [...days].sort((a, b) => a - b).map(d => names[d - 1]).filter(Boolean);
  if (list.length >= 7) return t('days.everyDay');
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} ${t('rendezVous.and')} ${list[list.length - 1]}`;
}

export const slotLabel = (s: Slot) => t(`rendezVous.${s}` as const);

/** La ligne de Réglages : « Vers 19 h » ou « En apprentissage ». */
export function rowValue(p: RdvProfile | null): string {
  return p?.minutes != null && p.sure !== null ? t('rendezVous.rowTime', { time: clockLabel(p.minutes) }) : t('rendezVous.rowLearning');
}

// ---------- La petite question du fil ----------

const SLOT_ASK_KEY = 'reiz.rdv.slotAsk';
const SLOT_ASK_PAUSE_DAYS = 14;

/** La carte « Tu t'entraînes plutôt… » : heures trop variables, aucun créneau choisi, pas écartée depuis 14 jours. */
export async function shouldAskSlot(s: RdvState): Promise<boolean> {
  if (!s.ready || !s.profile || s.profile.sure !== false || s.profile.slot) return false;
  try {
    const last = Number((await AsyncStorage.getItem(SLOT_ASK_KEY)) || 0);
    return Date.now() - last > SLOT_ASK_PAUSE_DAYS * 24 * 3600 * 1000;
  } catch {
    return true;
  }
}
export const pauseSlotAsk = () => AsyncStorage.setItem(SLOT_ASK_KEY, String(Date.now())).catch(() => {});

// ---------- La salle (iPhone) ----------

export const GYM_TASK = 'reiz-rdv-gym';
const GYM_REGION = 'rdv-gym';
const GYM_KEY = 'reiz.rdv.gym';
const GYM_ASK_KEY = 'reiz.rdv.gymAsk';
const GYM_RADIUS = 150; // mètres : en dessous, iOS ne détecte pas fiablement (comme « Je suis à la salle »)
/** La question « Tu es à ta salle là ? » : seulement dans les 45 minutes après un post, une fois par jour, 3 fois au plus. */
const GYM_ASK_WINDOW_MIN = 45;
const GYM_ASK_MAX = 3;

type Gym = { lat: number; lng: number; at: number };

// Tâche système appelée à l'arrivée et au départ, même appli fermée. Définie à l'échelle du module (importé au
// démarrage dans App.tsx), pas dans un composant.
TaskManager.defineTask(GYM_TASK, async ({ data, error }: any) => {
  if (error || !data || data.region?.identifier !== GYM_REGION) return;
  const ev = data.eventType === Location.GeofencingEventType.Enter ? 'enter'
    : data.eventType === Location.GeofencingEventType.Exit ? 'exit' : null;
  if (!ev) return;
  try {
    const { data: { session } } = await supabase.auth.getSession(); // renouvelle le jeton si besoin, même en tâche de fond
    if (!session) return;
    await supabase.rpc('rdv_arrive', { p_event: ev });
  } catch {
    // Réseau absent : tant pis pour cette fois, le rendez-vous appris reste.
  }
});

export async function loadGym(): Promise<Gym | null> {
  try { return JSON.parse((await AsyncStorage.getItem(GYM_KEY)) || 'null'); } catch { return null; }
}

/** La position « Toujours » est-elle donnée ? (sans elle, l'arrivée n'est pas vue quand l'app est fermée) */
export async function hasAlways(): Promise<boolean> {
  try { return (await Location.getBackgroundPermissionsAsync()).status === 'granted'; } catch { return false; }
}

/** Aligne la surveillance du système sur la salle retenue. Appelé au démarrage et après chaque changement. */
export async function syncGym(force = false): Promise<void> {
  if (!GYM_SUPPORTED) return;
  try {
    const gym = await loadGym();
    const started = await Location.hasStartedGeofencingAsync(GYM_TASK);
    if (!gym) { if (started) await Location.stopGeofencingAsync(GYM_TASK); return; }
    if (started && !force) return;
    if (!(await hasAlways())) return;
    await Location.startGeofencingAsync(GYM_TASK, [{
      identifier: GYM_REGION, latitude: gym.lat, longitude: gym.lng, radius: GYM_RADIUS, notifyOnEnter: true, notifyOnExit: true,
    }]);
  } catch {
    // Expo Go et certains appareils ne savent pas surveiller en arrière-plan : on n'échoue pas.
  }
}

export type GymResult = 'ok' | 'need_always' | 'denied' | 'error';

/** Retient l'endroit où l'on est comme salle : position « pendant l'utilisation », puis « Toujours ». */
export async function rememberGymHere(): Promise<GymResult> {
  if (!GYM_SUPPORTED) return 'error';
  try {
    if ((await Location.requestForegroundPermissionsAsync()).status !== 'granted') return 'denied';
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    await AsyncStorage.setItem(GYM_KEY, JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude, at: Date.now() } satisfies Gym));
    await AsyncStorage.setItem(GYM_ASK_KEY, JSON.stringify({ n: GYM_ASK_MAX, day: '' })); // plus de question
    const always = (await Location.requestBackgroundPermissionsAsync().catch(() => null))?.status === 'granted';
    await syncGym(true);
    return always ? 'ok' : 'need_always';
  } catch {
    return 'error';
  }
}

export async function forgetGym(): Promise<void> {
  await AsyncStorage.removeItem(GYM_KEY).catch(() => {});
  await syncGym(true);
}

const today = () => new Date().toLocaleDateString('en-CA');

/** « Tu es à ta salle là ? » : iPhone, rendez-vous en place, aucune salle, un post il y a moins de 45 minutes. */
export async function shouldAskGym(ready: boolean, lastPostAt: string | null): Promise<boolean> {
  if (DEV_PREVIEW) return GYM_SUPPORTED && !(await loadGym());
  if (!GYM_SUPPORTED || !ready || !lastPostAt) return false;
  if (Date.now() - new Date(lastPostAt).getTime() > GYM_ASK_WINDOW_MIN * 60 * 1000) return false;
  if (await loadGym()) return false;
  try {
    const ask = JSON.parse((await AsyncStorage.getItem(GYM_ASK_KEY)) || '{"n":0,"day":""}');
    return ask.n < GYM_ASK_MAX && ask.day !== today();
  } catch {
    return false;
  }
}

/** « Pas ici » (ou carte vue et laissée) : pas avant demain, et 3 fois au plus en tout. */
export async function gymAsked(): Promise<void> {
  try {
    const ask = JSON.parse((await AsyncStorage.getItem(GYM_ASK_KEY)) || '{"n":0,"day":""}');
    await AsyncStorage.setItem(GYM_ASK_KEY, JSON.stringify({ n: (ask.n || 0) + 1, day: today() }));
  } catch {}
}
