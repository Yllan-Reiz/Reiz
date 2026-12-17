import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { cacheGet, cacheSet } from './cache';
import { signAvatars, signMany, isVideo } from './storage';
import { FEATURES } from './features';
import { calculateStreak, inUnit, num } from './helpers';
import { unitLabel } from '../i18n';

// Les ambassadeurs de Reiz (01/12/2026, demande de Yllan : « qu'il apparaisse en tant qu'ambassadeur, une pastille
// comme les comptes certifiés sur Insta », puis : « je veux que ces personnes-là soient publiques, leurs posts pas
// floutés et mis en avant, et une section dans les amis avec leur dernière séance »).
// La liste est tenue par l'équipe dans la table `ambassadors` (phase 45) : l'app ne fait que la lire.
// Ce que ça change pour un ambassadeur :
//   1. le sceau bleu à côté de son nom, partout (components/Ambassador.tsx) ;
//   2. ses posts PUBLICS entrent dans le fil de tous les membres, amis ou non, et ne sont jamais floutés (Main.tsx).
//      « Public » est la visibilité de l'objectif, celle qui existait déjà : le serveur ne montre à un non-ami que les
//      posts d'un objectif réglé sur Public. Un objectif « Mon cercle », « Cercle proche » ou « Moi seul » reste
//      réservé, même pour un ambassadeur. Ses nouveaux objectifs sont donc Publics d'office (createGoal) ;
//   3. il a sa grande carte en tête de l'onglet Amis (« Ambassadeurs Reiz » : dernière séance, jauge, série) et
//      passe en premier dans les suggestions de l'inscription.
// Un seul magasin pour toute l'app, comme les flammes : n'importe quel écran pose <AmbassadorMark userId=... /> à
// côté d'un nom, sans rien charger lui-même. Table absente ou réseau coupé : la liste reste comme elle était
// (vide au premier lancement), donc aucun sceau, pas de section, et le fil d'avant.

export type Ambassador = {
  id: string;
  full_name: string;
  username: string;
  /** Chemin de la photo dans le stockage (gardé sur le téléphone). */
  avatar_path: string | null;
  /** Adresse signée de la photo, refaite à chaque chargement. */
  avatar_url: string | null;
  bio: string | null;
  sport: string | null;
};

const CACHE_KEY = 'ambassadors';
const CACHE_MS = 30 * 24 * 3600 * 1000;
const FRESH_MS = 30 * 60 * 1000;

let list: Ambassador[] = [];
const ids = new Set<string>();
const listeners = new Set<() => void>();
let loadedAt = 0;

const emit = () => { listeners.forEach(l => l()); };

function setList(next: Ambassador[]) {
  list = next;
  ids.clear();
  next.forEach(a => ids.add(a.id));
  emit();
}

export const isAmbassador = (userId?: string | null) => !!userId && ids.has(userId);

/** Les identifiants des ambassadeurs connus à cet instant (le fil les ajoute à ceux du cercle). */
export const ambassadorIds = (): string[] => [...ids];

/** La liste telle qu'elle est connue à cet instant (hors composant React). */
export const ambassadorList = (): Ambassador[] => list;

/** Relit la liste gardée sur le téléphone, une seule fois : quelques millisecondes, sans réseau. */
// Une seule lecture, attendue par tous : avant (audit du 16/12), le 2e appel repartait aussitôt avec une liste encore
// vide, et le fil de l'ouverture partait sans les séances des ambassadeurs.
let restoring: Promise<void> | null = null;
function restore(): Promise<void> {
  restoring ??= (async () => {
    const saved = await cacheGet<Omit<Ambassador, 'avatar_url'>[]>(CACHE_KEY, CACHE_MS).catch(() => null);
    if (saved?.length && list.length === 0) setList(await withPhotos(saved));
  })();
  return restoring;
}

/** Pour le fil : la liste gardée sur le téléphone, tout de suite. La liste à jour arrive par loadAmbassadors. */
export async function knownAmbassadorIds(): Promise<string[]> {
  if (!FEATURES.ambassadors) return [];
  await restore();
  return [...ids];
}

/** Vrai si cette personne est ambassadrice. Se met à jour tout seul. */
export function useAmbassador(userId?: string | null): boolean {
  const [on, setOn] = useState(() => isAmbassador(userId));
  useEffect(() => {
    const sync = () => setOn(isAmbassador(userId));
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, [userId]);
  return on;
}

/** La liste des ambassadeurs, dans l'ordre de la section. Se met à jour toute seule. */
export function useAmbassadors(): Ambassador[] {
  const [value, setValue] = useState(list);
  useEffect(() => {
    const sync = () => setValue(list);
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, []);
  return value;
}

async function withPhotos(rows: Omit<Ambassador, 'avatar_url'>[]): Promise<Ambassador[]> {
  const signed = await signAvatars(rows.map(r => r.avatar_path)).catch(() => ({} as Record<string, string>));
  return rows.map(r => ({ ...r, avatar_url: r.avatar_path ? signed[r.avatar_path] ?? null : null }));
}

/** Charge les ambassadeurs : d'abord ceux gardés sur le téléphone (affichage immédiat), puis la liste à jour.
 *  Renvoie vrai si la liste des personnes a changé pendant cet appel (le fil se relit alors une fois). */
export async function loadAmbassadors(force = false): Promise<boolean> {
  if (!FEATURES.ambassadors) return false;
  await restore();
  const before = [...ids].sort().join();
  if (!force && Date.now() - loadedAt < FRESH_MS) return false;
  const startedAt = Date.now();
  loadedAt = startedAt;
  const { data, error } = await supabase
    .from('ambassadors')
    .select('user_id, position, since, users!ambassadors_user_id_fkey(id, full_name, username, avatar_url, bio, sport)')
    .order('position', { ascending: true })
    .order('since', { ascending: true });
  // Table absente (base d'avant la phase 45) ou réseau coupé : on garde ce qu'on savait, et on réessaiera.
  if (error || !data) { if (loadedAt === startedAt) loadedAt = 0; return false; }
  const rows = (data as any[])
    .map(r => r.users)
    .filter((u: any) => u?.id)
    .map((u: any) => ({
      id: u.id as string,
      full_name: (u.full_name || u.username || '') as string,
      username: (u.username || '') as string,
      avatar_path: (u.avatar_url ?? null) as string | null,
      bio: (u.bio ?? null) as string | null,
      sport: (u.sport ?? null) as string | null,
    }));
  cacheSet(CACHE_KEY, rows);
  setList(await withPhotos(rows));
  return [...ids].sort().join() !== before;
}

/** La dernière séance d'un ambassadeur, pour sa carte de l'onglet Amis. */
export type AmbassadorPost = {
  id: string;
  created_at: string;
  /** Adresse signée de la photo ou de la vidéo. */
  media: string;
  video: boolean;
  /** Empreinte floue, affichée le temps que le média arrive. */
  blurhash: string | null;
  /** Titre de l'objectif de la séance. */
  title: string | null;
  /** La jauge de la séance, comme dans le fil : remplissage de 0 à 100 et ses vrais chiffres (« 8 / 10 km »). */
  gauge: { pct: number; value: string; unit: string } | null;
};

/** Ce que montre la carte d'un ambassadeur : sa dernière séance visible et sa série de semaines validées. */
export type AmbassadorCard = { post: AmbassadorPost | null; weeks: number };

// Même règle que la jauge du fil (FeedCard) : un objectif chiffré se lit dans son unité, le pourcentage ne reste que
// pour les objectifs suivis en %. Le chiffre et l'unité sont rendus à part : la carte écrit l'unité plus grise.
function gaugeOf(progress: number | null | undefined, objective: any): AmbassadorPost['gauge'] {
  if (!objective) return null;
  const pct = Math.max(0, Math.min(progress || 0, 100));
  const o = inUnit(objective);
  const target = o?.target_value;
  if (o?.unit && o.unit !== '%' && target) {
    const done = target >= 10 && Number.isInteger(pct) ? Math.round((pct / 100) * target) : Math.round((pct / 100) * target * 10) / 10;
    return { pct, value: `${num(done)} / ${num(target)}`, unit: unitLabel(o.unit) };
  }
  return { pct, value: `${pct}`, unit: '%' };
}

/**
 * Pour chacune de ces personnes : la dernière séance, avec photo ou vidéo, que J'AI LE DROIT DE VOIR, et sa série.
 * C'est le serveur qui tranche : pour quelqu'un qui n'est pas mon ami, ce sera sa dernière séance d'un objectif réglé
 * sur Public, et une série comptée sur ses séances publiques. Rien de visible : `post` est nul, la carte montre sa
 * photo de profil.
 */
export async function loadAmbassadorCards(userIds: string[]): Promise<Record<string, AmbassadorCard>> {
  if (userIds.length === 0) return {};
  const rows = await Promise.all(userIds.map(async id => {
    const [last, weeks] = await Promise.all([
      supabase
        .from('updates')
        .select('id, user_id, created_at, photo_url, blurhash, progress_value, objectives(title, unit, target_value, current_value)')
        .eq('user_id', id)
        .not('photo_url', 'is', null)
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(1),
      calculateStreak(id).catch(() => 0),
    ]);
    return { id, row: ((last.data as any[]) || [])[0] ?? null, weeks };
  }));
  const signed = await signMany(rows.map(r => r.row?.photo_url)).catch(() => ({} as Record<string, string>));
  const out: Record<string, AmbassadorCard> = {};
  rows.forEach(({ id, row, weeks }) => {
    const media = row?.photo_url ? signed[row.photo_url] : null;
    out[id] = {
      weeks,
      post: row && media
        ? { id: row.id, created_at: row.created_at, media, video: isVideo(row.photo_url), blurhash: row.blurhash ?? null, title: row.objectives?.title?.trim() || null, gauge: gaugeOf(row.progress_value, row.objectives) }
        : null,
    };
  });
  return out;
}
