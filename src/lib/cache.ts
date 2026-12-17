import AsyncStorage from '@react-native-async-storage/async-storage';

// Petite mémoire locale : on affiche d'abord ce qu'on avait la dernière fois, puis on rafraîchit
// en arrière-plan. C'est ce qui fait que l'app « est déjà là » dès l'ouverture, sans attendre le réseau.

const PREFIX = 'reiz.cache.';

/** Relit une valeur gardée depuis moins de `maxAgeMs`. Renvoie null si absente, trop vieille ou illisible. */
export async function cacheGet<T>(key: string, maxAgeMs: number): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const { at, v } = JSON.parse(raw);
    return Date.now() - at <= maxAgeMs ? (v as T) : null;
  } catch {
    return null;
  }
}

export function cacheSet(key: string, value: unknown): void {
  AsyncStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v: value })).catch(() => {});
}

// Mémoire vive (le temps que l'app reste ouverte) : pour ce qui doit s'afficher sans attendre
// même la lecture du téléphone. Vidée à la déconnexion comme le reste.
const memo = new Map<string, unknown>();
export function memoGet<T>(key: string): T | null { return (memo.get(key) as T) ?? null; }
export function memoSet(key: string, value: unknown): void { memo.set(key, value); }
export function memoClear(key?: string): void { if (key) memo.delete(key); else memo.clear(); }

/** À la déconnexion : rien de ce compte ne doit rester affiché pour le suivant. */
export async function cacheClearAll(): Promise<void> {
  memo.clear();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const mine = keys.filter(k => k.startsWith(PREFIX) || k.startsWith('reiz.signed.'));
    if (mine.length) await AsyncStorage.multiRemove(mine);
  } catch {}
}
