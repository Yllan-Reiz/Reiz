-- Phase 58 (16/12/2026) : la flamme calculée 100 fois plus vite.
--
-- Audit du 16/12 : flame_counts() prenait 1,4 s en moyenne (jusqu'à 3,6 s) à chaque ouverture du fil, et
-- flame_state_internal() 1 s à chaque passage de notify-moment (toutes les 5 minutes). Presque tout ce temps partait
-- dans la vérification du fuseau horaire : la liste complète des fuseaux du monde (pg_timezone_names, ~1 200 noms)
-- était relue plusieurs fois par appel. Les séances elles-mêmes se lisent en 2 ms.
--
-- Correction : safe_tz() essaie le fuseau directement et retombe sur Europe/Paris s'il est inconnu ou vide.
-- Même règle, mêmes chiffres : vérifié avant/après sur tous les comptes (même empreinte).
--
-- Retour arrière : en bas du fichier.

create or replace function public.safe_tz(p_tz text)
returns text
language plpgsql
stable
set search_path to 'public'
as $$
begin
  if p_tz is null or p_tz = '' then return 'Europe/Paris'; end if;
  perform now() at time zone p_tz;
  return p_tz;
exception when others then
  return 'Europe/Paris';
end;
$$;
revoke all on function public.safe_tz(text) from public, anon, authenticated;

create or replace function public.flame_state_internal(p_ids uuid[])
returns table (user_id uuid, flame int, days_since int)
language sql
stable
security definer
set search_path to 'public'
as $$
  with u as materialized (
    select us.id, safe_tz(us.timezone) as tz
    from users us where us.id = any(p_ids)
  ), d as (
    select distinct p.user_id, (p.created_at at time zone u.tz)::date as day, (now() at time zone u.tz)::date as today
    from updates p
    join u on u.id = p.user_id
    left join objectives o on o.id = p.objective_id
    where p.created_at > now() - interval '420 days'
      and coalesce(o.visibility, '') <> 'private'
  ), g as (
    select d.user_id, d.day, d.today, d.day - lag(d.day) over (partition by d.user_id order by d.day) as gap from d
  ), r as (
    select g.user_id, g.day, g.today,
      sum(case when g.gap is null or g.gap > 4 then 1 else 0 end) over (partition by g.user_id order by g.day) as run
    from g
  ), l as (
    select r.user_id, max(r.run) as run from r group by r.user_id
  ), s as (
    select r.user_id, count(*)::int as n, (max(r.today) - max(r.day))::int as since
    from r join l on l.user_id = r.user_id and l.run = r.run
    group by r.user_id
  )
  select s.user_id, case when s.since <= 4 then s.n else 0 end, s.since from s;
$$;
revoke all on function public.flame_state_internal(uuid[]) from public, anon, authenticated;
grant execute on function public.flame_state_internal(uuid[]) to service_role;

-- Retour arrière : recoller la définition de flame_state_internal de phase56-flamme.sql, puis
--   drop function if exists public.safe_tz(text);
