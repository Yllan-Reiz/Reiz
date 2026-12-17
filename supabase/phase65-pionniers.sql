-- Phase 65 (17/12/2026) : le badge « Pionnier » des premiers membres de Reiz.
-- Demande de Yllan : « créer des badges pour les personnes qui étaient là au début, donc les comptes bêta test,
-- juste pour eux ». Règle choisie le 17/12 : les comptes créés AVANT LE 10/10/2026 (sortie sur l'App Store), sans
-- les deux comptes de test (applereview, testuser). Le badge ne se gagne plus : la liste est fermée.
--
-- Même modèle que les ambassadeurs (phase 45) : une table à part, que l'app ne peut que LIRE. Une colonne sur
-- `users` aurait permis à un membre de se nommer pionnier lui-même. Sans cette table, l'app ne plante pas :
-- personne n'a le badge (src/lib/pioneers.ts).

create table if not exists public.pioneers (
  user_id uuid primary key references public.users(id) on delete cascade,
  since timestamptz not null default now()
);

alter table public.pioneers enable row level security;

drop policy if exists pioneers_select on public.pioneers;
create policy pioneers_select on public.pioneers
  for select to authenticated using (true);

revoke all on public.pioneers from anon, authenticated;
grant select on public.pioneers to authenticated;

insert into public.pioneers (user_id)
select u.id from public.users u
where u.created_at < '2026-10-10'
  and u.username not in ('applereview', 'testuser')
on conflict (user_id) do nothing;

-- Vérification : le nombre de pionniers (14 le 17/12/2026).
select count(*) from public.pioneers;

-- Ajouter un pionnier oublié (pseudo sans @) :
--   insert into public.pioneers (user_id) select id from public.users where username = 'pseudo' on conflict do nothing;
