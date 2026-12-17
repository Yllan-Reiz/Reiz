-- Phase 61 (17/12/2026) : archiver un post au lieu de le supprimer, comme sur Instagram.
-- Un post archivé n'est plus visible que par son auteur : il quitte le fil, les profils et la découverte.
-- Il compte toujours pour la flamme, les défis et les badges (la séance a bien eu lieu) : les calculs côté serveur
-- (flame_state_internal, challenge_board_for) lisent la table sans passer par la règle de lecture, rien n'y change.

alter table public.updates add column if not exists archived_at timestamptz;

-- Lecture : l'auteur voit tout ; les autres seulement les posts non archivés.
create or replace function public.can_see_update(p_update_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1 from updates u
    left join objectives o on o.id = u.objective_id
    where u.id = p_update_id
      and (
        u.user_id = auth.uid()
        or (
          u.archived_at is null
          and (
            (o.id is not null and o.visibility = 'public')
            or (o.id is not null and o.visibility = 'friends' and public.is_friend(auth.uid(), u.user_id))
            or (o.id is not null and o.visibility = 'close' and public.is_close(u.user_id, auth.uid()))
            or (o.id is null and public.is_friend(auth.uid(), u.user_id))
          )
          and not exists (
            select 1 from blocks b
            where (b.blocker_id = auth.uid() and b.blocked_id = u.user_id)
               or (b.blocker_id = u.user_id and b.blocked_id = auth.uid())
          )
        )
      )
  );
$function$;

-- Découverte : la vignette d'un inconnu ne montre jamais un post archivé.
create or replace function public.discover_feed(p_limit integer default 20, p_only_mutual boolean default false)
 returns table(id uuid, user_id uuid, full_name text, username text, avatar_url text, created_at timestamp with time zone, blurhash text, is_video boolean, request_sent boolean, mutual_count integer, mutual_name text)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with me as (select auth.uid() as id),
  my_friends as (
    select case when f.requester_id = (select id from me) then f.receiver_id else f.requester_id end as fid
    from public.friendships f
    where f.status = 'accepted' and (select id from me) in (f.requester_id, f.receiver_id)
  ),
  last_post as (
    select distinct on (u.user_id) u.id, u.user_id, u.created_at, u.blurhash, u.photo_url
    from public.updates u
    join public.objectives o on o.id = u.objective_id
    where u.created_at > now() - interval '30 days'
      and o.visibility in ('friends', 'public')
      and u.archived_at is null
    order by u.user_id, (u.blurhash is not null) desc, u.created_at desc
  ),
  mutual as (
    select lp.user_id,
           count(*)::int as n,
           (array_agg(split_part(coalesce(nullif(mu.full_name, ''), mu.username), ' ', 1) order by mu.full_name))[1] as name
    from last_post lp
    join public.friendships f on f.status = 'accepted' and lp.user_id in (f.requester_id, f.receiver_id)
    join my_friends m on m.fid = case when f.requester_id = lp.user_id then f.receiver_id else f.requester_id end
    join public.users mu on mu.id = m.fid
    group by lp.user_id
  )
  select lp.id, lp.user_id, us.full_name, us.username, us.avatar_url, lp.created_at, lp.blurhash,
         coalesce(lp.photo_url ~* '\.(mp4|mov|m4v|webm)(\?|$)', false) as is_video,
         exists (select 1 from public.friendships f
                 where f.requester_id = (select id from me) and f.receiver_id = lp.user_id and f.status = 'pending') as request_sent,
         coalesce(mu.n, 0) as mutual_count, mu.name as mutual_name
  from last_post lp
  join public.users us on us.id = lp.user_id
  left join mutual mu on mu.user_id = lp.user_id
  where (select id from me) is not null
    and lp.user_id <> (select id from me)
    and us.discoverable is not false
    and us.in_discover
    and not exists (select 1 from my_friends m where m.fid = lp.user_id)
    and not exists (select 1 from public.friendships f
                    where f.status = 'pending' and f.requester_id = lp.user_id and f.receiver_id = (select id from me))
    and not exists (select 1 from public.blocks b
                    where (b.blocker_id = (select id from me) and b.blocked_id = lp.user_id)
                       or (b.blocker_id = lp.user_id and b.blocked_id = (select id from me)))
    and (not p_only_mutual or mu.n > 0)
  order by /* phase 47 */ (coalesce(mu.n, 0) > 0) desc, (select count(*) from public.updates ap join public.objectives ao on ao.id = ap.objective_id where ap.user_id = lp.user_id and ap.created_at > now() - interval '30 days' and ao.visibility in ('friends', 'public')) desc, lp.created_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 30);
$function$;
