-- Retour arrière de la phase 52 (lien de groupe) : les 5 fonctions exactement comme elles étaient en ligne le
-- 11/12/2026 avant la phase 52 (relevées avec pg_get_functiondef). Les droits ne changent pas : un « create or
-- replace » garde ceux de la fonction existante.
-- Après ce fichier :
--   drop function if exists public.join_circle_group(text, text), public.create_circle_group(text, text, integer, timestamptz);
--   drop table if exists public.circle_group_members, public.circle_groups;
-- ATTENTION : accept_invite ci-dessous date d'avant la phase 54 (lien d'ami = demande pour un compte ancien).
-- Si la phase 54 est en ligne, relancer supabase/phase54-lien-ami-direct.sql après ce fichier.

begin;

CREATE OR REPLACE FUNCTION public.accept_invite(p_code text, p_via text DEFAULT 'link'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_inviter uuid;
  v_name text;
  v_f record;
  v_fresh boolean;
  v_id uuid;
  v_via text := case when p_via in ('link', 'deferred') then p_via else 'link' end;
begin
  if v_uid is null or p_code is null then return jsonb_build_object('status', 'none'); end if;
  select user_id into v_inviter from invite_codes where code = lower(trim(p_code));
  if v_inviter is null then return jsonb_build_object('status', 'unknown'); end if;
  if v_inviter = v_uid then return jsonb_build_object('status', 'self'); end if;
  select created_at > now() - interval '48 hours' into v_fresh from users where id = v_uid;
  if v_fresh is null then return jsonb_build_object('status', 'no_profile'); end if; -- profil pas encore créé : l'app réessaie
  if exists (select 1 from blocks
             where (blocker_id = v_inviter and blocked_id = v_uid) or (blocker_id = v_uid and blocked_id = v_inviter)) then
    return jsonb_build_object('status', 'none');
  end if;
  select split_part(full_name, ' ', 1) into v_name from users where id = v_inviter;

  select id, status, requester_id into v_f from friendships
  where least(requester_id, receiver_id) = least(v_uid, v_inviter)
    and greatest(requester_id, receiver_id) = greatest(v_uid, v_inviter)
  limit 1;
  if v_f.status = 'accepted' then return jsonb_build_object('status', 'already', 'name', v_name); end if;
  -- Une demande refusée reste refusée : un lien ne passe pas par-dessus (et le garde-fou des amitiés l'interdit).
  if v_f.status = 'rejected' then return jsonb_build_object('status', 'none'); end if;

  -- Compte déjà installé depuis plus de 48 h : le lien vaut une demande d'ami, pas une amitié d'office.
  if not v_fresh then
    if v_f.id is null then
      insert into friendships (requester_id, receiver_id, status) values (v_uid, v_inviter, 'pending');
    elsif v_f.status = 'pending' and v_f.requester_id = v_inviter then
      update friendships set status = 'accepted' where id = v_f.id; -- il m'avait déjà demandé : j'accepte
      return jsonb_build_object('status', 'friends', 'name', v_name);
    end if;
    return jsonb_build_object('status', 'requested', 'name', v_name);
  end if;

  if v_f.id is not null then
    update friendships set status = 'accepted' where id = v_f.id;
    v_id := v_f.id;
  else
    -- Celui qui a partagé son lien est le demandeur, le nouvel inscrit a accepté en s'inscrivant avec.
    insert into friendships (requester_id, receiver_id, status) values (v_inviter, v_uid, 'accepted') returning id into v_id;
  end if;
  if v_id is null then return jsonb_build_object('status', 'none'); end if;

  -- « Léa a rejoint Reiz avec ton lien » : dans l'Activité de celui qui a invité, et en notification.
  insert into notifications (recipient_id, actor_id, type, dedupe_key)
  values (v_inviter, v_uid, 'invite_joined', 'ij:' || v_id)
  on conflict (dedupe_key) do nothing;

  -- Mesure (étape 6) : une ligne pour chacun, écrite ici pour ne dépendre d'aucun téléphone.
  insert into events (user_id, name, screen, props) values
    (v_uid, 'invite_accepted', 'onboarding', jsonb_build_object('role', 'invitee', 'via', v_via)),
    (v_inviter, 'invite_accepted', 'onboarding', jsonb_build_object('role', 'inviter', 'via', v_via));

  return jsonb_build_object('status', 'friends', 'name', v_name);
end $function$;

CREATE OR REPLACE FUNCTION public.claim_invite()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.invite_click(p_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_code text := lower(trim(coalesce(p_code, '')));
  v_hash text := request_net_hash();
begin
  if v_hash is null or v_code = '' then return; end if;
  if not exists (select 1 from invite_codes where code = v_code) then return; end if;
  -- Pas plus de 20 clics par heure depuis un même réseau.
  if (select count(*) from invite_clicks where net_hash = v_hash and created_at > now() - interval '1 hour') >= 20 then return; end if;
  insert into invite_clicks (code, net_hash) values (v_code, v_hash);
  delete from invite_clicks where created_at < now() - interval '48 hours';
end $function$;

CREATE OR REPLACE FUNCTION public.invite_preview(p_code text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('name', split_part(u.full_name, ' ', 1), 'username', u.username)
  from invite_codes c join users u on u.id = c.user_id
  where c.code = lower(trim(coalesce(p_code, ''))) and coalesce(u.full_name, '') <> '';
$function$;

CREATE OR REPLACE FUNCTION public.notif_friend_joined()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_new uuid;
  v_friend uuid;
  v_first text;
begin
  -- Seulement au moment où l'amitié se fait (acceptation, ou amitié créée d'office par un lien d'invitation).
  if new.status <> 'accepted' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' then return new; end if;

  for v_new, v_friend in
    select u.id, case when u.id = new.requester_id then new.receiver_id else new.requester_id end
    from users u
    where u.id in (new.requester_id, new.receiver_id)
      and u.created_at > now() - interval '14 days'
      and coalesce(u.discoverable, true)
  loop
    select split_part(coalesce(nullif(full_name, ''), username), ' ', 1) into v_first from users where id = v_friend;

    insert into notifications (recipient_id, actor_id, type, preview, dedupe_key)
    select r.fid, v_new, 'friend_joined', v_first, 'fj:' || v_new || ':' || r.fid
    from (
      select case when f.requester_id = v_friend then f.receiver_id else f.requester_id end as fid
      from friendships f
      where f.status = 'accepted' and v_friend in (f.requester_id, f.receiver_id)
    ) r
    where r.fid <> v_new
      and not exists (
        select 1 from friendships x
        where (x.requester_id = v_new and x.receiver_id = r.fid) or (x.requester_id = r.fid and x.receiver_id = v_new)
      )
      and not public.is_blocked(v_new, r.fid)
    order by (select max(p.created_at) from updates p where p.user_id = r.fid) desc nulls last
    limit 12
    on conflict (dedupe_key) do nothing;
  end loop;

  return new;
exception when others then
  -- Cette annonce est un plus : une erreur ici ne doit jamais empêcher une amitié de se faire.
  raise warning 'notif_friend_joined : %', sqlerrm;
  return new;
end $function$;

commit;
