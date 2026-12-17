import { memoGet, memoSet } from './cache';

// Profil d'un ami ouvert en quelques millisecondes (17/12/2026, demande de Yllan) : là où on touche quelqu'un (fil,
// cercle), on note son nom et sa photo déjà affichés. Le profil s'ouvre aussitôt avec eux, le reste arrive ensuite.

export type PersonSeed = { full_name?: string | null; username?: string | null; avatar_url?: string | null };

export function seedPerson(id: string | null | undefined, p: PersonSeed) {
  if (!id) return;
  const prev = memoGet<PersonSeed>(`person:${id}`) || {};
  memoSet(`person:${id}`, { ...prev, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v)) });
}

export function personSeed(id: string): PersonSeed | null {
  return memoGet<PersonSeed>(`person:${id}`);
}
