-- Phase 56 (12/12/2026) : la flamme qui compte.
--
-- Demande de Yllan : « la flamme doit changer et on doit avoir un chiffre qui augmente quand on continue de poster,
-- comme sur Snapchat », six flammes aux paliers 5, 15, 25, 50, 75, 100 (l'app choisit l'image, voir
-- src/lib/flameCount.ts).
--
-- Règle (validée le 12/12 sur maquette) : le chiffre compte les séances postées d'affilée, une séance = un jour (à
-- l'heure de la personne) avec au moins un post. On a droit à 3 jours sans poster d'affilée : entre deux séances, au
-- plus 4 jours d'écart. Le 4e jour sans poster, la flamme vit encore jusqu'à minuit (c'est le jour où le rendez-vous
-- prévient « Ta flamme de 23 s'éteint ce soir »), puis elle repart de zéro.
-- Les séances d'un objectif « Privé » ne comptent pas (comme au défi des promos).
--
-- Contenu :
--   flame_state_internal(ids)   le calcul, pour le serveur seulement (notify-moment)
--   flame_counts()              pour l'app : la flamme de la personne connectée et de ses amis
--
-- Retour arrière : en bas du fichier.

create or replace function public.flame_state_internal(p_ids uuid[])
returns table (user_id uuid, flame int, days_since int)
language sql
stable
security definer
set search_path to 'public'
as $$
  with u as (
    select us.id,
      case when exists (select 1 from pg_timezone_names z where z.name = us.timezone) then us.timezone else 'Europe/Paris' end as tz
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

-- Pour l'app : soi et ses amis (amitiés acceptées). Les autres n'apparaissent pas : pas de flamme à côté d'eux.
create or replace function public.flame_counts()
returns table (user_id uuid, flame int, days_since int)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return; end if;
  return query
    select * from flame_state_internal(array(
      select v_uid
      union
      select case when f.requester_id = v_uid then f.receiver_id else f.requester_id end
      from friendships f
      where f.status = 'accepted' and (f.requester_id = v_uid or f.receiver_id = v_uid)
    ));
end;
$$;
revoke all on function public.flame_counts() from public, anon;
grant execute on function public.flame_counts() to authenticated;

-- Retour arrière :
--   drop function if exists public.flame_counts();
--   drop function if exists public.flame_state_internal(uuid[]);
-- (et FEATURES.flameCount à false dans l'app : l'ancienne flamme rouge revient)
