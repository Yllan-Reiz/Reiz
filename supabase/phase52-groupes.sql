-- ÉTAT : APPLIQUÉE le 11/12/2026 vers 2 h 30 (migration phase52_groupes), après la phase 54 déjà en ligne. Les 7 fonctions
-- en ligne sont identiques à ce fichier (empreintes vérifiées). Aucun groupe créé pour l'instant.
-- Phase 52 (11/12/2026) : le lien de groupe. Un groupe qui se connaît déjà (BDS, promo, club, salle) entre dans
-- Reiz d'un coup, avec son cercle.
--
-- Constat du 11/12 : 16 inscrits depuis le 10/11, 10 sans aucun ami, et ces 10 sont tous partis. Les membres qui
-- restent ont 9 amis en moyenne. Celui qui arrive seul n'a personne pour le regarder et repart.
--
-- Le lien de groupe a la même adresse que le lien perso : https://reiz-landing.netlify.app/invite.html?c=CODE.
-- Qui s'inscrit (ou qui touche le lien, s'il a déjà l'app) devient ami avec tous les membres du groupe, et ceux qui
-- arrivent ensuite deviennent ses amis. Pourquoi passer par le lien d'invitation : la version 1.7 déjà sur l'App
-- Store sait ouvrir ce lien et appelle accept_invite (lien reçu) ou claim_invite (lien ouvert juste avant
-- l'installation). Tout se joue ici, côté serveur : aucun nouveau build pour qu'un nouvel inscrit entre dans le groupe.
--
-- 1. circle_groups (nom, code, plafond de membres, date de fermeture) et circle_group_members. Personne ne lit ces
--    tables directement (RLS sans policy) : tout passe par les fonctions.
-- 2. join_circle_group : entre dans le groupe et devient ami avec chaque membre, sauf blocage ou demande refusée.
--    Ces amitiés ne s'annoncent pas aux amis d'amis (« X vient d'arriver ») : sinon jusqu'à 12 notifications par
--    membre du groupe, pour une seule arrivée.
-- 3. accept_invite : un code de groupe passe par join_circle_group, quel que soit l'âge du compte (le geste est
--    volontaire : la personne a touché le lien du groupe).
-- 4. claim_invite : sur un même réseau (le wifi de l'école), chaque inscription prend UN seul clic du groupe. Avant,
--    le premier inscrit « consommait » tous les clics du réseau et ses camarades n'entraient pas.
-- 5. invite_click accepte les codes de groupe (200 clics par heure sur un même réseau au lieu de 20) et
--    invite_preview les décrit (la page affiche « Rejoins BDS ENSEA, 23 membres »).
-- 6. create_circle_group : crée un groupe et rend son lien. Réservée au propriétaire de la base : aucune app ne
--    peut l'appeler.
--
-- Un code de groupe contient au moins une lettre après f : il ne peut jamais tomber sur un code perso (10 caractères
-- hexadécimaux, de 0-9 et a-f).
--
-- Retour arrière : supabase/phase52-avant.sql remet les 5 fonctions modifiées comme avant, puis
--   drop function if exists public.join_circle_group(text, text), public.create_circle_group(text, text, integer, timestamptz);
--   drop table if exists public.circle_group_members, public.circle_groups;
-- Les amitiés créées par un groupe restent, comme n'importe quelle amitié.

begin;

-- ---------------------------------------------------------------- 1. Les groupes
create table if not exists public.circle_groups (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9]{6,16}$' and code ~ '[g-z]'),
  name text not null check (length(btrim(name)) between 2 and 40),
  max_members integer not null default 60 check (max_members between 2 and 500),
  closes_at timestamptz,            -- après cette date, le lien ne fait plus entrer personne
  created_at timestamptz not null default now()
);
alter table public.circle_groups enable row level security;
revoke all on public.circle_groups from anon, authenticated;

create table if not exists public.circle_group_members (
  group_id uuid not null references public.circle_groups(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  via text not null default 'link', -- link : lien touché ; deferred : lien ouvert juste avant l'installation
  primary key (group_id, user_id)
);
create index if not exists circle_group_members_user_idx on public.circle_group_members (user_id);
alter table public.circle_group_members enable row level security;
revoke all on public.circle_group_members from anon, authenticated;

-- ---------------------------------------------------------------- 2. Entrer dans un groupe
-- Renvoie { status, name, group: { name, members } } :
--   friends : entré, amis avec les membres          already : déjà dans le groupe
--   full / closed : plafond atteint, ou groupe fermé  unknown / none / no_profile : rien à faire
-- `members` = nombre de membres qui étaient déjà là.
create or replace function public.join_circle_group(p_code text, p_via text default 'link')
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_g circle_groups%rowtype;
  v_via text := case when p_via in ('link', 'deferred') then p_via else 'link' end;
  v_count integer;
  v_new integer := 0;
  v_m uuid;
  v_f record;
begin
  if v_uid is null or p_code is null then return jsonb_build_object('status', 'none'); end if;
  select * into v_g from circle_groups where code = lower(btrim(p_code));
  if v_g.id is null then return jsonb_build_object('status', 'unknown'); end if;
  if not exists (select 1 from users where id = v_uid) then return jsonb_build_object('status', 'no_profile'); end if;

  -- Verrou du groupe : deux inscriptions au même instant ne dépassent pas le plafond.
  perform 1 from circle_groups where id = v_g.id for update;
  select count(*) into v_count from circle_group_members where group_id = v_g.id;

  -- Déjà dans le groupe : le lien peut être rouvert sans rien refaire.
  if exists (select 1 from circle_group_members where group_id = v_g.id and user_id = v_uid) then
    return jsonb_build_object('status', 'already', 'name', v_g.name,
                              'group', jsonb_build_object('name', v_g.name, 'members', v_count - 1));
  end if;
  if v_g.closes_at is not null and v_g.closes_at <= now() then
    return jsonb_build_object('status', 'closed', 'name', v_g.name);
  end if;
  if v_count >= v_g.max_members then return jsonb_build_object('status', 'full', 'name', v_g.name); end if;

  insert into circle_group_members (group_id, user_id, via) values (v_g.id, v_uid, v_via);

  -- notif_friend_joined lit ce réglage : pas d'annonce aux amis d'amis pour les amitiés du groupe.
  -- Il ne vaut que jusqu'à la fin de la transaction.
  perform set_config('reiz.group_join', 'on', true);
  for v_m in select user_id from circle_group_members where group_id = v_g.id and user_id <> v_uid loop
    if public.is_blocked(v_uid, v_m) then continue; end if;
    select id, status into v_f from friendships
    where least(requester_id, receiver_id) = least(v_uid, v_m)
      and greatest(requester_id, receiver_id) = greatest(v_uid, v_m)
    limit 1;
    if v_f.id is null then
      -- Le membre déjà là est le demandeur, le nouveau a accepté en touchant le lien du groupe.
      insert into friendships (requester_id, receiver_id, status) values (v_m, v_uid, 'accepted');
      v_new := v_new + 1;
    elsif v_f.status = 'pending' then
      update friendships set status = 'accepted' where id = v_f.id;
      v_new := v_new + 1;
    end if;
    -- accepted : déjà amis. rejected : une demande refusée reste refusée, le groupe ne passe pas par-dessus.
  end loop;
  perform set_config('reiz.group_join', 'off', true);

  -- Mesure, écrite ici pour ne dépendre d'aucun téléphone.
  insert into events (user_id, name, screen, props)
  values (v_uid, 'group_joined', 'onboarding', jsonb_build_object('via', v_via, 'new_friends', v_new, 'members', v_count));

  -- `name` : ce que l'app d'avant (1.7) affiche dans l'accueil, « Tu es déjà ami avec BDS ENSEA, qui t'a invité. ».
  -- Faux pour le tout premier membre (il n'y a encore personne) : rien dans ce cas. L'app à jour lit `group`.
  return jsonb_build_object('status', 'friends', 'name', case when v_count > 0 then v_g.name end,
                            'group', jsonb_build_object('name', v_g.name, 'members', v_count));
end $$;
revoke all on function public.join_circle_group(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. accept_invite (définition de la phase 37 + le groupe)
create or replace function public.accept_invite(p_code text, p_via text default 'link')
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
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
  -- Phase 52 : un code de groupe fait entrer dans le groupe.
  if exists (select 1 from circle_groups where code = lower(trim(p_code))) then
    return join_circle_group(p_code, v_via);
  end if;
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

  -- Phase 54 : compte déjà installé (plus de 48 h) qui touche le lien : amis tout de suite.
  if not v_fresh then
    if v_f.id is null then
      insert into friendships (requester_id, receiver_id, status) values (v_inviter, v_uid, 'accepted') returning id into v_id;
    else
      update friendships set status = 'accepted' where id = v_f.id; -- demande en attente, dans un sens ou dans l'autre
      v_id := v_f.id;
    end if;
    if v_id is null then return jsonb_build_object('status', 'none'); end if;
    -- « Léa a accepté ta demande » chez celui qui a partagé son lien. Si c'était déjà lui le demandeur, le trigger
    -- notif_on_friendship vient de l'écrire (même dedupe_key) : rien en double.
    insert into notifications (recipient_id, actor_id, type, dedupe_key)
    values (v_inviter, v_uid, 'friend_accept', case when v_f.requester_id = v_inviter then 'fa:' else 'fl:' end || v_id)
    on conflict (dedupe_key) do nothing;
    insert into events (user_id, name, screen, props) values
      (v_uid, 'invite_accepted', 'friends', jsonb_build_object('role', 'invitee', 'via', v_via, 'member', true)),
      (v_inviter, 'invite_accepted', 'friends', jsonb_build_object('role', 'inviter', 'via', v_via, 'member', true));
    return jsonb_build_object('status', 'friends', 'name', v_name);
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
end $$;
revoke all on function public.accept_invite(text, text) from public, anon;
grant execute on function public.accept_invite(text, text) to authenticated;

-- ---------------------------------------------------------------- 4. claim_invite (définition de la phase 42 + le groupe)
create or replace function public.claim_invite()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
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
    if exists (select 1 from circle_groups where code = v_codes[1]) then
      -- Phase 52, groupe : déjà dedans (deuxième appel de l'app), on ne prend pas le clic d'un camarade.
      if exists (select 1 from circle_group_members m join circle_groups g on g.id = m.group_id
                 where g.code = v_codes[1] and m.user_id = v_uid) then
        return accept_invite(v_codes[1], 'deferred');
      end if;
      -- Un seul clic par inscription : les camarades du même réseau gardent le leur.
      update invite_clicks set claimed_by = v_uid, claimed_at = now()
      where id = (select id from invite_clicks
                  where net_hash = v_hash and code = v_codes[1] and claimed_by is null
                    and created_at > now() - interval '60 minutes'
                  order by created_at limit 1);
      return accept_invite(v_codes[1], 'deferred');
    end if;
    update invite_clicks set claimed_by = v_uid, claimed_at = now()
    where net_hash = v_hash and code = v_codes[1] and claimed_by is null;
    return accept_invite(v_codes[1], 'deferred');
  end if;
  if v_codes is not null then return jsonb_build_object('status', 'none'); end if; -- plusieurs liens : on ne devine pas

  -- Clic plus ancien (24 h au plus) : une demande d'ami, que la personne accepte elle-même.
  -- (Un code de groupe n'a pas d'invitant : rien ne se passe, on ne fait pas entrer d'office dans un groupe si tard.)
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

-- ---------------------------------------------------------------- 5. invite_click et invite_preview
create or replace function public.invite_click(p_code text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_code text := lower(trim(coalesce(p_code, '')));
  v_hash text := request_net_hash();
  v_group boolean;
  v_max integer;
begin
  if v_hash is null or v_code = '' then return; end if;
  -- Phase 52 : un groupe ouvert compte aussi.
  v_group := exists (select 1 from circle_groups where code = v_code and (closes_at is null or closes_at > now()));
  if not v_group and not exists (select 1 from invite_codes where code = v_code) then return; end if;
  -- Pas plus de 20 clics par heure depuis un même réseau (200 pour un groupe : toute une promo sur le wifi de l'école).
  v_max := case when v_group then 200 else 20 end;
  if (select count(*) from invite_clicks where net_hash = v_hash and created_at > now() - interval '1 hour') >= v_max then
    return;
  end if;
  insert into invite_clicks (code, net_hash) values (v_code, v_hash);
  delete from invite_clicks where created_at < now() - interval '48 hours';
end $$;
revoke all on function public.invite_click(text) from public;
grant execute on function public.invite_click(text) to anon, authenticated;

-- Lien perso : { name, username } comme avant. Groupe : { kind: 'group', name, members, open }.
create or replace function public.invite_preview(p_code text)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    (select jsonb_build_object('name', split_part(u.full_name, ' ', 1), 'username', u.username)
       from invite_codes c join users u on u.id = c.user_id
      where c.code = lower(trim(coalesce(p_code, ''))) and coalesce(u.full_name, '') <> ''),
    (select jsonb_build_object('kind', 'group', 'name', g.name, 'members', n.members,
                               'open', (g.closes_at is null or g.closes_at > now()) and n.members < g.max_members)
       from circle_groups g
       cross join lateral (select count(*)::int as members from circle_group_members m where m.group_id = g.id) n
      where g.code = lower(trim(coalesce(p_code, '')))));
$$;
revoke all on function public.invite_preview(text) from public;
grant execute on function public.invite_preview(text) to anon, authenticated;

-- ---------------------------------------------------------------- notif_friend_joined (phase 46 + une ligne)
create or replace function public.notif_friend_joined()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_new uuid;
  v_friend uuid;
  v_first text;
begin
  -- Seulement au moment où l'amitié se fait (acceptation, ou amitié créée d'office par un lien d'invitation).
  if new.status <> 'accepted' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'accepted' then return new; end if;
  -- Phase 52 : les amitiés d'un groupe (join_circle_group) ne s'annoncent pas aux amis d'amis.
  if coalesce(current_setting('reiz.group_join', true), '') = 'on' then return new; end if;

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
end $$;

-- ---------------------------------------------------------------- 6. Créer un groupe (propriétaire de la base seulement)
-- Exemple : select public.create_circle_group('BDS ENSEA', 'bdsensea26', 80, '2027-02-15');
-- Rend le lien à partager.
create or replace function public.create_circle_group(p_name text, p_code text, p_max integer default 60,
                                                      p_closes_at timestamptz default null)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
begin
  if exists (select 1 from invite_codes where code = v_code) then
    raise exception 'Ce code est déjà celui d''un lien perso : choisis-en un autre.';
  end if;
  insert into circle_groups (code, name, max_members, closes_at)
  values (v_code, btrim(p_name), coalesce(p_max, 60), p_closes_at);
  return 'https://reiz-landing.netlify.app/invite.html?c=' || v_code;
end $$;
revoke all on function public.create_circle_group(text, text, integer, timestamptz) from public, anon, authenticated;

commit;

-- Vérifications après application :
--   select to_regclass('public.circle_groups'), to_regclass('public.circle_group_members');
--   select proname from pg_proc where proname in ('join_circle_group', 'create_circle_group');
--   select position('circle_groups' in pg_get_functiondef('public.accept_invite(text, text)'::regprocedure)) > 0;
--   puis, dans les journaux du serveur : aucune requête /rest/v1/updates en erreur 300 (règle du projet).
