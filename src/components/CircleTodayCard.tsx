import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Image, AppState } from 'react-native';
import { currentUser } from '../lib/supabase';
import { cacheSet } from '../lib/cache';
import { FEATURES } from '../lib/features';
import { loadMyWeekData } from '../lib/helpers';
import { loadCircleRhythm, FriendRhythm } from '../lib/rhythm';
import { loadCloseCircle } from '../lib/closeCircle';
import { GlassSurface } from './GlassSurface';
import { F } from '../styles';
import { t, tp } from '../i18n';
import { quotaFor, mondayOf } from '../lib/weekly';

// Le cercle du jour (moment Reiz, phase 29, 30/10/2026) : à la place du flou de BeReal, on montre qui de ton cercle
// a posté aujourd'hui. Chaque post allume un visage ; quand tout le monde a posté, « 🔥 Cercle complet ».
// Le cercle = ton cercle proche (étoiles) s'il a au moins 2 amis, sinon tes 6 amis les plus réguliers cette semaine.
// Calculé avec ce que tu as le droit de voir (loadCircleRhythm : posts des amis hors objectifs privés).

type Face = { id: string; name: string; avatar: string | null; posted: boolean; off: boolean };
// Ton cercle proche en entier (jusqu'à 15), sinon tes 8 amis les plus réguliers. Toi, tu n'es pas dans la rangée
// (demande de Yllan, 31/10/2026) : ton état n'apparaît que dans le titre (« Il ne manque plus que toi »).
const MAX = 15;
const FALLBACK = 8;
const GAP = 8;
const FACE = 40;
const FACE_MIN = 34;

// Navigation fluide (30/11/2026, FEATURES.smoothNav) : le dernier état de la carte est gardé sur le téléphone
// (src/lib/cache.ts). À l'ouverture suivante, Main le relit en même temps que le fil et la carte est là dès le premier
// affichage. Avant, elle arrivait une seconde après les posts (le temps de lire 30 jours de séances du cercle) et
// poussait tout le fil vers le bas.
export type CircleTodaySnap = { day: string; faces: Face[]; myPosted: boolean; meScheduled: boolean; fullDays: number; rowW: number };
export const circleTodayKey = (uid: string) => `circleToday.${uid}`;
/** L'état gardé, prêt à afficher. Gardé un autre jour : les mêmes visages (la carte garde donc sa taille), mais plus
 *  personne n'a « déjà posté » : la vraie lecture rallume les visages une seconde plus tard. */
export function circleTodayFromCache(snap: CircleTodaySnap | null): CircleTodaySnap | null {
  if (!snap || !Array.isArray(snap.faces)) return null;
  if (snap.day === new Date().toDateString()) return snap;
  return { ...snap, faces: snap.faces.map(f => ({ ...f, posted: false, off: false })), myPosted: false, meScheduled: true, fullDays: 0 };
}

export function CircleTodayCard({ reloadKey, onOpenProfile, initial, softKey }: {
  reloadKey?: number;
  onOpenProfile?: (id: string) => void;
  /** Dernier état connu (mémoire du téléphone), fourni par Main. Affiché tant que la vraie lecture n'est pas arrivée. */
  initial?: CircleTodaySnap | null;
  /** Change à chaque retour sur le fil (resté monté) : une relecture légère, comme au retour dans l'app. */
  softKey?: number;
}) {
  const [faces, setFaces] = useState<Face[] | null>(null);
  const [myPosted, setMyPosted] = useState(false);
  // Phase 31 : seuls ceux qui ont une séance prévue aujourd'hui comptent. Les autres sont « off », grisés, hors compte.
  const [meScheduled, setMeScheduled] = useState(true);
  const [fullDays, setFullDays] = useState(0);
  // Largeur disponible : les visages se calibrent dessus (31/10/2026 : à 40 points fixes sur une seule ligne, le 6e
  // visage était coupé sur l'iPhone de Yllan).
  const [rowW, setRowW] = useState(0);
  // La largeur, lue par l'enregistrement en fin de lecture (elle arrive par onLayout, après le premier affichage).
  const rowWRef = useRef(0);
  rowWRef.current = rowW;

  // Rien de lu encore et un état gardé disponible : on l'adopte PENDANT le rendu (React recommence aussitôt, avant
  // d'afficher). La carte est ainsi dans la même image que les posts, pas dans la suivante.
  const [adopted, setAdopted] = useState(false);
  if (!adopted && initial && faces === null) {
    setAdopted(true);
    setFaces(initial.faces);
    setMyPosted(initial.myPosted);
    setMeScheduled(initial.meScheduled);
    setFullDays(initial.fullDays);
    if (initial.rowW > 0 && rowW === 0) setRowW(initial.rowW);
  }
  const lastLoad = useRef(0);
  // Ce qui vient d'être gardé. La largeur n'est connue qu'après le premier affichage des visages : dès qu'elle
  // arrive, l'enregistrement est complété (sans elle, la rangée de visages apparaîtrait une image trop tard).
  const saved = useRef<{ key: string; snap: Omit<CircleTodaySnap, 'rowW'> } | null>(null);
  useEffect(() => {
    if (rowW > 0 && saved.current) cacheSet(saved.current.key, { ...saved.current.snap, rowW });
  }, [rowW]);

  // `force` : à l'arrivée et après un post, on relit tout ; au simple retour dans l'app, la lecture d'il y a moins de
  // 5 minutes suffit (c'était 30 jours de posts du cercle rechargés à chaque changement d'application).
  const load = useCallback(async (force = true) => {
    lastLoad.current = Date.now();
    const user = await currentUser();
    if (!user) return;
    // Gardé pour la prochaine ouverture (voir CircleTodaySnap). Interrupteur éteint : rien n'est écrit.
    const remember = (snap: Omit<CircleTodaySnap, 'day' | 'rowW'>) => {
      if (!FEATURES.smoothNav) return;
      saved.current = { key: circleTodayKey(user.id), snap: { ...snap, day: new Date().toDateString() } };
      cacheSet(saved.current.key, { ...saved.current.snap, rowW: rowWRef.current });
    };
    const [rhythm, close] = await Promise.all([
      loadCircleRhythm(force),
      loadCloseCircle().catch(() => []),
    ]);
    // Lecture ratée (réseau) : on garde la carte telle qu'elle était, au lieu de la faire disparaître.
    if (!rhythm) { setFaces(f => f ?? []); return; }
    if (rhythm.friends.length === 0) { setFaces([]); remember({ faces: [], myPosted: false, meScheduled: true, fullDays: 0 }); return; }
    const closeIds = new Set(close.map(c => c.id));
    const inClose = rhythm.friends.filter(f => closeIds.has(f.id));
    const members: FriendRhythm[] = inClose.length >= 2
      ? inClose.slice(0, MAX)
      : [...rhythm.friends].sort((a, b) => b.posted.filter(Boolean).length - a.posted.filter(Boolean).length || (a.daysAgo ?? 99) - (b.daysAgo ?? 99)).slice(0, FALLBACK);

    // Mes jours postés cette semaine (lundi = 0), pour « Cercle complet » et les jours complets.
    const today = (new Date().getDay() + 6) % 7;
    const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - today);
    // Mes séances et mes rythmes : la même lecture que la série du fil (helpers.loadMyWeekData), plus deux requêtes à part.
    const { dates, goals: myObjs } = await loadMyWeekData(user.id);
    const myDays = Array.from({ length: 7 }, () => false);
    dates.forEach(d => { const at = new Date(d); if (at >= monday) myDays[(at.getDay() + 6) % 7] = true; });
    // 1.4 : on m'attend aujourd'hui tant que ma semaine n'est pas validée (les jours prévus ne comptent plus).
    const myQuota = quotaFor(myObjs, mondayOf());
    const scheduled = myDays[today] || myDays.filter(Boolean).length < myQuota;
    setMeScheduled(scheduled);
    let full = 0;
    for (let d = 0; d <= today; d++) if (myDays[d] && members.every(m => !m.scheduled[d] || m.posted[d])) full++;

    const nextFaces: Face[] = members.map(m => ({ id: m.id, name: m.full_name, avatar: m.avatar_url, posted: m.posted[today], off: !m.scheduled[today] }));
    setMyPosted(myDays[today]);
    setFaces(nextFaces);
    setFullDays(full);
    remember({ faces: nextFaces, myPosted: myDays[today], meScheduled: scheduled, fullDays: full });
  }, []);

  useEffect(() => { load(true).catch(() => {}); }, [load, reloadKey]);
  // Retour sur le fil resté monté : relecture légère (le cercle gardé 5 minutes suffit), au plus une par minute.
  useEffect(() => {
    if (!softKey || Date.now() - lastLoad.current < 60 * 1000) return;
    load(false).catch(() => {});
  }, [load, softKey]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => { if (st === 'active') load(false).catch(() => {}); });
    return () => sub.remove();
  }, [load]);

  if (!faces || faces.length < 1) return null;
  const active = faces.filter(f => !f.off);
  const done = active.filter(f => f.posted).length;
  const allFriends = done === active.length;
  const meDone = !meScheduled || myPosted;
  const complete = allFriends && meDone;
  const circleOff = active.length === 0 && !meScheduled;
  const missing = active.filter(f => !f.posted).map(f => f.name.split(' ')[0]);
  // Visages de 40 points s'ils tiennent sur une ligne, sinon 34 ; au-delà, plusieurs lignes équilibrées et centrées
  // (15 amis : trois lignes de cinq). Chaque ligne est centrée, donc 4 ou 5 visages aussi.
  const fitsOne = (n: number, sz: number) => n * sz + (n - 1) * GAP <= rowW;
  const size = fitsOne(faces.length, FACE) ? FACE : FACE_MIN;
  const inner = size - 8;
  const perRowMax = Math.max(1, Math.floor((rowW + GAP) / (size + GAP)));
  const nRows = Math.ceil(faces.length / perRowMax);
  const perRow = Math.ceil(faces.length / nRows);
  const rows = Array.from({ length: nRows }, (_, i) => faces.slice(i * perRow, (i + 1) * perRow));

  return (
    <GlassSurface radius={28} style={{ marginBottom: 14 }}>
      {/* Léger voile : sur iOS 26, le verre natif posé sur le noir du fil devenait invisible, la carte flottait sans cadre. */}
      <View style={{ padding: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 }}>{t('circleToday.label')}</Text>
          {!circleOff && <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: F.bold }}>{t('circleToday.count', { done, total: active.length })}</Text>}
        </View>
        <Text style={{ color: '#fff', fontSize: 20, fontFamily: F.black, letterSpacing: -0.5, marginTop: 8 }}>
          {/* Toi seul manquant, un seul ami manquant, sinon combien manquent (toi compris). */}
          {circleOff ? t('goal.circleOff')
            : complete ? t('circleToday.complete')
            : allFriends ? t('circleToday.youMissing')
            : missing.length === 1 && meDone ? t('circleToday.oneLeft', { name: missing[0] })
            : tp('circleToday.left', missing.length)}
        </Text>
        <View style={{ marginTop: 14 }} onLayout={e => setRowW(e.nativeEvent.layout.width)}>
          {rowW > 0 && rows.map((row, i) => (
          <View key={i} style={{ flexDirection: 'row', justifyContent: 'center', gap: GAP, marginTop: i === 0 ? 0 : GAP }}>
          {row.map(f => (
            <TouchableOpacity key={f.id} disabled={!onOpenProfile} onPress={() => onOpenProfile?.(f.id)} accessibilityLabel={f.name}
              style={{ width: size, height: size, borderRadius: size / 2, padding: 2, borderWidth: 2, borderColor: f.posted ? '#fff' : 'rgba(255,255,255,0.14)', opacity: f.posted ? 1 : f.off ? 0.22 : 0.45 }}>
              {f.avatar
                ? <Image source={{ uri: f.avatar }} style={{ width: inner, height: inner, borderRadius: inner / 2 }} />
                : <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontFamily: F.bold, fontSize: Math.round(inner * 0.4) }}>{(f.name || '?').charAt(0).toUpperCase()}</Text></View>}
            </TouchableOpacity>
          ))}
          </View>
          ))}
        </View>
        {fullDays > 0 && (
          <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12.5, fontFamily: F.semibold, marginTop: 12 }}>{tp('circleToday.fullDays', fullDays)}</Text>
        )}
      </View>
    </GlassSurface>
  );
}
