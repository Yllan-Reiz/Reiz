-- Phase 63 (17/12/2026) : relire les accusés de réception des notifications (audit du 16/12, point 18).
-- Chaque notification acceptée par Expo laisse ici son numéro de ticket et le jeton du téléphone. Un quart d'heure
-- plus tard, notify-moment (toutes les 5 minutes) demande à Expo l'accusé ; si le téléphone n'existe plus (app
-- supprimée), le jeton est oublié et on arrête d'y envoyer. Les tickets relus, ou de plus d'un jour, sont effacés.
-- Seules les fonctions du serveur y touchent (clé de service) : aucune règle de lecture pour les membres.
create table if not exists public.push_tickets (
  id text primary key,
  token text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_tickets_created_at on public.push_tickets (created_at);
alter table public.push_tickets enable row level security;
revoke all on public.push_tickets from anon, authenticated;

-- Audit du 16/12, point 2 : l'app compte la semaine du défi du lundi au dimanche, le serveur à partir du jour de départ.
-- Un défi parti un mercredi afficherait de faux « jours restants ». La base refuse désormais un défi qui ne part pas
-- un lundi (aucun défi n'existe encore, rien n'est touché).
alter table public.circle_challenges drop constraint if exists circle_challenges_starts_monday;
alter table public.circle_challenges add constraint circle_challenges_starts_monday check (extract(isodow from starts_on) = 1);
