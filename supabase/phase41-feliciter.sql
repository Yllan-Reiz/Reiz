-- Phase 41 (29/11/2026, idée de Yllan) : féliciter un ami qui vient de tenir son objectif.
-- La carte « Objectif terminé » du fil (CircleWinsCard) n'offrait aucune interaction : on la voyait, on ne pouvait rien
-- dire à la personne. Désormais une rangée de réactions (👏 🔥 🏆 💪) envoie « Eli te félicite 👏 » à l'ami.
--
-- congratulate_win(p_objective, p_emoji) : notification de type 'congrats' (poussée par le webhook send-push).
--   seulement un ami, jamais soi-même, jamais quelqu'un de bloqué
--   seulement un objectif terminé, que je peux voir (pas privé)
--   une seule fois par objectif et par ami (dedupe_key) : un deuxième appui répond 'already'
-- Réponses : 'sent', 'already', 'not_friend', 'not_found', 'auth'.

create or replace function public.congratulate_win(p_objective uuid, p_emoji text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  owner uuid;
  emoji text := left(coalesce(nullif(trim(p_emoji), ''), '👏'), 8);
begin
  if me is null then return 'auth'; end if;
  select o.user_id into owner
  from objectives o
  where o.id = p_objective and o.is_completed and coalesce(o.visibility, 'friends') <> 'private';
  if owner is null then return 'not_found'; end if;
  if owner = me or not public.is_friend(me, owner) or public.is_blocked(me, owner) then
    return 'not_friend';
  end if;
  insert into notifications (recipient_id, actor_id, type, objective_id, emoji, dedupe_key)
  values (owner, me, 'congrats', p_objective, emoji, 'congrats:' || me || ':' || p_objective)
  on conflict (dedupe_key) do nothing;
  if not found then return 'already'; end if;
  return 'sent';
end $$;

revoke all on function public.congratulate_win(uuid, text) from public, anon;
grant execute on function public.congratulate_win(uuid, text) to authenticated;

-- Ce que j'ai déjà envoyé (la base ne me laisse lire que les notifications que je REÇOIS) : pour afficher
-- « Tu as félicité Eli » sur la carte, même après avoir réinstallé l'app.
create or replace function public.my_congrats(p_objectives uuid[])
returns table (objective_id uuid, emoji text)
language sql
security definer
set search_path = public
stable
as $$
  select n.objective_id, n.emoji
  from notifications n
  where n.actor_id = auth.uid() and n.type = 'congrats' and n.objective_id = any(p_objectives);
$$;

revoke all on function public.my_congrats(uuid[]) from public, anon;
grant execute on function public.my_congrats(uuid[]) to authenticated;
