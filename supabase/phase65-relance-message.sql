-- Phase 65 (17/12/2026) : la relance avec un message, et le retour à celui qui relance.
--
-- 1. nudge_friend accepte un message court (phrase toute prête ou écrite à la main), gardé dans `preview` :
--    la notification devient « Yllan te relance 💪 » + « "9 jours sans séance, tu fais quoi ?" ».
--    Les anciennes versions de l'app appellent nudge_friend(p_friend) seul : le message est facultatif.
-- 2. Quand un ami relancé poste dans les 48 heures, celui qui l'a relancé reçoit « Laure a posté après ta relance »
--    (type nudge_answered, une seule fois par relance). C'est ce qui donne envie de relancer encore.

drop function if exists public.nudge_friend(uuid);

create or replace function public.nudge_friend(p_friend uuid, p_message text default null)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  me uuid := auth.uid();
  msg text := nullif(btrim(regexp_replace(coalesce(p_message, ''), '\s+', ' ', 'g')), '');
begin
  if me is null then return 'auth'; end if;
  if p_friend is null or p_friend = me or not public.is_friend(me, p_friend) or public.is_blocked(me, p_friend) then
    return 'not_friend';
  end if;
  insert into notifications (recipient_id, actor_id, type, preview, dedupe_key)
  values (p_friend, me, 'nudge', left(msg, 120),
          'nudge:' || me || ':' || p_friend || ':' || to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'))
  on conflict (dedupe_key) do nothing;
  if not found then return 'already'; end if;
  return 'sent';
end $$;

revoke all on function public.nudge_friend(uuid, text) from public, anon;
grant execute on function public.nudge_friend(uuid, text) to authenticated;

create or replace function public.nudge_answered_on_update()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare vis text;
begin
  select visibility into vis from objectives where id = new.objective_id;
  if vis = 'private' then return new; end if;
  insert into notifications (recipient_id, actor_id, type, update_id, objective_id, dedupe_key)
  -- Une seule fois par relance : la plus récente de chaque ami compte, et seul le premier post qui suit la « répond ».
  select distinct on (n.actor_id) n.actor_id, new.user_id, 'nudge_answered', new.id, new.objective_id, 'nudge_answered:' || n.id
  from notifications n
  where n.type = 'nudge'
    and n.recipient_id = new.user_id
    and n.actor_id is not null
    and n.created_at > now() - interval '48 hours'
    and public.is_friend(n.actor_id, new.user_id)
    and not public.is_blocked(n.actor_id, new.user_id)
    and (vis is distinct from 'close' or public.is_close(new.user_id, n.actor_id))
  order by n.actor_id, n.created_at desc
  on conflict (dedupe_key) do nothing;
  return new;
end $$;

revoke all on function public.nudge_answered_on_update() from public, anon, authenticated;

drop trigger if exists nudge_answered_on_update on public.updates;
create trigger nudge_answered_on_update after insert on public.updates
  for each row execute function public.nudge_answered_on_update();
