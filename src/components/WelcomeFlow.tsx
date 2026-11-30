import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, Image, ImageSourcePropType, ScrollView, Animated, Easing, ActivityIndicator, Alert, Share, Keyboard, KeyboardAvoidingView, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { askCamera } from '../lib/mediaPerms';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase, currentUser } from '../lib/supabase';
import { frError } from '../lib/helpers';
import { uploadImage, signOne, resetSignedCache, MEDIA } from '../lib/storage';
import { registerForPushNotifications } from '../lib/notifications';
import { AUTO_SUPPORTED, isAutoEnabled, setAutoEnabled, addPlaceHere } from '../lib/presence';
import { contactsAvailable, inviteText } from '../lib/contacts';
import { track } from '../lib/track';
import { PendingRequestsCard } from './PendingRequestsCard';
import { WelcomeSuggestions } from './WelcomeSuggestions';
import { APP_STORE_URL, daysLabel, ALL_DAYS, WELCOME_FLOW } from '../constants';
import { CachedImage } from './CachedImage';
import { ContactsScreen } from './ContactsScreen';
import { SportCarousel, SPORTS, Sport } from './SportCarousel';
import { LocationScene } from './LocationScene';
import { TrainingDaysPicker } from './TrainingDays';
import { GlassCard, GlassSurface, ANDROID_BLUR_METHOD } from './GlassSurface';
import { F } from '../styles';
import { t, unitLabel, dirIcon, TKey } from '../i18n';
import { WEEK_CHOICES, weeksLabel, addWeeks, localDay, deadlineLabel, rhythmTarget } from '../lib/goal';
import { knowsGoalColumns } from '../lib/objectives';
import { VISIBILITY, VIS_HINT, chip, chipText } from './CreateObjectiveModal';

// L'accueil d'un compte tout neuf : quelques écrans plein cadre, un seul geste par écran, comme les
// applis sociales qu'on garde. Le but est d'arriver dans le fil avec un profil, un objectif et au moins
// une raison de revenir (notifications, amis), pas avec une application vide.
//   1. Profil     photo + nom (+ une phrase), enregistrés tout de suite
//   2. Objectif   la discipline (carrousel plein écran), puis le premier objectif prérempli, avec ses jours
//   3. Lieu       la détection automatique du lieu d'entraînement (iPhone, build 1.0.1 et plus)
//   4. Notifs     l'explication AVANT la demande du système (sinon la demande tombe sans contexte)
//   5. Amis       retrouver ses contacts (1.1.0) et partager son lien
//   6. Post       la première photo (1.2) : ouvre la publication. Seulement avec un objectif et aucun post.
// Chaque écran vu, fait ou passé est enregistré (lib/track.ts) pour voir dans le back-office où l'on décroche.
// Il s'ouvre UNE SEULE FOIS PAR COMPTE, pour tout compte de moins de 2 jours (e-mail, Apple ou Google).
// Passer un écran ne crée rien.
// Pour revenir à l'ancien accueil (une simple fenêtre « Retrouve tes amis »), mettre WELCOME_FLOW à false.

// « Déjà vu » est retenu PAR COMPTE : un 2e compte créé sur le même téléphone a lui aussi son accueil.
const KEY = 'reiz.welcome.done';
export const seenKey = (userId: string) => `${KEY}.${userId}`;
const EASE = Easing.bezier(0.23, 1, 0.32, 1);
const DAY_MS = 24 * 3600 * 1000;

type StepId = 'profile' | 'objective' | 'place' | 'notifs' | 'friends' | 'post';

// Photos de sportifs (Unsplash, licence libre, voir assets/onboarding/CREDITS.md) pour les écrans d'exemple.
export const PHOTOS = {
  lea: require('../../assets/onboarding/lea.jpg'),
  tom: require('../../assets/onboarding/tom.jpg'),
  sam: require('../../assets/onboarding/sam.jpg'),
  groupe: require('../../assets/onboarding/groupe.jpg'),
  cercle: [
    require('../../assets/onboarding/cercle-1.jpg'),
    require('../../assets/onboarding/cercle-2.jpg'),
    require('../../assets/onboarding/cercle-3.jpg'),
    require('../../assets/onboarding/cercle-4.jpg'),
  ],
};

// Trois profils de pratiquants (Yllan, 04/11/2026) : l'occasionnel qui « y va », le régulier, celui qui a un vrai but.
// Chaque profil prérègle le rythme, l'échéance et les jours ; tout reste modifiable en dessous.
// Les chiffres (séances par semaine, durée) et le nom de l'objectif sont propres à chaque sport (SportCarousel, i18n).
type PaceKey = 'easy' | 'regular' | 'hard';
const PACE_KEYS: PaceKey[] = ['easy', 'regular', 'hard'];
const paceDays = (per: number, sportDays: number[]) => {
  const base = sportDays.length === 7 ? [1, 3, 5] : sportDays;
  if (per <= base.length) return base.slice(0, per);
  // Plus de séances que de jours proposés : on complète avec les jours ouvrés, puis le week-end.
  const out = [...base];
  for (const d of [1, 2, 3, 4, 5, 6, 7]) { if (out.length >= per) break; if (!out.includes(d)) out.push(d); }
  return out.sort((a, b) => a - b);
};
// Nom proposé pour un profil : « Nager 2 fois par semaine »... « Autre » n'a pas de nom tout fait.
const paceTitle = (sp: Sport, key: PaceKey) => (sp.id === 'autre' ? '' : t(`sports.${sp.id}.pace_${key}` as TKey));
const applyPace = (sp: Sport, key: PaceKey, set: { target: (n: number) => void; weeks: (n: number) => void; days: (d: number[]) => void; title: (s: string) => void }) => {
  const pc = sp.paces[key];
  set.target(pc.per); set.weeks(pc.weeks); set.days(paceDays(pc.per, sp.days));
  const title = paceTitle(sp, key);
  if (title) set.title(title);
};

// Discipline choisie, retenue par compte : elle préremplit l'objectif si l'accueil est rouvert.
const sportKey = (userId: string) => `reiz.sport.${userId}`;

/** Compte créé il y a moins de 2 jours, accueil pas encore vu. App.tsx s'en sert aussi pour retarder la demande de notifications. */
export async function welcomePending(user?: { id?: string; created_at?: string } | null): Promise<boolean> {
  if (!WELCOME_FLOW || !user?.id || !user.created_at) return false;
  if (Date.now() - new Date(user.created_at).getTime() > 2 * DAY_MS) return false;
  try { return !(await AsyncStorage.getItem(seenKey(user.id))); } catch { return false; }
}

/** Version automatique, montée une fois dans App.tsx. `onChanged` : quelque chose a été écrit, l'app doit se recharger.
 *  `onPost` : le dernier écran ouvre la publication pour le premier post. */
export function WelcomeFlow({ onChanged }: { onChanged?: () => void }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const user = await currentUser();
      if (!(await welcomePending(user))) return;
      setTimeout(() => { if (alive) setShow(true); }, 500);
    })().catch(() => {});
    return () => { alive = false; };
  }, []);

  return <WelcomeModal visible={show} onClose={(changed) => { setShow(false); if (changed) onChanged?.(); }} />;
}

/** Apparition douce : le contenu monte de quelques points en fondu. Une seule fois, à l'affichage. */
export function Rise({ delay = 0, y = 16, duration = 380, style, children }: { delay?: number; y?: number; duration?: number; style?: any; children: ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration, delay, easing: EASE, useNativeDriver: true }).start();
  }, [v, delay, duration]);
  return (
    <Animated.View style={[{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [y, 0] }) }] }, style]}>
      {children}
    </Animated.View>
  );
}

/** Le cercle : toi au centre (ou un groupe si tu n'as pas encore de photo), autour ton futur cercle. */
export function CircleFaces({ avatar }: { avatar?: string | null }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      {[56, 68, 94, 68, 56].map((size, i) => (
        <View key={i} style={{ width: size, height: size, borderRadius: size / 2, marginHorizontal: -7, zIndex: 3 - Math.abs(i - 2), backgroundColor: ['#1d1d1d', '#262626', '#1d1d1d', '#262626', '#1d1d1d'][i], borderWidth: 3, borderColor: '#0a0a0a', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          {i === 2 && avatar
            ? <CachedImage uri={avatar} style={{ width: size, height: size }} />
            : <Image source={i === 2 ? PHOTOS.groupe : PHOTOS.cercle[i < 2 ? i : i - 1]} style={{ width: size, height: size }} />}
        </View>
      ))}
    </View>
  );
}

function Title({ children }: { children: ReactNode }) {
  return <Text style={{ color: '#fff', fontSize: 34, lineHeight: 38, fontFamily: F.black, letterSpacing: -1.1, textAlign: 'center' }}>{children}</Text>;
}
function Sub({ children }: { children: ReactNode }) {
  return <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 16, lineHeight: 24, fontFamily: F.regular, textAlign: 'center', marginTop: 12, paddingHorizontal: 6 }}>{children}</Text>;
}
function Label({ children }: { children: ReactNode }) {
  return <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, fontFamily: F.bold, letterSpacing: 1.5, marginBottom: 8 }}>{children}</Text>;
}

const hintStyle = { color: 'rgba(255,255,255,0.5)', fontSize: 13, lineHeight: 19, fontFamily: F.regular, textAlign: 'center' as const, marginTop: 8, paddingHorizontal: 8 };
const inputStyle = {
  backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  paddingHorizontal: 16, paddingVertical: 15, color: '#fff', fontSize: 17, fontFamily: F.semibold,
} as const;

function Primary({ label, icon, iconRight, onPress, disabled, busy }: { label: string; icon?: any; iconRight?: boolean; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  const fg = disabled ? 'rgba(255,255,255,0.35)' : '#000';
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled || busy} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={label}
      style={{ backgroundColor: disabled ? 'rgba(255,255,255,0.14)' : '#fff', borderRadius: 16, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
      {busy ? <ActivityIndicator color="#000" /> : (
        <>
          {!!icon && !iconRight && <Ionicons name={icon} size={20} color={fg} />}
          <Text style={{ color: fg, fontSize: 17, fontFamily: F.extrabold }}>{label}</Text>
          {!!icon && iconRight && <Ionicons name={dirIcon(icon)} size={20} color={fg} />}
        </>
      )}
    </TouchableOpacity>
  );
}

function Secondary({ label, icon, onPress, quiet }: { label: string; icon?: any; onPress: () => void; quiet?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={label}
      style={quiet
        ? { paddingVertical: 14, alignItems: 'center' }
        : { borderRadius: 16, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', marginTop: 10 }}>
      {!!icon && <Ionicons name={icon} size={19} color="#fff" />}
      <Text style={{ color: quiet ? 'rgba(255,255,255,0.6)' : '#fff', fontSize: quiet ? 15 : 16, fontFamily: quiet ? F.semibold : F.bold }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Foot({ children }: { children: ReactNode }) {
  return (
    // Le cadenas est DANS le texte : sur deux lignes, il reste collé au début de la phrase.
    <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12.5, lineHeight: 18, fontFamily: F.regular, textAlign: 'center', marginTop: 6, paddingHorizontal: 8 }}>
      <Ionicons name="lock-closed" size={12} color="rgba(255,255,255,0.4)" />{'  '}{children}
    </Text>
  );
}

function MockNotif({ photo, title, body, when }: { photo: ImageSourcePropType; title: string; body: string; when: string }) {
  return (
    <GlassCard radius={22}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: 'rgba(255,255,255,0.05)' }}>
        <Image source={photo} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.1)' }} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text numberOfLines={1} style={{ color: '#fff', fontSize: 14.5, fontFamily: F.bold, flexShrink: 1 }}>{title}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12, fontFamily: F.regular }}>{when}</Text>
          </View>
          <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13.5, fontFamily: F.regular, marginTop: 2 }}>{body}</Text>
        </View>
      </View>
    </GlassCard>
  );
}

/**
 * Le parcours lui-même. `preview` = aperçu : tous les écrans, rien n'est enregistré, aucune autorisation demandée.
 */
/** `only: 'objective'` : seulement le sport, les trois profils et le premier post. Pour un compte déjà ancien qui n'a
 *  pas encore d'objectif (17 sur 56 le 04/11/2026) : la carte du fil, l'onglet Objectifs et une ouverture automatique
 *  l'amènent ici au lieu du formulaire complet. */
export function WelcomeModal({ visible, preview, only, onClose }: { visible: boolean; preview?: boolean; only?: 'objective'; onClose: (changed: boolean) => void }) {
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  // Écran profil : la photo occupe le haut de l'écran, bord à bord, comme l'onglet Profil.
  const heroH = Math.round(Math.min(winH * 0.56, 500));
  const [steps, setSteps] = useState<StepId[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [contacts, setContacts] = useState(false);
  const wrote = useRef(false);
  const initial = useRef({ name: '', bio: '' });
  // L'objectif montré sur l'écran du premier post (« 🏃 Courir ») : celui qui existait, ou celui créé à l'étape 2.
  // Gardé aussi dans une ref : go() doit le savoir juste après la création, avant le rendu suivant.
  const [objLabel, setObjLabel] = useState('');
  const objRef = useRef('');

  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // Étape objectif en deux temps : la discipline (carrousel), puis le réglage de l'objectif.
  const [phase, setPhase] = useState<'pick' | 'details'>('pick');
  const [sportIdx, setSportIdx] = useState<number | null>(null);
  const [startIdx, setStartIdx] = useState(0);
  const [objTitle, setObjTitle] = useState('');
  const [target, setTarget] = useState(0);
  const [days, setDays] = useState<number[]>(ALL_DAYS);
  const [editDays, setEditDays] = useState(false);
  // Même réglage que « Nouvel objectif » dans l'app (demande de Yllan, 01/11/2026) : un rythme par semaine avec une
  // échéance pour les séances, un record (km) avec échéance facultative, et qui le voit.
  const [weeks, setWeeks] = useState<number | null>(8);
  const [visibility, setVisibility] = useState('friends');
  // Premier post, publié depuis l'accueil (04/11/2026) : une photo, une légende facultative, rien d'autre.
  const [postUri, setPostUri] = useState<string | null>(null);
  const [postCaption, setPostCaption] = useState('');
  const [posting, setPosting] = useState(false);
  // L'objectif créé ici (ou le dernier existant) : le premier post lui est rattaché.
  const objIdRef = useRef<{ id: string; title: string; rhythm: boolean; target: number } | null>(null);

  // À l'ouverture : qui je suis, ce qui est déjà fait, ce que le téléphone a déjà accepté. On ne montre
  // que les écrans utiles (pas de 2e objectif si un existe déjà, pas de demande de notifications refusée).
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setSteps(null); setIdx(0); setSportIdx(null); setPhase('pick'); wrote.current = false;
    (async () => {
      const user = await currentUser();
      if (!user) return;
      const [row, objs, posts, perm, autoOn] = await Promise.all([
        supabase.from('users').select('full_name, username, bio, avatar_url').eq('id', user.id).maybeSingle(),
        supabase.from('objectives').select(`id, emoji, title, target_value${knowsGoalColumns() ? ', per_week' : ''}`, { count: 'exact' }).eq('user_id', user.id).order('created_at', { ascending: false }).limit(1),
        supabase.from('updates').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        Notifications.getPermissionsAsync().catch(() => null),
        AUTO_SUPPORTED ? isAutoEnabled().catch(() => false) : Promise.resolve(true),
      ]);
      if (!alive) return;
      const p: any = row.data || {};
      const lastObj: any = objs.data?.[0];
      objRef.current = lastObj ? `${lastObj.emoji || ''} ${lastObj.title}`.trim() : '';
      objIdRef.current = lastObj ? { id: lastObj.id, title: lastObj.title, rhythm: !!lastObj.per_week, target: lastObj.target_value || 0 } : null;
      setObjLabel(objRef.current);
      initial.current = { name: p.full_name || '', bio: p.bio || '' };
      // « Athlète » = nom de secours d'un compte Apple ou Google sans prénom (voir ensureProfile) : on laisse le champ vide.
      const placeholder = !p.full_name || p.full_name === 'Athlète';
      const savedSport = await AsyncStorage.getItem(sportKey(user.id)).catch(() => null);
      setStartIdx(Math.max(0, SPORTS.findIndex(x => x.id === savedSport)));
      setUserId(user.id); setUsername(p.username ?? null); setName(placeholder ? '' : p.full_name); setBio(p.bio || '');
      // Photo d'origine (déjà allégée à l'envoi) : la version agrandie par Supabase est refusée quand son quota est
      // épuisé, et l'écran restait noir (25/10/2026).
      setAvatar(p.avatar_url ? await signOne(p.avatar_url).catch(() => null) : null);
      const list: StepId[] = only ? [] : ['profile'];
      if (preview || only || !objs.count) list.push('objective');
      if (!only) {
        // 1.3 : les amis juste après l'objectif (c'est ce qui fait rester), puis les notifications.
        // Pas d'écran « lieu » si la détection est rangée (FEATURES.autoPresence), déjà active ou impossible.
        list.push('friends');
        if (AUTO_SUPPORTED && (preview || !autoOn)) list.push('place');
        if (preview || perm?.status === 'undetermined') list.push('notifs');
      }
      // Le premier post, seulement pour qui n'a encore rien posté (l'écran est sauté sans objectif, voir go()).
      if (preview || !posts.count) list.push('post');
      if (alive) setSteps(list);
    })().catch(() => { if (alive) setSteps(['profile', 'friends']); });
    return () => { alive = false; };
  }, [visible, preview, only]);

  const step: StepId | null = steps ? steps[idx] : null;

  const finish = useCallback(async (via: 'end' | 'skip_all' | 'post' = 'end') => {
    if (!preview) track('welcome_end', { step, via }, 'welcome');
    if (!preview && userId && !only) await AsyncStorage.setItem(seenKey(userId), '1').catch(() => {});
    onClose(wrote.current);
  }, [preview, onClose, userId, step, only]);

  // Chaque écran vu, pour le back-office (pas en aperçu depuis les Réglages).
  useEffect(() => {
    if (visible && !preview && step) track('welcome_step', { step, index: idx, action: 'view' }, 'welcome');
  }, [visible, preview, step, idx]);

  /** `action` : l'écran quitté a été fait (« done »), passé (« skip ») ou simplement franchi (« next »). */
  const go = (to: number, action?: 'done' | 'skip' | 'next') => {
    if (!steps) return;
    Keyboard.dismiss();
    if (action && step && !preview) track('welcome_step', { step, index: idx, action }, 'welcome');
    // Pas d'objectif (« Je choisirai plus tard ») : rien à poster, l'accueil s'arrête avant l'écran du premier post.
    const skipPost = steps[to] === 'post' && !preview && !objRef.current;
    if (to >= steps.length || skipPost) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); finish(); return; }
    Haptics.selectionAsync().catch(() => {});
    setPhase('pick');
    setIdx(Math.max(0, to));
  };

  // Retour : depuis le réglage de l'objectif, on revient d'abord au carrousel.
  const back = () => (step === 'objective' && phase === 'details' ? setPhase('pick') : go(idx - 1));

  // ---- Profil ----
  const pickAvatar = () => {
    const done = (uri: string) => { setAvatar(uri); if (!preview) uploadAvatar(uri); };
    Alert.alert(t('welcome.avatarTitle'), t('welcome.chooseOption'), [
      {
        text: t('common.takePhoto'),
        onPress: async () => {
          if (!(await askCamera())) return;
          const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: MEDIA.pickQuality, allowsEditing: true, aspect: [1, 1] });
          if (!r.canceled) done(r.assets[0].uri);
        },
      },
      {
        text: t('common.pickFromLibrary'),
        onPress: async () => {
          const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: MEDIA.pickQuality, allowsEditing: true, aspect: [1, 1] });
          if (!r.canceled) done(r.assets[0].uri);
        },
      },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };

  const uploadAvatar = async (uri: string) => {
    if (!userId) return;
    setUploading(true);
    // Comme dans le profil : on enregistre le chemin (le bucket est privé), pas une URL.
    const { path, error } = await uploadImage(`avatars/${userId}.jpg`, uri, true);
    if (error || !path) { setUploading(false); Alert.alert(t('common.error'), t('welcome.photoFailed')); return; }
    await supabase.from('users').update({ avatar_url: path }).eq('id', userId);
    resetSignedCache();
    wrote.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setUploading(false);
  };

  const saveProfile = async (): Promise<boolean> => {
    if (preview) return true;
    const patch: Record<string, string> = {};
    const n = name.trim(); if (n && n !== initial.current.name) patch.full_name = n;
    const b = bio.trim(); if (b && b !== initial.current.bio) patch.bio = b;
    if (!Object.keys(patch).length || !userId) return true;
    const { error } = await supabase.from('users').update(patch).eq('id', userId);
    if (error) { Alert.alert(t('common.error'), frError(error)); return false; }
    wrote.current = true;
    // Pseudo de secours (« athlete », « user1234 »...) : on le refait d'après le prénom, il sert au lien d'invitation.
    if (patch.full_name && username && /^(athlete|user)\d*$/.test(username)) {
      const first = patch.full_name.split(' ')[0];
      const base = first.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      if (base) {
        let candidate = base;
        for (let attempt = 0; attempt < 5; attempt++) {
          const r = await supabase.from('users').update({ username: candidate }).eq('id', userId);
          if (!r.error) { setUsername(candidate); break; }
          if (r.error.code !== '23505') break;
          candidate = `${base}${Math.floor(1000 + Math.random() * 9000)}`;
        }
      }
    }
    initial.current = { name: patch.full_name ?? initial.current.name, bio: patch.bio ?? initial.current.bio };
    return true;
  };

  // ---- Objectif ----
  const pickSport = (sp: Sport, i: number) => {
    setSportIdx(i); setStartIdx(i);
    // Le profil « Régulier » du sport prérègle tout (nom, séances par semaine, durée, jours).
    setObjTitle(sp.title); setEditDays(false); setVisibility('friends');
    if (sp.unit === 'séances') applyPace(sp, 'regular', { target: setTarget, weeks: setWeeks, days: setDays, title: setObjTitle });
    else { setTarget(sp.target); setDays(sp.days); setWeeks(8); }
    setPhase('details');
    if (!preview && userId) {
      AsyncStorage.setItem(sportKey(userId), sp.id).catch(() => {});
      // Le sport va aussi dans le profil : il s'affiche sous le nom et sert à la recherche par sport (onglet Amis).
      supabase.from('users').update({ sport: sp.id }).eq('id', userId).then(() => { wrote.current = true; });
    }
  };

  const createObjective = async (): Promise<boolean> => {
    if (sportIdx == null) return true;
    const title = objTitle.trim();
    if (!title) { Alert.alert(t('welcome.objNameTitle'), t('welcome.objNameText')); return false; }
    if (days.length === 0) { Alert.alert(t('welcome.daysTitle'), t('welcome.daysText')); return false; }
    // Montré sur l'écran du premier post, aperçu compris.
    const label = `${SPORTS[sportIdx].emoji} ${title}`;
    if (preview) { objRef.current = label; setObjLabel(label); return true; }
    if (!userId) return false;
    const sp = SPORTS[sportIdx];
    const rhythm = knowsGoalColumns() && sp.unit === 'séances';
    const today = localDay();
    const deadline = weeks ? addWeeks(today, weeks) : null;
    if (rhythm && !deadline) { Alert.alert(t('goal.deadline'), t('goal.deadlineNeeded')); return false; }
    const row: Record<string, unknown> = {
      user_id: userId, title, emoji: sp.emoji, unit: sp.unit, visibility, duration_days: null, current_value: 0,
      // Rythme : la cible est le total de séances sur la période (comme dans « Nouvel objectif »).
      target_value: rhythm && deadline ? rhythmTarget(target, today, deadline) : target,
    };
    if (knowsGoalColumns()) { row.starts_at = today; row.deadline = deadline; if (rhythm) row.per_week = target; }
    const trainingDays = days.length === 7 ? null : days;
    let { data, error } = await supabase.from('objectives').insert(trainingDays ? { ...row, training_days: trainingDays } : row).select('id').single();
    // Avant la phase 12, la colonne des jours n'existe pas : on crée l'objectif sans.
    if (error && trainingDays && /training_days/i.test(error.message || '')) ({ data, error } = await supabase.from('objectives').insert(row).select('id').single());
    if (error) { Alert.alert(t('common.error'), frError(error)); return false; }
    wrote.current = true;
    objRef.current = label;
    objIdRef.current = data ? { id: data.id, title, rhythm, target: Number(row.target_value) } : null;
    setObjLabel(label);
    return true;
  };

  const onContinue = async () => {
    if (busy || !step) return;
    if (step === 'profile') {
      if (!name.trim()) { Alert.alert(t('welcome.nameTitle'), t('welcome.nameText')); return; }
      setBusy(true); const ok = await saveProfile(); setBusy(false); if (!ok) return;
    } else if (step === 'objective') {
      setBusy(true); const ok = await createObjective(); setBusy(false); if (!ok) return;
    }
    go(idx + 1, 'done');
  };

  // ---- Lieu d'entraînement ----
  // « Activer » donne les autorisations maintenant (l'écran explique pourquoi) : la salle s'ajoutera depuis le fil,
  // une fois sur place. « J'y suis » enregistre en plus l'endroit où l'on se trouve.
  const enablePlace = async (here: boolean) => {
    if (preview) { go(idx + 1, 'done'); return; }
    const finishPlace = async (label?: string) => {
      setBusy(true);
      try {
        if (label !== undefined) await addPlaceHere(label);
        const r = await setAutoEnabled(true);
        setBusy(false);
        if (r !== 'ok') {
          Alert.alert(t('welcome.locDeniedTitle'), t('welcome.locDeniedText'));
        } else {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      } catch (e: any) {
        setBusy(false);
        Alert.alert(
          e?.message === 'denied' ? t('welcome.locDeniedTitle') : t('welcome.noPositionTitle'),
          e?.message === 'denied' ? t('welcome.locDeniedText') : t('welcome.noPositionText'),
        );
      }
      go(idx + 1, 'done');
    };
    if (!here) { finishPlace(); return; }
    Alert.prompt(t('welcome.gymNameTitle'), t('welcome.gymNameText'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.save'), onPress: (v?: string) => finishPlace((v || '').trim() || t('welcome.myGym')) },
    ], 'plain-text', t('welcome.myGym'));
  };

  const enablePush = async () => {
    setBusy(true);
    if (!preview && userId) await registerForPushNotifications(userId).catch(() => {});
    setBusy(false);
    go(idx + 1, 'done');
  };

  const share = async () => {
    Haptics.selectionAsync().catch(() => {});
    try { await Share.share({ message: inviteText(username) }); } catch {}
  };

  // ---- Premier post ----
  const pickPostPhoto = () => {
    Alert.alert(t('welcome.postAddPhoto'), t('welcome.chooseOption'), [
      {
        text: t('common.takePhoto'),
        onPress: async () => {
          if (!(await askCamera())) return;
          const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
          if (!r.canceled) setPostUri(r.assets[0].uri);
        },
      },
      {
        text: t('common.pickFromLibrary'),
        onPress: async () => {
          const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
          if (!r.canceled) setPostUri(r.assets[0].uri);
        },
      },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };

  // Publie le premier post sur l'objectif qui vient d'être créé. Un rythme : ce post compte comme la 1re séance
  // (jauge à 1 sur N, le sentiment d'avoir commencé). Un record (km) : point de départ, la valeur ne bouge pas.
  const publishFirst = async () => {
    if (!postUri) { pickPostPhoto(); return; }
    Haptics.selectionAsync().catch(() => {});
    if (preview) { await finish('post'); return; }
    const obj = objIdRef.current;
    if (!userId || !obj) { await finish('post'); return; }
    setPosting(true);
    const { path, error: upErr } = await uploadImage(`${userId}/${Date.now()}.jpg`, postUri);
    if (upErr || !path) { setPosting(false); Alert.alert(t('post.uploadFailed'), frError(upErr)); return; }
    const first = obj.rhythm && obj.target > 0;
    const { error } = await supabase.from('updates').insert({
      user_id: userId, objective_id: obj.id,
      caption: postCaption.trim() || obj.title,
      progress_value: first ? Math.min(100, Math.round((1 / obj.target) * 1000000) / 10000) : 0,
      photo_url: path, with_user_ids: [],
    });
    if (!error && first) await supabase.from('objectives').update({ current_value: 1 }).eq('id', obj.id);
    setPosting(false);
    if (error) { Alert.alert(t('common.error'), frError(error)); return; }
    wrote.current = true;
    track('post_published', { first: true, from: 'welcome' });
    track('first_session', { from: 'welcome' }, 'onboarding');
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    await finish('post');
  };

  // ---- Rendu ----
  const total = steps?.length ?? 4;
  const sp = sportIdx != null ? SPORTS[sportIdx] : null;
  const rhythm = !!sp && knowsGoalColumns() && sp.unit === 'séances';
  const today = localDay();
  const deadline = weeks ? addWeeks(today, weeks) : null;
  // Écrans bord à bord (photo jusqu'en haut, barre de progression par-dessus) : profil et carrousel des disciplines.
  const bleed = step === 'profile' || step === 'place' || (step === 'objective' && phase === 'pick');
  const showContacts = contactsAvailable();

  let primary: ReactNode = null;
  let below: ReactNode = null;
  let foot = '';
  if (step === 'profile') {
    primary = <Primary label={t('common.continue')} icon="arrow-forward" iconRight onPress={onContinue} busy={busy} disabled={uploading || !name.trim()} />;
    foot = t('welcome.footProfile');
  } else if (step === 'objective') {
    primary = <Primary label={t('welcome.createObjective')} icon="flag" onPress={onContinue} busy={busy} disabled={!sp || !objTitle.trim()} />;
    below = <Secondary quiet label={t('welcome.chooseLater')} onPress={() => go(idx + 1, 'skip')} />;
    foot = t('welcome.footObjective');
  } else if (step === 'place') {
    primary = <Primary label={t('welcome.enableDetection')} icon="location" onPress={() => enablePlace(false)} busy={busy} />;
    below = (
      <>
        <Secondary label={t('welcome.atMyGym')} icon="locate-outline" onPress={() => enablePlace(true)} />
        <Secondary quiet label={t('common.later')} onPress={() => go(idx + 1, 'skip')} />
      </>
    );
    foot = t('welcome.footPlace');
  } else if (step === 'notifs') {
    primary = <Primary label={t('welcome.enableNotifs')} icon="notifications" onPress={enablePush} busy={busy} />;
    below = <Secondary quiet label={t('common.later')} onPress={() => go(idx + 1, 'skip')} />;
    foot = t('welcome.footNotifs');
  } else if (step === 'friends') {
    primary = showContacts
      ? <Primary label={t('welcome.findFriends')} icon="people" onPress={() => setContacts(true)} />
      : <Primary label={t('welcome.inviteFriends')} icon="share-outline" onPress={share} />;
    below = (
      <>
        {showContacts && <Secondary label={t('welcome.shareLink')} icon="share-outline" onPress={share} />}
        {/* Écran suivant = le premier post : « Continuer » ; sinon on entre dans l'app. */}
        <Secondary quiet label={(steps?.[idx + 1] === 'post' && (preview || objLabel)) || steps?.[idx + 1] === 'notifs' || steps?.[idx + 1] === 'place' ? t('common.continue') : t('welcome.enterReiz')} onPress={() => go(idx + 1, 'next')} />
      </>
    );
    foot = showContacts ? t('welcome.footContacts') : t('welcome.footShare');
  } else if (step === 'post') {
    // Le post part d'ici, sans passer par l'écran de publication complet. Sans photo, le bouton ouvre le choix.
    primary = <Primary label={postUri ? t('welcome.postCta') : t('welcome.postAddPhoto')} icon={postUri ? 'paper-plane' : 'camera'} onPress={publishFirst} busy={posting} />;
    below = <Secondary quiet label={t('common.later')} onPress={() => { Haptics.selectionAsync().catch(() => {}); finish(); }} />;
    foot = t('welcome.footPost');
  }


  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => (idx > 0 || phase === 'details' ? back() : undefined)}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#0a0a0a' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* « Ton premier objectif » se règle par-dessus la photo de la discipline choisie, en transparence. */}
        {step === 'objective' && phase === 'details' && sp && <SportBackdrop key={sp.id} photo={sp.photo} />}
        <View style={{ flex: 1, paddingTop: bleed ? 0 : insets.top + 8 }}>
          {/* Barre du haut : retour, progression, passer. Sur l'écran profil, elle flotte par-dessus la photo. */}
          <View style={[{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12, height: 40 }, bleed && { position: 'absolute', top: insets.top + 8, left: 0, right: 0, zIndex: 5 }]}>
            <TouchableOpacity onPress={back} disabled={idx === 0 && phase !== 'details'} hitSlop={10} accessibilityLabel={t('common.back')} style={{ width: 28, opacity: idx === 0 && phase !== 'details' ? 0 : 1 }}>
              <Ionicons name={dirIcon('chevron-back')} size={24} color="#fff" />
            </TouchableOpacity>
            <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
              {Array.from({ length: total }).map((_, i) => (
                <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= idx ? '#fff' : 'rgba(255,255,255,0.18)' }} />
              ))}
            </View>
            <TouchableOpacity onPress={() => finish('skip_all')} hitSlop={10} accessibilityLabel={t('welcome.skipAll')} style={{ minWidth: 28, alignItems: 'flex-end' }}>
              <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 14, fontFamily: F.semibold }}>{t('welcome.skip')}</Text>
            </TouchableOpacity>
          </View>

          {!step ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>
          ) : step === 'objective' && phase === 'pick' ? (
            <SportCarousel initialIndex={startIdx} bottomInset={insets.bottom} onContinue={pickSport} onSkip={() => go(idx + 1, 'skip')} />
          ) : (
            <>
              <ScrollView key={step} style={{ flex: 1 }} contentContainerStyle={step === 'profile' || step === 'place' ? { flexGrow: 1, paddingBottom: 24 } : { flexGrow: 1, paddingHorizontal: 24, paddingTop: 20, paddingBottom: 24, justifyContent: 'center' }}
                keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
                {step === 'profile' && (
                  <>
                    {/* La photo prend tout le haut de l'écran, comme l'onglet Profil. Toucher la photo la change. */}
                    <TouchableOpacity onPress={pickAvatar} activeOpacity={0.9} style={{ height: heroH }} accessibilityRole="button" accessibilityLabel={t('welcome.pickAvatar')}>
                      {avatar
                        ? <CachedImage uri={avatar} style={StyleSheet.absoluteFill} />
                        : <LinearGradient colors={['#3a3a3a', '#141414']} style={StyleSheet.absoluteFill} />}
                      <LinearGradient pointerEvents="none" colors={['rgba(10,10,10,0.7)', 'rgba(10,10,10,0)']} locations={[0, 0.28]} style={StyleSheet.absoluteFill} />
                      <LinearGradient pointerEvents="none" colors={['rgba(10,10,10,0)', 'rgba(10,10,10,0.55)', '#0a0a0a']} locations={[0.38, 0.72, 1]} style={StyleSheet.absoluteFill} />
                      {!avatar && (
                        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: heroH * 0.26, alignItems: 'center' }}>
                          <Ionicons name="person" size={76} color="rgba(255,255,255,0.28)" />
                          <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 15, fontFamily: F.semibold, marginTop: 10 }}>{t('welcome.tapToAddPhoto')}</Text>
                        </View>
                      )}
                      {uploading && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color="#fff" /></View>}
                      <View pointerEvents="none" style={{ position: 'absolute', right: 16, top: insets.top + 8 + 40 + 12 }}>
                        <GlassSurface radius={22} variant="clear" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                          <Ionicons name="camera-outline" size={21} color="#fff" />
                        </GlassSurface>
                      </View>
                      <Rise style={{ position: 'absolute', left: 24, right: 24, bottom: 0 }}>
                        <Title>{t('welcome.profileTitle')}</Title>
                        <Sub>{t('welcome.profileSub')}</Sub>
                      </Rise>
                    </TouchableOpacity>
                    <Rise delay={120} style={{ marginTop: 24, paddingHorizontal: 24 }}>
                      <Label>{t('welcome.nameLabel')}</Label>
                      <TextInput style={inputStyle} value={name} onChangeText={setName} placeholder={t('welcome.namePlaceholder')} placeholderTextColor="rgba(255,255,255,0.3)" autoCapitalize="words" maxLength={40} returnKeyType="next" />
                      <View style={{ height: 16 }} />
                      <Label>{t('welcome.bioLabel')}</Label>
                      <TextInput style={inputStyle} value={bio} onChangeText={setBio} placeholder={t('welcome.bioPlaceholder')} placeholderTextColor="rgba(255,255,255,0.3)" maxLength={150} returnKeyType="done" />
                    </Rise>
                  </>
                )}

                {step === 'objective' && sp && (
                  <>
                    <Rise style={{ alignItems: 'center' }}>
                      {/* La discipline choisie, en pastille de verre : la toucher ramène au carrousel. */}
                      <TouchableOpacity onPress={() => { Haptics.selectionAsync().catch(() => {}); setPhase('pick'); }} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={t('welcome.disciplineA11y', { name: sp.name })}>
                        <GlassSurface radius={22} variant="clear" tintColor="rgba(255,255,255,0.08)" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 6, paddingRight: 14, height: 44, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
                          <Image source={sp.photo} style={{ width: 32, height: 32, borderRadius: 16 }} />
                          <Text style={{ color: '#fff', fontSize: 15, fontFamily: F.bold }}>{sp.name}</Text>
                          <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 14, fontFamily: F.semibold }}>{t('post.change')}</Text>
                        </GlassSurface>
                      </TouchableOpacity>
                    </Rise>
                    <Rise delay={60} style={{ marginTop: 20 }}>
                      <Title>{t('welcome.objTitle')}</Title>
                      <Sub>{t('welcome.objSub')}</Sub>
                    </Rise>
                    <Rise delay={120} style={{ marginTop: 24 }}>
                      <Label>{t('welcome.objNameLabel')}</Label>
                      <TextInput style={inputStyle} value={objTitle} onChangeText={setObjTitle} placeholder={sp.id === 'autre' ? t('welcome.objOtherPlaceholder') : sp.title} placeholderTextColor="rgba(255,255,255,0.3)" autoCapitalize="sentences" maxLength={80} returnKeyType="done" />
                      <View style={{ height: 16 }} />
                      {rhythm && (
                        <>
                          <Label>{t('welcome.paceLabel')}</Label>
                          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                            {PACE_KEYS.map(key => {
                              const pc = sp.paces[key];
                              const on = target === pc.per && weeks === pc.weeks;
                              return (
                                <TouchableOpacity key={key} onPress={() => { Haptics.selectionAsync().catch(() => {}); applyPace(sp, key, { target: setTarget, weeks: setWeeks, days: setDays, title: setObjTitle }); setEditDays(false); }} activeOpacity={0.85} accessibilityState={{ selected: on }} style={[chip(on), { flex: 1, alignItems: 'center', paddingHorizontal: 6 }]}>
                                  <Text style={chipText(on)} numberOfLines={1} maxFontSizeMultiplier={1.2}>{t(`welcome.pace_${key}`)}</Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                          <Text style={hintStyle}>{(() => { const key = PACE_KEYS.find(k => sp.paces[k].per === target && sp.paces[k].weeks === weeks); return key ? t(`welcome.paceHint_${key}`) : t('welcome.paceHintCustom'); })()}</Text>
                          <View style={{ height: 16 }} />
                        </>
                      )}
                      <Label>{rhythm ? t('goal.perWeek') : t('welcome.goalLabel')}</Label>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', ...inputStyle, paddingVertical: 8 }}>
                        <Stepper icon="remove" label={t('common.less')} disabled={target <= sp.step} onPress={() => { Haptics.selectionAsync().catch(() => {}); setTarget(t => Math.max(sp.step, t - sp.step)); }} />
                        <Text style={{ color: '#fff', fontSize: 20, fontFamily: F.extrabold }}>{rhythm ? t('goal.perWeekValue', { n: target }) : `${target} ${unitLabel(sp.unit)}`}</Text>
                        <Stepper icon="add" label={t('common.more')} disabled={rhythm && target >= 7} onPress={() => { Haptics.selectionAsync().catch(() => {}); setTarget(t => rhythm ? Math.min(7, t + 1) : t + sp.step); }} />
                      </View>
                      {/* Ce nombre est le BUT de l'objectif : la barre de progression va de 0 à ce nombre. */}
                      <Text style={hintStyle}>
                        {rhythm && deadline
                          ? t('goal.rhythmTotal', { per: target, weeks, total: rhythmTarget(target, today, deadline) })
                          : sp.unit === 'séances'
                          ? t('welcome.goalSessions', { n: target })
                          : t('welcome.goalUnit', { n: target, unit: unitLabel(sp.unit) })}
                      </Text>
                      {knowsGoalColumns() && (
                        <>
                          <View style={{ height: 16 }} />
                          <Label>{t('goal.deadline')}</Label>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                            {WEEK_CHOICES.map(w => {
                              const on = weeks === w;
                              return (
                                <TouchableOpacity key={w} onPress={() => { Haptics.selectionAsync().catch(() => {}); setWeeks(w); }} activeOpacity={0.85} accessibilityState={{ selected: on }} style={chip(on)}>
                                  <Text style={chipText(on)} maxFontSizeMultiplier={1.3}>{weeksLabel(w)}</Text>
                                </TouchableOpacity>
                              );
                            })}
                            {!rhythm && (
                              <TouchableOpacity onPress={() => { Haptics.selectionAsync().catch(() => {}); setWeeks(null); }} activeOpacity={0.85} accessibilityState={{ selected: weeks === null }} style={chip(weeks === null)}>
                                <Text style={chipText(weeks === null)} maxFontSizeMultiplier={1.3}>{t('goal.noDeadline')}</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                          <Text style={hintStyle}>
                            {deadline ? `${t('goal.until', { date: deadlineLabel(deadline) })}\n` : ''}
                            {rhythm ? t('goal.deadlineHint') : t('goal.deadlineRecordHint')}
                          </Text>
                        </>
                      )}
                      <View style={{ height: 16 }} />
                      <Label>{t('welcome.daysLabel')}</Label>
                      <TouchableOpacity onPress={() => { Haptics.selectionAsync().catch(() => {}); setEditDays(v => !v); }} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={t('welcome.pickDays')}
                        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', ...inputStyle, paddingVertical: 15 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
                          <Ionicons name="calendar-outline" size={20} color="rgba(255,255,255,0.7)" />
                          <Text numberOfLines={1} style={{ color: '#fff', fontSize: 16, fontFamily: F.semibold, flexShrink: 1 }}>{days.length === 0 ? t('welcome.pickDaysEmpty') : daysLabel(days).replace(/^./, c => c.toUpperCase())}</Text>
                        </View>
                        <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 14, fontFamily: F.semibold }}>{editDays ? t('common.ok') : t('common.edit')}</Text>
                      </TouchableOpacity>
                      {editDays && <View style={{ marginTop: 14 }}><TrainingDaysPicker value={days} onChange={setDays} /></View>}
                      <View style={{ height: 16 }} />
                      <Label>{t('objective.whoSees')}</Label>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                        {VISIBILITY.map(v => {
                          const on = visibility === v.key;
                          return (
                            <TouchableOpacity key={v.key} onPress={() => { Haptics.selectionAsync().catch(() => {}); setVisibility(v.key); }} activeOpacity={0.85} accessibilityState={{ selected: on }} style={chip(on)}>
                              <Text style={chipText(on)} maxFontSizeMultiplier={1.3}>{v.label}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <Text style={hintStyle}>{VIS_HINT[visibility]}</Text>
                    </Rise>
                  </>
                )}

                {step === 'place' && (
                  <>
                    {/* Le plan prend tout le haut de l'écran, bord à bord, comme la photo de l'écran profil. */}
                    <View style={{ height: heroH }}>
                      <LocationScene width={winW} height={heroH} fullBleed cardTop={insets.top + 8 + 40 + 12} avatar={avatar} circle={[PHOTOS.lea, PHOTOS.tom, PHOTOS.sam]} />
                      <LinearGradient pointerEvents="none" colors={['rgba(10,10,10,0.75)', 'rgba(10,10,10,0)']} locations={[0, 0.3]} style={StyleSheet.absoluteFill} />
                      <LinearGradient pointerEvents="none" colors={['rgba(10,10,10,0)', 'rgba(10,10,10,0.6)', '#0a0a0a']} locations={[0.62, 0.82, 1]} style={StyleSheet.absoluteFill} />
                      <Rise delay={200} style={{ position: 'absolute', left: 24, right: 24, bottom: 0 }}>
                        <Title>{t('welcome.placeTitle')}</Title>
                      </Rise>
                    </View>
                    <Rise delay={260} style={{ paddingHorizontal: 24 }}>
                      <Sub>{t('welcome.placeSub')}</Sub>
                    </Rise>
                  </>
                )}

                {step === 'notifs' && (
                  <>
                    <View style={{ gap: 10, marginBottom: 30 }}>
                      <Rise delay={0}><MockNotif photo={PHOTOS.lea} title={t('welcome.mock1Title')} body={t('welcome.mock1Body')} when={t('welcome.mockNow')} /></Rise>
                      <Rise delay={140} style={{ marginHorizontal: 10 }}><MockNotif photo={PHOTOS.tom} title={t('welcome.mock2Title')} body={t('welcome.mock2Body')} when={t('welcome.mock2When')} /></Rise>
                      <Rise delay={280} style={{ marginHorizontal: 20 }}><MockNotif photo={PHOTOS.sam} title={t('welcome.mock3Title')} body={t('welcome.mock3Body')} when={t('welcome.mock3When')} /></Rise>
                    </View>
                    <Rise delay={360}>
                      <Title>{t('welcome.notifsTitle')}</Title>
                      <Sub>{t('welcome.notifsSub')}</Sub>
                    </Rise>
                  </>
                )}

                {step === 'friends' && (
                  <>
                    <Rise style={{ alignItems: 'center' }}>
                      <CircleFaces avatar={avatar} />
                    </Rise>
                    <Rise delay={80} style={{ marginTop: 28 }}>
                      <Title>{t('welcome.friendsTitle')}</Title>
                      <Sub>{t('welcome.friendsSub')}</Sub>
                    </Rise>
                    {/* Quelqu'un t'a déjà ajouté pendant l'inscription : accepter ici (1.2). Pas en aperçu. */}
                    {!preview && <Rise delay={120} style={{ marginTop: 20 }}><PendingRequestsCard userId={userId} from="welcome" onChanged={() => { wrote.current = true; }} style={{ marginBottom: 0 }} /></Rise>}
                    {/* 1.3 : des gens à ajouter en un geste (amis d'amis, même sport, nouveaux). En aperçu, rien n'est envoyé. */}
                    <Rise delay={140} style={{ marginTop: 14 }}><WelcomeSuggestions userId={userId} dryRun={preview} onAdded={() => { wrote.current = true; }} /></Rise>
                    <Rise delay={160} style={{ marginTop: 24 }}>
                      <GlassCard radius={16}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14 }}>
                          <Ionicons name="link" size={18} color="rgba(255,255,255,0.7)" />
                          <Text numberOfLines={1} ellipsizeMode="middle" style={{ color: 'rgba(255,255,255,0.8)', fontSize: 14, fontFamily: F.semibold, flex: 1 }}>
                            {APP_STORE_URL.replace('https://', '')}
                          </Text>
                        </View>
                      </GlassCard>
                    </Rise>
                  </>
                )}

                {step === 'post' && (
                  <>
                    <Rise>
                      <Title>{t('welcome.postTitle')}</Title>
                      <Sub>{t('welcome.postSub')}</Sub>
                    </Rise>
                    <Rise delay={80} style={{ marginTop: 22 }}>
                      <TouchableOpacity onPress={pickPostPhoto} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={postUri ? t('welcome.postChangePhoto') : t('welcome.postAddPhoto')}
                        style={{ width: '100%', aspectRatio: 4 / 3, maxHeight: 260, borderRadius: 24, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
                        {postUri ? (
                          <>
                            <Image source={{ uri: postUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                            <View style={{ position: 'absolute', right: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)' }}>
                              <Ionicons name="camera-outline" size={15} color="#fff" />
                              <Text style={{ color: '#fff', fontSize: 13, fontFamily: F.semibold }}>{t('welcome.postChangePhoto')}</Text>
                            </View>
                          </>
                        ) : (
                          <>
                            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' }}>
                              <Ionicons name="camera" size={26} color="#fff" />
                            </View>
                            <Text style={{ color: '#fff', fontSize: 16, fontFamily: F.bold, marginTop: 10 }}>{t('welcome.postAddPhoto')}</Text>
                            <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 13, fontFamily: F.regular, marginTop: 4, textAlign: 'center', paddingHorizontal: 24 }}>{t('welcome.postPhotoIdeas')}</Text>
                          </>
                        )}
                      </TouchableOpacity>
                      <TextInput style={[inputStyle, { marginTop: 14 }]} value={postCaption} onChangeText={setPostCaption} placeholder={t('welcome.postCaptionPlaceholder')} placeholderTextColor="rgba(255,255,255,0.3)" autoCapitalize="sentences" maxLength={200} returnKeyType="done" />
                      <Text style={hintStyle}>{objIdRef.current?.rhythm || (preview && rhythm) ? t('welcome.postCountsSession') : t('welcome.postCountsStart')}</Text>
                    </Rise>
                  </>
                )}
              </ScrollView>

              <View style={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: insets.bottom + 14 }}>
                {primary}
                {below}
                {!!foot && <Foot>{foot}</Foot>}
              </View>
            </>
          )}
        </View>
        <ContactsScreen visible={contacts} onClose={() => setContacts(false)} />
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Stepper({ icon, label, onPress, disabled }: { icon: any; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 }}>
      <Ionicons name={icon} size={22} color="#fff" />
    </TouchableOpacity>
  );
}

/** L'écran du premier post : à quoi ressemblera le sien dans le fil (photo de sa discipline en attendant la sienne,
 *  son nom, son objectif), avec un ami qui réagit. */

/** La photo de la discipline, floutée et assombrie, derrière le réglage de l'objectif. Apparaît en fondu. */
function SportBackdrop({ photo }: { photo: ImageSourcePropType }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 420, easing: EASE, useNativeDriver: true }).start();
  }, [v]);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: v }]}>
      <Image source={photo} style={StyleSheet.absoluteFill} resizeMode="cover" />
      <BlurView intensity={28} tint="dark" experimentalBlurMethod={ANDROID_BLUR_METHOD} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,5,5,0.5)' }]} />
      <LinearGradient colors={['rgba(5,5,5,0.7)', 'rgba(5,5,5,0)', 'rgba(5,5,5,0)', 'rgba(5,5,5,0.85)']} locations={[0, 0.22, 0.62, 1]} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}
