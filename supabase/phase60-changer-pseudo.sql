-- Phase 60 (17/12/2026) : changer son @pseudo, une fois tous les 30 jours (Snapchat : une fois par an).
--
--   users.username_changed_at   date du dernier changement fait par le membre
--   username_history            les anciens pseudos : un lien ?ref=ancien mène encore au bon profil, et un ancien
--                               pseudo reste réservé 30 jours à son propriétaire (personne ne le reprend pour se
--                               faire passer pour lui)
--   change_username(p_new)      le seul chemin pour le membre : format, disponibilité, délai, historique
--   users_username_guard        empêche de contourner le délai en écrivant directement dans users. Restent permis :
--                               la fonction ci-dessus, le serveur (pas de membre connecté), et le remplacement d'un
--                               pseudo de secours (« athlete », « user1234 ») à l'accueil (WelcomeFlow).
--
-- Retour arrière : en bas du fichier.

alter table public.users add column if not exists username_changed_at timestamptz;

create table if not exists public.username_history (
  old_username text not null,
  user_id uuid not null references public.users(id) on delete cascade,
  changed_at timestamptz not null default now(),
  primary key (old_username, user_id)
);
create index if not exists username_history_old_idx on public.username_history (lower(old_username));
alter table public.username_history enable row level security;
-- Les pseudos sont publics (profils, liens) : un ancien pseudo se lit comme un pseudo actuel.
drop policy if exists username_history_read on public.username_history;
create policy username_history_read on public.username_history for select to authenticated using (true);
grant select on public.username_history to authenticated;

create or replace function public.users_username_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.username is distinct from old.username
     and auth.uid() is not null
     and coalesce(current_setting('reiz.username_rpc', true), '') <> '1'
     and old.username !~ '^(athlete|user)[0-9]*$' then
    raise exception 'username_locked' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists users_username_guard on public.users;
create trigger users_username_guard before update of username on public.users
  for each row execute function public.users_username_guard();

create or replace function public.change_username(p_new text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_new text := lower(btrim(regexp_replace(coalesce(p_new, ''), '^@+', '')));
  v_old text;
  v_last timestamptz;
begin
  if v_uid is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  select username, username_changed_at into v_old, v_last from users where id = v_uid;
  if v_old is null then return jsonb_build_object('status', 'no_profile'); end if;
  if v_new = v_old then return jsonb_build_object('status', 'same'); end if;
  -- 3 à 20 caractères : lettres sans accent, chiffres, point et tiret bas ; ni point au début, ni à la fin, ni deux de suite.
  if v_new !~ '^[a-z0-9._]{3,20}$' or v_new ~ '^\.|\.$|\.\.' then
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_last is not null and v_last > now() - interval '30 days' then
    return jsonb_build_object('status', 'too_soon', 'next', v_last + interval '30 days');
  end if;
  if exists (select 1 from users where lower(username) = v_new and id <> v_uid)
     or exists (select 1 from username_history h where lower(h.old_username) = v_new and h.user_id <> v_uid and h.changed_at > now() - interval '30 days') then
    return jsonb_build_object('status', 'taken');
  end if;
  perform set_config('reiz.username_rpc', '1', true);
  update users set username = v_new, username_changed_at = now() where id = v_uid;
  perform set_config('reiz.username_rpc', '', true);
  insert into username_history (old_username, user_id) values (v_old, v_uid)
    on conflict (old_username, user_id) do update set changed_at = now();
  return jsonb_build_object('status', 'ok', 'username', v_new, 'next', now() + interval '30 days');
exception when unique_violation then
  return jsonb_build_object('status', 'taken');
end $$;

revoke all on function public.change_username(text) from public, anon;
grant execute on function public.change_username(text) to authenticated;

-- Retour arrière :
--   drop function if exists public.change_username(text);
--   drop trigger if exists users_username_guard on public.users;
--   drop function if exists public.users_username_guard();
--   drop table if exists public.username_history;
--   alter table public.users drop column if exists username_changed_at;
