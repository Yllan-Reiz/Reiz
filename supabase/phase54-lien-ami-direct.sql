-- Phase 54 (11/12/2026) : toucher le lien d'un ami = amis tout de suite, même avec un compte ancien.
--
-- Avant : un compte de plus de 48 h qui touchait le lien envoyait seulement une DEMANDE d'ami, sans un mot à
-- l'écran (Yllan : « quand je clique sur le lien que l'on m'envoie, j'ai ajouté la personne direct »).
-- Maintenant : celui qui partage son lien l'a voulu, celui qui le touche l'a voulu aussi. Les deux deviennent amis.
--
-- Garde-fous qui restent : un blocage, d'un côté ou de l'autre, arrête tout ; une demande refusée reste refusée.
-- Notification : celui qui a partagé le lien reçoit « X a accepté ta demande » (friend_accept, texte déjà en place,
-- aucune nouvelle version de send-push). Le nouvel inscrit (moins de 48 h) garde son chemin d'avant (invite_joined).
-- L'amitié s'écrit directement en « accepted » : aucune notification « demande d'ami » ne part vers personne.
--
-- Le lien de groupe (phase 52, pas encore appliquée) : supabase/phase52-groupes.sql porte la même règle, l'appliquer
-- après celle-ci ne la défait pas.
-- Retour arrière : supabase/phase54-avant.sql (la fonction telle qu'elle était en ligne le 11/12/2026).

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
