-- Phase 55 (11/12/2026) : le rendez-vous de chacun, appris tout seul, et l'arrivée à la salle.
--
-- Demande de Yllan : « il faut donner un point de rendez-vous à chacun », sans rien à remplir. Reiz calcule l'heure
-- et les jours de chacun (notify-moment), et ne pose UNE petite question (le matin, le midi, le soir) qu'à ceux
-- dont les heures bougent trop. En plus, sur iPhone, qui le veut retient sa salle : 15 minutes après son arrivée,
-- le rendez-vous part, avec les amis qui ont déjà posté.
--
-- CONFIDENTIALITÉ : la position de la salle reste sur le téléphone. Le serveur reçoit seulement « arrivé » ou
-- « reparti » (rdv_arrive), sans lieu ni coordonnées, et personne d'autre n'en est prévenu.
--
-- Contenu :
--   rdv_profile      ce que Reiz a compris de chacun (heure, jours, sûr ou pas), écrit par notify-moment une fois
--                    par jour ; le créneau choisi (slot) est la seule chose que la personne écrit, par rdv_set_slot
--   moments          learned_at (l'heure apprise, gardée quand l'arrivée la déplace), arrived_at (arrivée à la salle)
--   rdv_set_slot     le créneau : 'morning', 'noon', 'evening', ou null pour laisser Reiz deviner
--   rdv_arrive       'enter' : rendez-vous 15 minutes après l'arrivée ; 'exit' avant l'envoi : annulé
--
-- Retour arrière : en bas du fichier.

create table if not exists public.rdv_profile (
  user_id uuid primary key references public.users(id) on delete cascade,
  minutes int,                 -- heure du rendez-vous, en minutes depuis minuit (heure de la personne)
  sure boolean,                -- true : heures régulières ; false : la question est proposée ; null : trop tôt pour savoir
  days smallint[],             -- jours de séance connus (1 = lundi) ; null : inconnus, Reiz compte l'écart habituel
  source text,                 -- d'où vient l'heure (pour comprendre, jamais montré tel quel)
  slot text check (slot in ('morning', 'noon', 'evening')),
  slot_at timestamptz,
  updated_day date,
  updated_at timestamptz not null default now()
);
alter table public.rdv_profile enable row level security;
drop policy if exists rdv_profile_select_own on public.rdv_profile;
create policy rdv_profile_select_own on public.rdv_profile for select using (user_id = (select auth.uid()));
-- Tout retiré puis la lecture seule rendue (les droits par défaut de Supabase donnent aussi TRUNCATE, qui passe outre RLS).
revoke all on public.rdv_profile from anon, authenticated;
grant select on public.rdv_profile to authenticated;

alter table public.moments add column if not exists learned_at timestamptz;
alter table public.moments add column if not exists arrived_at timestamptz;

-- Le créneau choisi dans la petite carte du fil ou dans Réglages. null = laisser Reiz deviner.
create or replace function public.rdv_set_slot(p_slot text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_slot text := case when p_slot in ('morning', 'noon', 'evening') then p_slot else null end;
begin
  if v_uid is null then return 'none'; end if;
  insert into rdv_profile (user_id, slot, slot_at) values (v_uid, v_slot, now())
  on conflict (user_id) do update set slot = excluded.slot, slot_at = excluded.slot_at;
  -- Le rendez-vous d'aujourd'hui garde son heure : le créneau compte à partir de demain (sinon répondre « le midi »
  -- à 20 h ferait sonner 5 minutes plus tard).
  return coalesce(v_slot, 'auto');
end;
$$;
revoke all on function public.rdv_set_slot(text) from public, anon;
grant execute on function public.rdv_set_slot(text) to authenticated;

-- Arrivée à la salle ou départ, envoyés par l'iPhone en arrière-plan (zone de 150 m autour de la salle retenue).
--   enter : si rien n'est parti aujourd'hui et que la personne n'a pas encore posté, le rendez-vous du jour passe à
--           maintenant + 15 minutes (créé s'il n'y en avait pas : la salle dit aussi les jours de séance)
--   exit  : reparti avant l'envoi (on passait devant) : le rendez-vous reprend son heure apprise, ou disparaît
-- Seulement entre 6 h et 22 h à l'heure de la personne. Réponse : un mot, pour les essais.
create or replace function public.rdv_arrive(p_event text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_day date;
  v_local timestamp;
  v_m record;
  v_has boolean;
begin
  if v_uid is null then return 'none'; end if;
  select coalesce(timezone, 'Europe/Paris') into v_tz from users where id = v_uid;
  if v_tz is null then return 'none'; end if;
  begin
    v_local := now() at time zone v_tz;
  exception when others then
    v_tz := 'Europe/Paris';
    v_local := now() at time zone v_tz;
  end;
  v_day := v_local::date;
  select * into v_m from moments where user_id = v_uid and day = v_day for update;
  v_has := found;

  if p_event = 'enter' then
    if v_local::time < time '06:00' or v_local::time > time '22:00' then return 'quiet'; end if;
    if exists (select 1 from updates where user_id = v_uid and created_at >= (v_day::timestamp at time zone v_tz)) then
      return 'posted';
    end if;
    if v_has then
      if v_m.sent_at is not null then return 'already_sent'; end if;
      update moments
         set learned_at = coalesce(learned_at, case when arrived_at is null then at end),
             at = now() + interval '15 minutes', arrived_at = now(), kind = 'session'
       where user_id = v_uid and day = v_day;
    else
      insert into moments (user_id, day, kind, at, arrived_at) values (v_uid, v_day, 'session', now() + interval '15 minutes', now());
    end if;
    return 'scheduled';
  elsif p_event = 'exit' then
    if not v_has or v_m.sent_at is not null or v_m.arrived_at is null then return 'nothing'; end if;
    if v_m.learned_at is null then
      delete from moments where user_id = v_uid and day = v_day;
    elsif v_m.learned_at <= now() then
      -- L'heure apprise est déjà passée : rien ne repart aujourd'hui.
      update moments set sent_at = now(), skipped = 'left_gym', at = learned_at, arrived_at = null
       where user_id = v_uid and day = v_day;
    else
      update moments set at = learned_at, arrived_at = null where user_id = v_uid and day = v_day;
    end if;
    return 'cancelled';
  end if;
  return 'none';
end;
$$;
revoke all on function public.rdv_arrive(text) from public, anon;
grant execute on function public.rdv_arrive(text) to authenticated;

-- Retour arrière :
--   drop function if exists public.rdv_arrive(text);
--   drop function if exists public.rdv_set_slot(text);
--   drop table if exists public.rdv_profile;
--   alter table public.moments drop column if exists learned_at, drop column if exists arrived_at;
-- (et remettre notify-moment et send-push dans leur version d'avant, voir le dépôt)
