-- Phase 46 : « Léa vient d'arriver sur Reiz » (02/12/2026, enquête « pourquoi personne ne s'ajoute »).
--
-- Constat : un nouvel inscrit qui n'a aucun ami le soir de son inscription n'en a presque jamais ensuite (20 sur 25),
-- et ce n'est pas lui qui envoie les demandes. En revanche, 84 % des demandes reçues sont acceptées. On fait donc
-- venir les demandes vers lui : dès qu'un nouveau (compte de moins de 14 jours) devient ami avec quelqu'un, les amis
-- de cette personne qui ne le connaissent pas encore reçoivent « Léa vient d'arriver sur Reiz. Vous avez Tom en
-- commun. » Un toucher ouvre son profil, avec le bouton « Ajouter à mon cercle ».
--
-- Garde-fous :
--   * une seule notification par couple (nouveau, destinataire), même s'ils ont plusieurs amis en commun ;
--   * 12 destinataires au plus par nouvelle amitié, ceux qui ont posté le plus récemment d'abord ;
--   * jamais si une demande ou une amitié existe déjà entre eux, ni en cas de blocage ;
--   * respecte le réglage « Me proposer aux autres membres » du nouveau (users.discoverable) ;
--   * côté envoi (send-push) : type plafonné avec les autres (8 par jour), silencieux de minuit à 7 h 30.
--
-- À faire AVANT d'appliquer ce fichier : déployer send-push (il doit connaître le type friend_joined, sinon il
-- répond « unknown type » et rien ne sonne ; la ligne apparaît quand même dans l'Activité).
-- Les versions de l'app qui ne connaissent pas ce type affichent la ligne avec le prénom seul.
--
-- Retour arrière :
--   drop trigger if exists notif_friend_joined on public.friendships;
--   drop function if exists public.notif_friend_joined();

create or replace function public.notif_friend_joined()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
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

revoke all on function public.notif_friend_joined() from public, anon, authenticated;

drop trigger if exists notif_friend_joined on public.friendships;
create trigger notif_friend_joined
  after insert or update on public.friendships
  for each row execute function public.notif_friend_joined();
