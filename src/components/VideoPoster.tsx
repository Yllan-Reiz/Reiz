import { ReactNode, useEffect, useState } from 'react';
import { Image, View, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { stillAvailable, videoStill } from '../lib/videoTools';

// Image d'aperçu d'une vidéo (historique du profil, Activité, vignettes).
//
// Depuis l'audit du 30/11/2026 : une vraie image, tirée une fois du début de la vidéo (expo-video-thumbnails) puis
// gardée en mémoire. Avant, chaque aperçu ouvrait un lecteur vidéo en pause, plafonné à 8 à la fois : les 8 premières
// vidéos d'un profil gardaient 8 lecteurs vivants, et les suivantes restaient grises pour toujours (la place ne se
// libérait jamais tant que l'écran était ouvert). Une image fixe ne coûte rien une fois affichée.
// Sans le module (très vieux build) : l'ancien lecteur en pause, tel quel.

const stills = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
// Trois extractions à la fois : chacune télécharge le début d'une vidéo.
const MAX_AT_ONCE = 3;
let running = 0;
const queue: (() => void)[] = [];

function stillFor(key: string, uri: string): Promise<string | null> {
  const known = pending.get(key);
  if (known) return known;
  const job = new Promise<string | null>(resolve => {
    const run = () => {
      running += 1;
      videoStill(uri).then(s => s, () => null).then(s => {
        running -= 1;
        if (s) stills.set(key, s);
        // Échec : on pourra réessayer au prochain affichage.
        else pending.delete(key);
        resolve(s);
        queue.shift()?.();
      });
    };
    if (running < MAX_AT_ONCE) run(); else queue.push(run);
  });
  pending.set(key, job);
  return job;
}

export function VideoPoster({ uri, style, fallback }: { uri: string; style?: StyleProp<ViewStyle>; fallback?: ReactNode }) {
  if (!stillAvailable()) return <LegacyPoster uri={uri} style={style} fallback={fallback} />;
  return <StillPoster uri={uri} style={style} fallback={fallback} />;
}

function StillPoster({ uri, style, fallback }: { uri: string; style?: StyleProp<ViewStyle>; fallback?: ReactNode }) {
  // L'adresse sans son jeton : la même vidéo garde son image quand son adresse signée change.
  const key = uri.split('?')[0];
  const [still, setStill] = useState<string | null>(stills.get(key) ?? null);
  useEffect(() => {
    const known = stills.get(key);
    if (known) { setStill(known); return; }
    let alive = true;
    setStill(null);
    stillFor(key, uri).then(s => { if (alive && s) setStill(s); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <View style={style} pointerEvents="none">
      {still ? <Image source={{ uri: still }} style={StyleSheet.absoluteFill} resizeMode="cover" fadeDuration={0} /> : fallback}
    </View>
  );
}

// ---- Ancien aperçu : un lecteur en pause, plafonné à MAX_LIVE à l'écran en même temps.
const MAX_LIVE = 8;
let live = 0;

function LegacyPoster({ uri, style, fallback }: { uri: string; style?: StyleProp<ViewStyle>; fallback?: ReactNode }) {
  const [claimed] = useState(() => { if (live < MAX_LIVE) { live += 1; return true; } return false; });
  useEffect(() => () => { if (claimed) live -= 1; }, [claimed]);
  if (!claimed) return <View style={style}>{fallback}</View>;
  return <PosterPlayer uri={uri} style={style} fallback={fallback} />;
}

function PosterPlayer({ uri, style, fallback }: { uri: string; style?: StyleProp<ViewStyle>; fallback?: ReactNode }) {
  const [ready, setReady] = useState(false);
  const player = useVideoPlayer(uri, p => {
    // Un aperçu n'a besoin que de sa première image, pas de plusieurs Mo de vidéo.
    p.bufferOptions = { preferredForwardBufferDuration: 2 };
    p.muted = true;
    p.loop = false;
    p.pause();
    p.currentTime = 0.1; // force l'affichage d'une image
  });
  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }: { status: string }) => { if (status === 'readyToPlay') { setReady(true); player.pause(); } });
    return () => sub.remove();
  }, [player]);
  return (
    <View style={style} pointerEvents="none">
      {!ready && fallback}
      <VideoView
        player={player}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: ready ? 1 : 0 }}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
      />
    </View>
  );
}
