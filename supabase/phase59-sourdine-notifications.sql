-- Phase 59 (16/12/2026) : sourdine d'un ami, notifications réglables une par une, pause des notifications.
--
-- Demande de Yllan après le comparatif des réseaux (Instagram, Strava, Snapchat) :
--   muted_users      les amis mis en sourdine : leurs séances quittent mon fil et ne me sonnent plus. Ils restent amis
--                    et ne sont pas prévenus. Seul celui qui a mis la sourdine voit la ligne.
--   notif_settings   les familles de notifications coupées (off) et la pause (paused_until). Une ligne par membre,
--                    lisible par lui seul. Pas de ligne = tout est allumé.
-- Les familles (voir supabase/functions/_shared/push.ts, notifAllowed) :
--   reactions   réactions, commentaires, réponses, j'aime sur un commentaire, félicitations
--   posts       séances des amis, duos, arrivée d'un ami à la salle
--   friends     demandes d'ami, ami accepté, ami arrivé sur Reiz
--   reminders   rappels de séance (rendez-vous), relances
--   challenges  défis entre amis et défi des promos
-- Les « Encouragements » gardent leur réglage d'avant (users.notif_encouragement).
--
-- Retour arrière : en bas du fichier.

create table if not exists public.muted_users (
  user_id uuid not null references public.users(id) on delete cascade,
  muted_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, muted_id),
  check (user_id <> muted_id)
);
create index if not exists muted_users_muted_idx on public.muted_users (muted_id);
alter table public.muted_users enable row level security;
drop policy if exists muted_users_own on public.muted_users;
create policy muted_users_own on public.muted_users
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant select, insert, delete on public.muted_users to authenticated;

create table if not exists public.notif_settings (
  user_id uuid primary key references public.users(id) on delete cascade,
  off text[] not null default '{}',
  paused_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.notif_settings enable row level security;
drop policy if exists notif_settings_own on public.notif_settings;
create policy notif_settings_own on public.notif_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant select, insert, update on public.notif_settings to authenticated;

-- Retour arrière :
--   drop table if exists public.notif_settings;
--   drop table if exists public.muted_users;
-- (les fonctions retombent toutes seules sur « tout est allumé » quand les tables manquent)
