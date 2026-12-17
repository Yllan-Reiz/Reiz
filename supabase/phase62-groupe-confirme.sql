-- Phase 62 (17/12/2026) : un lien de groupe retrouvé « au réseau » demande confirmation avant de faire entrer.
-- Avant : quelqu'un qui installait Reiz sur le même wifi (celui d'une école) dans l'heure où un camarade avait touché
-- le lien du groupe entrait d'office dans le groupe et devenait ami avec tous ses membres (audit du 16/12, point 1).
-- Maintenant : claim_invite répond « group_offer » avec le nom du groupe, sans rien faire. L'app demande
-- « Rejoindre BDS ENSEA ? » ; sur oui, claim_group_invite prend le clic et fait entrer. Sur non, rien ne change et
-- le clic reste au camarade qui l'a vraiment touché.
-- Une ancienne app qui reçoit « group_offer » ne le connaît pas : elle n'affiche rien et ne fait entrer personne.
-- Les liens perso (amis) ne changent pas. Le lien de groupe touché avec l'app déjà installée non plus (accept_invite).

create or replace function public.claim_invite()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_hash text := request_net_hash();
  v_codes text[];
  v_inviter uuid;
  v_name text;
  v_f record;
  v_g record;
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
    select g.id, g.name, g.code into v_g from circle_groups g where g.code = v_codes[1];
    if v_g.id is not null then
      -- Déjà dedans (deuxième appel de l'app) : on renvoie l'état du groupe.
      if exists (select 1 from circle_group_members m where m.group_id = v_g.id and m.user_id = v_uid) then
        return accept_invite(v_codes[1], 'deferred');
      end if;
      -- Phase 62 : on propose, on ne fait pas entrer. Le clic reste libre tant que la personne n'a pas dit oui.
      return jsonb_build_object('status', 'group_offer', 'code', v_g.code,
        'group', jsonb_build_object('name', v_g.name,
                                    'members', (select count(*) from circle_group_members m where m.group_id = v_g.id)));
    end if;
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
  if v_f.id is not null then return jsonb_build_object('status', 'none'); end if;
  insert into friendships (requester_id, receiver_id, status) values (v_inviter, v_uid, 'pending');
  insert into events (user_id, name, screen, props) values
    (v_uid, 'invite_requested', 'onboarding', jsonb_build_object('role', 'invitee', 'via', 'deferred')),
    (v_inviter, 'invite_requested', 'onboarding', jsonb_build_object('role', 'inviter', 'via', 'deferred'));
  return jsonb_build_object('status', 'requested', 'name', v_name);
end $function$;

-- Oui à « Rejoindre ce groupe ? » : prend un clic de ce groupe sur mon réseau (un seul, les camarades gardent le
-- leur) et fait entrer. Sans clic récent sur ce réseau, rien : cette fonction n'ouvre pas les groupes à tout le monde.
create or replace function public.claim_group_invite(p_code text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_hash text := request_net_hash();
  v_click bigint;
begin
  if v_uid is null or v_hash is null or p_code is null then return jsonb_build_object('status', 'none'); end if;
  if not exists (select 1 from circle_groups where code = lower(trim(p_code))) then return jsonb_build_object('status', 'none'); end if;
  select id into v_click from invite_clicks
  where net_hash = v_hash and code = lower(trim(p_code)) and claimed_by is null
    and created_at > now() - interval '90 minutes'
  order by created_at limit 1;
  if v_click is null then return jsonb_build_object('status', 'none'); end if;
  update invite_clicks set claimed_by = v_uid, claimed_at = now() where id = v_click;
  return accept_invite(lower(trim(p_code)), 'deferred');
end $function$;

revoke all on function public.claim_group_invite(text) from public, anon;
grant execute on function public.claim_group_invite(text) to authenticated;
