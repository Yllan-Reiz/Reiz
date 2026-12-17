-- Phase 64 (17/12/2026) : la flamme d'un ami ne compte ses séances « Cercle proche » que pour qui en fait partie.
-- Avant, flame_counts() comptait tous les posts non privés : quelqu'un hors du cercle proche voyait une flamme
-- plus grande que les séances qu'il pouvait voir. La flamme de chacun pour lui-même ne change pas.
-- flame_state_internal (rappels, widget, notifications) reste tel quel : c'est le point de vue du propriétaire.

create or replace function public.flame_state_seen(p_ids uuid[], p_viewer uuid)
returns table(user_id uuid, flame integer, days_since integer)
language sql stable security definer set search_path to 'public'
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
      and (coalesce(o.visibility, '') <> 'close'
           or p.user_id = p_viewer
           or exists (select 1 from close_friends c where c.owner_id = p.user_id and c.friend_id = p_viewer))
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
revoke all on function public.flame_state_seen(uuid[], uuid) from public, anon, authenticated;

create or replace function public.flame_counts()
returns table(user_id uuid, flame integer, days_since integer)
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return; end if;
  return query
    select * from flame_state_seen(array(
      select v_uid
      union
      select case when f.requester_id = v_uid then f.receiver_id else f.requester_id end
      from friendships f
      where f.status = 'accepted' and (f.requester_id = v_uid or f.receiver_id = v_uid)
    ), v_uid);
end;
$$;
