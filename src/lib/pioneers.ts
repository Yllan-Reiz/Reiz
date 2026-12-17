import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { cacheGet, cacheSet } from './cache';

// Les pionniers de Reiz (17/12/2026) : les membres de la bêta, inscrits avant la sortie sur l'App Store (10/10/2026).
// Ils portent le badge « Pionnier », qui ne se gagne plus. La liste est tenue dans la table `pioneers` (phase 65) :
// l'app ne fait que la lire. Table absente ou réseau coupé : la liste d'avant (vide au premier lancement).

const CACHE_KEY = 'pioneers';
const CACHE_MS = 90 * 24 * 3600 * 1000;
const FRESH_MS = 6 * 3600 * 1000;

const ids = new Set<string>();
const listeners = new Set<() => void>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

function setIds(next: string[]) {
  ids.clear();
  next.forEach(id => ids.add(id));
  listeners.forEach(l => l());
}

export const isPioneer = (userId?: string | null) => !!userId && ids.has(userId);

async function load(): Promise<void> {
  if (!loadedAt) {
    const saved = await cacheGet<string[]>(CACHE_KEY, CACHE_MS).catch(() => null);
    if (saved && !ids.size) setIds(saved);
  }
  if (Date.now() - loadedAt < FRESH_MS) return;
  const { data, error } = await supabase.from('pioneers').select('user_id');
  if (error || !data) return;
  loadedAt = Date.now();
  const next = data.map((r: { user_id: string }) => r.user_id);
  setIds(next);
  cacheSet(CACHE_KEY, next);
}

/** Vrai si ce membre est un pionnier. La liste se charge une fois pour toute l'app. */
export function usePioneer(userId?: string | null): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick(n => n + 1);
    listeners.add(l);
    if (!loading) loading = load().catch(() => {}).finally(() => { loading = null; });
    return () => { listeners.delete(l); };
  }, []);
  return isPioneer(userId);
}
