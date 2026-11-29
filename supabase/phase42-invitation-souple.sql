-- Phase 42 (30/11/2026) : le lien d'invitation fait enfin venir.
-- Constat du dashboard v22 : 9 liens partagés en 30 jours, 3 ouverts (tous celui de Laure), 0 inscription par le lien.
-- Emma s'est inscrite 2 h 14 après un clic : la fenêtre du lien différé (60 minutes) l'a ratée, elle n'a aucun ami.
--
-- 1. claim_invite : moins de 60 minutes entre le clic et l'inscription, rien ne change (amis tout de suite).
--    De 60 minutes à 24 heures : une DEMANDE d'ami de celui qui invite, que le nouvel inscrit accepte ou non
--    (carte des demandes en haut du fil, notification). Sur un réseau partagé (fac, salle), on ne lie jamais
--    d'office deux inconnus : la personne choisit. Aucune mise à jour de l'app n'est nécessaire.
-- 2. invite_preview : la page d'invitation affiche le prénom de celui qui invite (« Laure t'invite ») et son
--    @pseudo, pour le retrouver dans Amis si le lien ne suffit pas. Seul qui a le lien (code secret) le voit.

create or replace function public.claim_invite()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text := request_net_hash();
  v_codes text[];
  v_inviter uuid;
  v_name text;
  v_f record;
begin
  if v_uid is null or v_hash is null then return jsonb_build_object('status', 'none'); end if;
  if not exists (select 1 from users where id = v_uid) then return jsonb_build_object('status', 'no_profile'); end if;
  if not exists (select 1 from users where id = v_uid and created_at > now() - interval '2 hours') then
    return jsonb_build_object('status', 'none');
  end if;

  -- Clic récent : comme avant, amis tout de suite.
  select array_agg(distinct code) into v_codes from invite_clicks
  where net_hash = v_hash and claimed_by is null and created_at > now() - interval '60 minutes';
  if v_codes is not null and array_length(v_codes, 1) = 1 then
    update invite_clicks set claimed_by = v_uid, claimed_at = now()
    where net_hash = v_hash and code = v_codes[1] and claimed_by is null;
    return accept_invite(v_codes[1], 'deferred');
  end if;
  if v_codes is not null then return jsonb_build_object('status', 'none'); end if; -- plusieurs liens : on ne devine pas

  -- Clic plus ancien (24 h au plus) : une demande d'ami, que la personne accepte elle-même.
  select array_agg(distinct code) into v_codes from invite_clicks
  where net_hash = v_hash and claimed_by is null and created_at > now() - interval '24 hours';
  if v_codes is null or array_length(v_codes, 1) <> 1 then return jsonb_build_object('status', 'none'); end if;
  select user_id into v_inviter from invite_codes where code = v_codes[1];
  if v_inviter is null or v_inviter = v_uid then return jsonb_build_object('status', 'none'); end if;
  if exists (select 1 from blocks
             where (blocker_id = v_inviter and blocked_id = v_uid) or (blocker_id = v_uid and blocked_id = v_inviter)) then
    return jsonb_build_object('status', 'none');
  end if;
  update invite_clicks set claimed_by = v_uid, claimed_at = now()
  where net_hash = v_hash and code = v_codes[1] and claimed_by is null;
  select id, status into v_f from friendships
  where least(requester_id, receiver_id) = least(v_uid, v_inviter)
    and greatest(requester_id, receiver_id) = greatest(v_uid, v_inviter)
  limit 1;
  select split_part(full_name, ' ', 1) into v_name from users where id = v_inviter;
  if v_f.id is not null then return jsonb_build_object('status', 'none'); end if; -- déjà lié, ou refusé : on n'y touche pas
  insert into friendships (requester_id, receiver_id, status) values (v_inviter, v_uid, 'pending');
  -- Mesure : une demande, pas encore une amitié (invite_accepted reste réservé aux amitiés faites par le lien).
  insert into events (user_id, name, screen, props) values
    (v_uid, 'invite_requested', 'onboarding', jsonb_build_object('role', 'invitee', 'via', 'deferred')),
    (v_inviter, 'invite_requested', 'onboarding', jsonb_build_object('role', 'inviter', 'via', 'deferred'));
  return jsonb_build_object('status', 'requested', 'name', v_name);
end $$;

revoke all on function public.claim_invite() from public, anon;
grant execute on function public.claim_invite() to authenticated;

create or replace function public.invite_preview(p_code text)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object('name', split_part(u.full_name, ' ', 1), 'username', u.username)
  from invite_codes c join users u on u.id = c.user_id
  where c.code = lower(trim(coalesce(p_code, ''))) and coalesce(u.full_name, '') <> '';
$$;

revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;
