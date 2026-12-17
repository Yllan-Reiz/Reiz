import { useEffect, useState } from 'react';
import { currentUser, supabase } from './supabase';
import { cacheGet, cacheSet } from './cache';
import { clearWidgetFlame, setWidgetFlame } from '../../modules/reiz-widget';

// La flamme qui compte (12/12/2026). Demande de Yllan : « la flamme doit changer et on doit avoir un chiffre qui
// augmente quand on continue de poster, comme sur Snapchat », avec six flammes, de gauche à droite :
//   1 : 5 à 14   2 : 15 à 24   3 : 25 à 49   4 : 50 à 74   5 : 75 à 99   6 : 100 et plus
// De 1 à 4, une flamme grise : on a déjà quelque chose à perdre dès la première séance.
//
// Règle (validée par Yllan le 12/12 sur maquette, calcul en base : supabase/phase56-flamme.sql) : le chiffre compte les séances postées d'affilée (un jour avec au moins un
// post = une séance). On a droit à 3 jours sans poster d'affilée ; le 4e, la flamme s'éteint et repart de zéro.
// Mesure du 12/12 sur les vraies séances : 14 flammes allumées avec cette règle, record à 40 ; avec une flamme par
// jour comme Snapchat, 7 flammes, record à 4.

export const FLAME_STEPS = [5, 15, 25, 50, 75, 100];

export const FLAME_IMAGES = [
  require('../../assets/flammes/flamme-0.png'),
  require('../../assets/flammes/flamme-1.png'),
  require('../../assets/flammes/flamme-2.png'),
  require('../../assets/flammes/flamme-3.png'),
  require('../../assets/flammes/flamme-4.png'),
  require('../../assets/flammes/flamme-5.png'),
  require('../../assets/flammes/flamme-6.png'),
];

/** -1 : pas de flamme ; 0 : la grise (1 à 4) ; 1 à 6 : les flammes de couleur. */
export function flameTier(n: number): number {
  if (!n || n < 1) return -1;
  return FLAME_STEPS.filter(s => n >= s).length;
}

/** Le prochain palier, ou null tout en haut. */
export const nextFlameStep = (n: number): number | null => FLAME_STEPS.find(s => s > n) ?? null;

// Le magasin : la flamme de la personne connectée et de ses amis (flame_counts, phase 56), gardée aussi sur le
// téléphone pour un affichage immédiat à l'ouverture. Les autres membres n'ont pas de flamme affichée.
const counts = new Map<string, number>();
const listeners = new Set<() => void>();
let loadedFor: string | null = null;
let loadedAt = 0;
const emit = () => { listeners.forEach(l => l()); };

export function resetFlameCounts() { counts.clear(); loadedFor = null; loadedAt = 0; emit(); clearWidgetFlame(); }

/** Charge les flammes : d'abord celles gardées sur le téléphone, puis le calcul du serveur (5 minutes de cache). */
export async function loadFlameCounts(force = false): Promise<void> {
  const user = await currentUser();
  if (!user) return;
  if (loadedFor !== user.id) {
    counts.clear();
    const saved = await cacheGet<[string, number][]>(`flameCounts.${user.id}`, 7 * 24 * 3600 * 1000).catch(() => null);
    (saved || []).forEach(([id, n]) => counts.set(id, n));
    loadedFor = user.id;
    loadedAt = 0;
    emit();
  }
  if (!force && Date.now() - loadedAt < 5 * 60 * 1000) return;
  loadedAt = Date.now();
  const { data, error } = await supabase.rpc('flame_counts');
  // Réseau ou base pas encore à jour : on garde ce qu'on savait.
  if (error || !Array.isArray(data) || loadedFor !== user.id) { loadedAt = 0; return; }
  counts.clear();
  data.forEach((r: any) => { if (r?.user_id && r.flame > 0) counts.set(r.user_id, r.flame); });
  cacheSet(`flameCounts.${user.id}`, [...counts.entries()]);
  emit();
  syncWidget(data.find((r: any) => r?.user_id === user.id));
}

/** Séances d'affilée de cette personne (0 : pas de flamme). Se met à jour tout seul. */
export function useFlameCount(userId?: string | null): number {
  const [n, setN] = useState(() => (userId ? counts.get(userId) ?? 0 : 0));
  useEffect(() => {
    const sync = () => setN(userId ? counts.get(userId) ?? 0 : 0);
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, [userId]);
  return n;
}

// Le widget de la flamme (17/12/2026, modules/reiz-widget) : le chiffre et le jour de la dernière séance. Le widget
// en déduit seul les jours suivants (« Encore 3 jours pour poster », « S'éteint ce soir », éteinte), même appli fermée.
function syncWidget(row: any) {
  const since = Number(row?.days_since);
  if (!row || !Number.isFinite(since)) { setWidgetFlame(0, ''); return; }
  const d = new Date();
  d.setDate(d.getDate() - since);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  setWidgetFlame(Math.max(0, Number(row.flame) || 0), day);
}
