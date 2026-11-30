import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase';
import { t } from '../i18n';
import { FEATURES } from './features';

/**
 * Qualité des médias à l'envoi (audit du 30/11/2026, FEATURES.hdMedia). Tout est ici, pour régler d'un seul endroit.
 * Avant : photo 1440 px, photo de profil 720 px, JPEG 0,8, vidéo 720p à 1,5 Mb/s.
 * Pourquoi plus grand : le cadre du fil fait environ 1180 x 1770 pixels sur un iPhone récent (1320 x 1980 sur un
 * Pro Max). Une photo verticale de 1080 x 1440 y était agrandie de 23 %, une photo horizontale de 64 %, une vidéo
 * 720p de 64 % : c'est ce qui donnait des publications molles.
 * Coût mesuré sur le serveur le 30/11 : une photo pèse 320 Ko en moyenne (environ 650 Ko après), une vidéo de 15 s
 * 3 Mo (environ 7 Mo après). Au rythme de novembre (58 vidéos, 85 photos) : environ 0,5 Go par mois au lieu de 0,23,
 * pour 100 Go compris dans l'offre.
 */
export const MEDIA = FEATURES.hdMedia
  ? { photoSide: 2048, avatarSide: 1080, jpeg: 0.82, pickQuality: 0.9, videoSide: 1920, videoBitrate: 3_500_000, videoBitrateSmall: 2_200_000 }
  : { photoSide: 1440, avatarSide: 720, jpeg: 0.8, pickQuality: 0.7, videoSide: 1280, videoBitrate: 1_500_000, videoBitrateSmall: 1_500_000 };
/** Au-delà, le serveur refuse le fichier (limite de Supabase). */
export const UPLOAD_MAX_BYTES = 50 * 1024 * 1024;

/** Poids d'un fichier du téléphone, ou null si on ne peut pas le lire. */
export async function fileSize(uri: string): Promise<number | null> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists && typeof info.size === 'number' ? info.size : null;
  } catch {
    return null;
  }
}

// Le bucket "updates" est privé : les fichiers ne sont accessibles que via une
// URL signée, valable un temps limité. On stocke donc en base le CHEMIN du
// fichier (ex: "a1b2.../1712345678.jpg"), jamais une URL, et on signe à la lecture.

const BUCKET = 'updates';
// Une URL signée est valable 7 jours côté serveur et RÉUTILISÉE pendant 6 jours côté téléphone (avant le 22/10/2026 :
// 24 h et 18 h, donc chaque matin toutes les photos se retéléchargeaient et le serveur recalculait les versions réduites). Pourquoi : une
// URL signée contient un jeton ; en re-signant à chaque ouverture, l'adresse de chaque photo changeait et
// l'iPhone ne pouvait jamais réutiliser une photo déjà téléchargée (tout se retéléchargeait à chaque
// lancement). Une adresse stable = la photo vient du cache de l'appareil, instantanément.
const EXPIRES_IN = 7 * 24 * 60 * 60;
const REUSE_MS = 6 * 24 * 60 * 60 * 1000;

/**
 * Les anciens enregistrements contiennent une URL publique complète.
 * On en réextrait le chemin pour pouvoir les signer comme les autres.
 */
function toPath(stored: string): string {
  if (!stored.startsWith('http')) return stored;
  // .../storage/v1/object/public/updates/<chemin>?t=123
  const marker = `/object/public/${BUCKET}/`;
  const i = stored.indexOf(marker);
  if (i === -1) return stored;
  return stored.slice(i + marker.length).split('?')[0];
}

/**
 * Une publication peut porter une photo ou une vidéo, dans la même colonne
 * `photo_url` : c'est l'extension du fichier qui dit laquelle. Pas de colonne
 * en plus, donc aucun changement de base pour les vidéos.
 * Marche aussi sur une URL signée (l'extension est avant le « ? »).
 */
export function isVideo(stored?: string | null): boolean {
  return !!stored && /\.(mp4|mov|m4v)(\?|$)/i.test(stored);
}

/**
 * Envoi par formulaire multipart, à la main : React Native lit le fichier sur
 * le disque et l'envoie lui-même, sans jamais le charger dans la mémoire
 * JavaScript.
 *
 * C'est le seul chemin fiable sur Android. Diagnostic du 29/09/2026 : les deux
 * autres méthodes (fetch(uri).arrayBuffer() pour les photos, fetch(uri).blob()
 * pour les vidéos) échouent là-bas en « Network request failed » dès que le
 * fichier dépasse quelques mégas, ce que l'app traduisait par « Pas de
 * connexion » alors que le réseau était bon. Preuve côté serveur : aucun .mp4
 * (donc aucune vidéo Android) n'était jamais arrivé dans le bucket, uniquement
 * des .mov et des .jpg venant d'iPhone.
 */
async function uploadViaFormData(
  path: string,
  uri: string,
  contentType: string,
  upsert: boolean
): Promise<{ path: string | null; error: { message?: string } | null }> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return { path: null, error: { message: t('errors.sessionExpired') } };

  const form = new FormData();
  form.append('file', { uri, name: path.split('/').pop() || 'fichier', type: contentType } as any);

  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    // Pas de Content-Type imposé : fetch doit poser lui-même la frontière multipart.
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: SUPABASE_ANON_KEY,
      'x-upsert': upsert ? 'true' : 'false',
    },
    body: form,
  });
  if (res.ok) return { path, error: null };
  const body = await res.text().catch(() => '');
  return { path: null, error: { message: `HTTP ${res.status} ${body.slice(0, 160)}` } };
}

/**
 * Deuxième chemin Android : le module natif de fichiers lit et envoie le
 * fichier lui-même, vers une adresse d'envoi à usage unique. Il ne dépend ni
 * de FormData ni de la couche réseau JavaScript, donc il passe là où le premier
 * chemin échoue (fichier que fetch n'arrive pas à ouvrir, par exemple).
 */
async function uploadViaFileSystem(
  path: string,
  uri: string,
  contentType: string,
  upsert: boolean
): Promise<{ path: string | null; error: { message?: string } | null }> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { path: null, error: error || { message: "(B) pas d'adresse d'envoi" } };
  const res = await FileSystem.uploadAsync(data.signedUrl, uri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: {
      'Content-Type': contentType,
      'x-upsert': upsert ? 'true' : 'false',
      apikey: SUPABASE_ANON_KEY,
    },
  });
  if (res.status >= 200 && res.status < 300) return { path, error: null };
  return { path: null, error: { message: `(B) HTTP ${res.status} ${(res.body || '').slice(0, 140)}` } };
}

/**
 * Chemin d'envoi Android : on tente le formulaire multipart, puis le module
 * natif de fichiers si le premier échoue. Chaque message d'erreur est préfixé
 * par (A) ou (B) pour savoir, sur une simple capture d'écran, lequel des deux
 * a parlé.
 */
async function uploadAndroid(
  path: string,
  uri: string,
  contentType: string,
  upsert: boolean
): Promise<{ path: string | null; error: { message?: string } | null }> {
  let first = '';
  try {
    const r = await uploadViaFormData(path, uri, contentType, upsert);
    if (!r.error) return r;
    first = r.error.message || 'échec';
  } catch (e: any) {
    first = e?.message || 'échec';
  }
  try {
    const r = await uploadViaFileSystem(path, uri, contentType, upsert);
    if (!r.error) return r;
    return { path: null, error: { message: `(A) ${first} | ${r.error.message}` } };
  } catch (e: any) {
    return { path: null, error: { message: `(A) ${first} | (B) ${e?.message || 'échec'}` } };
  }
}

/**
 * Recompresse une vidéo en 720p à ~2,5 Mb/s avant l'envoi : une vidéo de 15 s
 * passe de ~25 Mo à ~5 Mo. C'est ce poids que chaque spectateur retélécharge, donc
 * c'est le levier principal sur la bande passante Supabase (le préréglage du
 * sélecteur d'images ne s'appliquait pas : les vidéos arrivaient à 22-37 Mo).
 * Si la compression échoue, on envoie l'original plutôt que de bloquer la publication.
 */
export async function compressVideo(uri: string, longSide?: number | null): Promise<string> {
  // Déjà légère (4 Mo au plus, le poids visé après compression) : la recompresser ferait attendre pour rien.
  const size = await fileSize(uri);
  if (size !== null && size > 0 && size <= 4 * 1024 * 1024) return uri;
  try {
    // Chargé à la demande : le module natif n'existe pas dans Expo Go (tests au simulateur),
    // et un import en tête de fichier ferait planter toute l'app là-bas.
    const { Video: VideoCompressor } = require('react-native-compressor');
    // Réglages dans MEDIA (en haut du fichier). Le module ne grossit jamais une vidéo : une source en 720p reste en
    // 720p, et reçoit alors le débit des petites vidéos (lui donner celui du 1080p ne ferait que du poids en plus).
    const small = !!longSide && longSide <= 1280;
    return await VideoCompressor.compress(uri, {
      compressionMethod: 'manual',
      maxSize: MEDIA.videoSide,
      bitrate: small ? MEDIA.videoBitrateSmall : MEDIA.videoBitrate,
    });
  } catch {
    return uri;
  }
}

/** Efface un fichier envoyé puis abandonné (vidéo préparée en avance, puis changée ou jamais publiée). */
export async function removeUpload(path?: string | null): Promise<void> {
  return removeUploads([path]);
}

/**
 * Le chemin de stockage d'un média, quelle que soit la forme sous laquelle on l'a : chemin brut (ce que la base
 * contient), ancienne adresse publique, ou adresse signée (ce que le fil et les profils gardent en mémoire, y compris
 * celle d'une photo réduite). Null pour un fichier du téléphone ou une adresse qui n'est pas de Reiz.
 */
export function storedPathOf(value?: string | null): string | null {
  if (!value || value.startsWith('file:')) return null;
  if (!value.startsWith('http')) return value;
  const m = value.match(new RegExp(`/(?:object/(?:sign|public)|render/image/sign)/${BUCKET}/([^?]+)`));
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

/**
 * Efface du serveur les fichiers d'un post ou d'un objectif supprimé (audit du 30/11/2026). Avant, supprimer un post
 * laissait sa photo ou sa vidéo dans le stockage pour toujours : 36 fichiers et 92 Mo traînaient ainsi le 30/11.
 * Les règles du stockage ne laissent effacer que ses propres fichiers. Un échec ne bloque rien.
 */
export async function removeUploads(values: (string | null | undefined)[]): Promise<void> {
  const paths = [...new Set(values.map(storedPathOf).filter((p): p is string => !!p && !p.startsWith('avatars/')))];
  if (paths.length === 0) return;
  try {
    await supabase.storage.from(BUCKET).remove(paths);
    paths.forEach(p => [...memory.keys()].forEach(k => { if (k === p || k.endsWith(`|${p}`)) memory.delete(k); }));
  } catch {}
}

/**
 * Photo allégée AVANT l'envoi, sur le téléphone. Tailles et qualité : MEDIA, en haut du fichier (2048 px et JPEG 0,82
 * depuis le 30/11/2026 ; 1440 px et 0,8 avant ; 0,72 jusqu'au 30/10/2026).
 * Ce qui est stocké reste léger (environ 650 Ko au lieu de 2 à 5 Mo pour la photo d'origine) : des photos légères même
 * quand Supabase ne fournit pas de version réduite (quota dépassé). Sans le module : la photo telle quelle.
 */
export async function compressImage(uri: string, maxSide: number, quality: number = MEDIA.jpeg): Promise<string> {
  try {
    const { Image: ImageCompressor } = require('react-native-compressor');
    return await ImageCompressor.compress(uri, { compressionMethod: 'manual', maxWidth: maxSide, maxHeight: maxSide, quality, output: 'jpg' });
  } catch {
    return uri;
  }
}

/** Envoie une image (allégée d'abord) et renvoie son chemin de stockage (à enregistrer en base). */
export async function uploadImage(
  path: string,
  uri: string,
  upsert = false
): Promise<{ path: string | null; error: { message?: string } | null }> {
  const avatar = path.startsWith('avatars/');
  const light = await compressImage(uri, avatar ? MEDIA.avatarSide : MEDIA.photoSide);
  const sent = await uploadFile(path, light, 'image/jpeg', upsert);
  // Photo de profil remplacée : ce téléphone ne doit plus ressortir l'ancienne de sa mémoire (voir avatarStamp).
  if (avatar && sent.path) markAvatarChanged(path);
  return sent;
}

/** Envoie un fichier quelconque (photo ou vidéo) et renvoie son chemin de stockage. */
export async function uploadFile(
  path: string,
  uri: string,
  contentType: string,
  upsert = false
): Promise<{ path: string | null; error: { message?: string } | null }> {
  // Android : envoi natif obligatoire (voir uploadViaFormData). iOS garde le
  // chemin qui fonctionne déjà, on ne touche pas à ce qui marche.
  if (Platform.OS === 'android') return uploadAndroid(path, uri, contentType, upsert);
  try {
    const response = await fetch(uri);
    const arrayBuffer = await response.arrayBuffer();
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, arrayBuffer, { contentType, upsert, cacheControl: '31536000' });
    if (error) return { path: null, error };
    return { path, error: null };
  } catch (e: any) {
    return { path: null, error: e };
  }
}

/**
 * Envoi d'une vidéo. On ne passe PAS par fetch(uri).arrayBuffer() comme pour
 * les photos : ça recopie tout le fichier dans la mémoire JavaScript, et sur
 * Android une vidéo de 20 à 60 Mo plantait avant même de partir (27/09/2026).
 * Ici, le serveur fournit une adresse d'envoi à usage unique et on lui envoie
 * un Blob : React Native le garde côté natif et l'envoie depuis le disque.
 * (Une première version passait par expo-file-system : sa version native,
 * plus récente que celle d'Expo, faisait planter Android au lancement.)
 */
export async function uploadVideo(
  path: string,
  uri: string,
  contentType: string
): Promise<{ path: string | null; error: { message?: string } | null }> {
  if (Platform.OS === 'android') return uploadAndroid(path, uri, contentType, false);
  try {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { path: null, error: error || { message: t('errors.noUploadUrl') } };
    const file = await (await fetch(uri)).blob();
    const res = await fetch(data.signedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType, 'x-upsert': 'false', apikey: SUPABASE_ANON_KEY },
      body: file,
    });
    if (res.ok) return { path, error: null };
    const body = await res.text().catch(() => '');
    return { path: null, error: { message: `HTTP ${res.status} ${body.slice(0, 160)}` } };
  } catch (e: any) {
    return { path: null, error: e };
  }
}

// ---------- URLs signées, avec mémoire ----------

type Signed = { url: string; at: number };
const SIGNED_KEY = 'reiz.signed.v2';
const memory = new Map<string, Signed>();
let hydrated: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
// La transformation d'images (réduction à la volée) dépend de l'offre Supabase : si elle échoue,
// on s'en passe au lieu de réessayer à chaque photo. Le refus est mémorisé 12 h sur le téléphone : avant le
// 25/10/2026, chaque lancement refaisait la tentative (jusqu'à 3 allers-retours par photo) quand le quota était épuisé.
let transformOk = true;
const TRANSFORM_OFF_KEY = 'reiz.signed.transformOff';
const TRANSFORM_OFF_MS = 12 * 3600 * 1000;
function disableTransforms() {
  if (!transformOk) return;
  transformOk = false;
  AsyncStorage.setItem(TRANSFORM_OFF_KEY, String(Date.now())).catch(() => {});
}

// ---------- Photo de profil : savoir quand elle a changé ----------
// Bug trouvé à l'audit du 30/11/2026 : une photo de profil garde toujours le même chemin (avatars/<id>.jpg) et
// CachedImage range chaque image sous son chemin. Quand quelqu'un changeait de photo, tous les téléphones qui avaient
// déjà l'ancienne continuaient de l'afficher (jusqu'à une semaine sur iPhone, sans limite sur Android), y compris le
// sien dans le fil. Deux remèdes, sans rien changer au serveur :
//  - la clé de cache d'une photo de profil porte le jour : elle est revérifiée une fois par jour (une photo de profil
//    pèse 100 à 300 Ko), donc un changement se voit partout en 24 h au plus ;
//  - sur le téléphone de celui qui vient de la changer, la clé porte en plus l'heure du changement : il voit sa
//    nouvelle photo tout de suite, partout.
const AVATAR_BUST_KEY = 'reiz.signed.avatarBust';
const AVATAR_BUST_MS = 2 * 24 * 3600 * 1000;
let avatarBust: { name: string; at: number } | null = null;

function markAvatarChanged(path: string) {
  avatarBust = { name: path, at: Date.now() };
  AsyncStorage.setItem(AVATAR_BUST_KEY, JSON.stringify(avatarBust)).catch(() => {});
}

/** Le suffixe de la clé de cache d'une photo de profil. `base` : son adresse sans le jeton. */
export function avatarStamp(base: string): string {
  const day = Math.floor(Date.now() / 86_400_000);
  const mine = !!avatarBust && Date.now() - avatarBust.at < AVATAR_BUST_MS && base.endsWith(avatarBust.name);
  return mine ? `d${day}.${avatarBust!.at}` : `d${day}`;
}

/** Relit les adresses déjà signées au premier usage (elles survivent entre deux lancements). */
function hydrate(): Promise<void> {
  if (!hydrated) {
    hydrated = (async () => {
      try {
        const [raw, off, bust] = await Promise.all([AsyncStorage.getItem(SIGNED_KEY), AsyncStorage.getItem(TRANSFORM_OFF_KEY), AsyncStorage.getItem(AVATAR_BUST_KEY)]);
        if (off && Date.now() - Number(off) < TRANSFORM_OFF_MS) transformOk = false;
        if (bust && !avatarBust) {
          try { const b = JSON.parse(bust); if (b && typeof b.name === 'string' && typeof b.at === 'number') avatarBust = b; } catch {}
        }
        if (!raw) return;
        const now = Date.now();
        Object.entries(JSON.parse(raw) as Record<string, Signed>).forEach(([k, e]) => { if (now - e.at < REUSE_MS) memory.set(k, e); });
      } catch {}
    })();
  }
  return hydrated;
}

function persistSoon() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const entries = [...memory.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, 500);
    AsyncStorage.setItem(SIGNED_KEY, JSON.stringify(Object.fromEntries(entries))).catch(() => {});
  }, 1500);
}

/** À la déconnexion : on oublie toutes les adresses (elles sont aussi effacées du disque par cacheClearAll). */
export function resetSignedCache() {
  memory.clear();
  hydrated = null;
}

// Lu dès le lancement, sans attendre la première photo : le fil gardé en mémoire s'affiche avant toute signature, et
// la clé de cache de ma propre photo de profil (avatarStamp) doit déjà être la bonne à ce moment-là.
hydrate();

export type SignOpts = {
  /**
   * Largeur voulue en pixels pour une photo : le serveur renvoie une version réduite (un avatar de
   * 40 pt n'a pas besoin des 300 Ko de l'original). Sans effet sur les vidéos.
   */
  width?: number;
};

const isImagePath = (p: string) => /\.(jpe?g|png|webp)$/i.test(p);
const keyOf = (path: string, width?: number) => (width ? `${width}|${path}` : path);

/** Un seul chemin, avec réduction demandée au serveur quand c'est possible. */
// PIÈGE : avec `width` seul, Supabase découpe par défaut (resize « cover ») une BANDE de cette largeur sur toute la
// hauteur de l'original (un avatar carré de 1054 px devenait 200 x 1054) : les photos apparaissaient zoomées au centre.
// `resize: 'contain'` garde les proportions (1054 x 1054 -> 200 x 200). Mesuré le 21/10/2026.
async function signOneRaw(path: string, width?: number): Promise<string | null> {
  if (width && transformOk && isImagePath(path)) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, EXPIRES_IN, { transform: { width, quality: 75, resize: 'contain' } });
    if (!error && data?.signedUrl && await transformServed(data.signedUrl)) return data.signedUrl;
    // La réduction a échoué : si l'original, lui, se signe, c'est la fonction qui est indisponible.
    const plain = await supabase.storage.from(BUCKET).createSignedUrl(path, EXPIRES_IN);
    if (plain.data?.signedUrl) disableTransforms();
    return plain.data?.signedUrl ?? null;
  }
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, EXPIRES_IN);
  return data?.signedUrl ?? null;
}

// Les photos réduites ont un quota mensuel chez Supabase (100 photos d'origine dans l'offre Pro). Plafond de dépense
// activé et quota dépassé : Supabase peut les refuser (402) alors que le lien se signe sans erreur. On vérifie donc
// une fois par session qu'une photo réduite arrive vraiment ; sinon, toute la session passe aux photos d'origine,
// qui sont elles-mêmes allégées depuis la 1.0.1 (compressImage à l'envoi).
let probe: Promise<boolean> | null = null;
function transformServed(url: string): Promise<boolean> {
  if (!probe) {
    probe = fetch(url)
      .then(r => { const ok = r.status < 400 || r.status === 404; if (!ok) disableTransforms(); return ok; })
      .catch(() => true); // pas de réseau : ce n'est pas la réduction qui est en cause
  }
  return probe;
}

/**
 * Photo réduite refusée à l'affichage (quota, lien expiré) : l'adresse de la photo d'origine, neuve.
 * null si ce n'était pas une photo réduite de Reiz.
 */
export async function originalFor(url: string): Promise<string | null> {
  const m = url.match(/\/storage\/v1\/render\/image\/sign\/[^/]+\/([^?]+)/);
  if (!m) return null;
  const path = decodeURIComponent(m[1]);
  disableTransforms();
  [...memory.keys()].forEach(k => { if (k.endsWith(`|${path}`)) memory.delete(k); });
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, EXPIRES_IN);
  return data?.signedUrl ?? null;
}

/** Exécute `fn` sur chaque élément, au plus `n` à la fois. */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const x = items[i++]; await fn(x); }
  }));
}

/**
 * Signe plusieurs chemins. Une adresse déjà signée il y a moins de 18 h est réutilisée telle quelle
 * (voir plus haut) : le plus souvent aucune requête réseau n'est nécessaire.
 * Renvoie une table chemin d'origine → URL signée, pour un accès direct au rendu.
 */
export async function signMany(stored: (string | null | undefined)[], opts?: SignOpts): Promise<Record<string, string>> {
  const uniques = [...new Set(stored.filter((v): v is string => !!v))];
  if (uniques.length === 0) return {};
  await hydrate();

  const out: Record<string, string> = {};
  const missing: { original: string; path: string; width?: number }[] = [];
  uniques.forEach(original => {
    const path = toPath(original);
    const width = opts?.width && transformOk && isImagePath(path) ? opts.width : undefined;
    const hit = memory.get(keyOf(path, width));
    if (hit && Date.now() - hit.at < REUSE_MS) out[original] = hit.url;
    else missing.push({ original, path, width });
  });
  if (missing.length === 0) return out;

  const remember = (m: { original: string; path: string; width?: number }, url: string) => {
    out[m.original] = url;
    memory.set(keyOf(m.path, m.width), { url, at: Date.now() });
  };

  const plain = missing.filter(m => !m.width);
  const resized = missing.filter(m => m.width);

  // Sans réduction : une seule requête pour tout le lot.
  if (plain.length > 0) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(plain.map(m => m.path), EXPIRES_IN);
    const byPath = new Map(plain.map(m => [m.path, m]));
    (data || []).forEach(entry => {
      const m = entry.path ? byPath.get(entry.path) : undefined;
      if (m && entry.signedUrl) remember(m, entry.signedUrl);
    });
  }
  // Avec réduction : le serveur ne signe qu'un chemin à la fois, on en lance quelques-uns en parallèle.
  if (resized.length > 0) {
    await pool(resized, 10, async m => {
      const url = await signOneRaw(m.path, m.width);
      if (url) remember(m, url);
    });
  }
  persistSoon();
  return out;
}

/** Signe un chemin unique. Renvoie null si le fichier est absent ou l'accès refusé. */
export async function signOne(stored?: string | null, opts?: SignOpts): Promise<string | null> {
  if (!stored) return null;
  return (await signMany([stored], opts))[stored] ?? null;
}

/**
 * Photos de profil : la photo d'origine, signée en une seule requête pour tout le lot. Elles sont déjà allégées à
 * l'envoi (720 px, voir uploadImage) et gardées sur le téléphone par CachedImage : la version réduite par Supabase
 * coûtait une requête par photo (plus une vérification), et son quota mensuel est souvent épuisé (24/10/2026).
 */
export const signAvatars = (stored: (string | null | undefined)[]) => signMany(stored);
