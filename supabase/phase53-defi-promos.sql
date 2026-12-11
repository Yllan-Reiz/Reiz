-- ÉTAT : APPLIQUÉE le 11/12/2026 vers 2 h 35 (migration phase53_defi_promos). Fonctions en ligne identiques à ce fichier.
-- Aucun défi créé. Fonction notify-promo-challenge déployée et tâche reiz-defi-promos programmée le 11/12 vers 3 h :
-- elles ne font rien tant qu'aucun défi n'est en cours (essai à blanc : réponse vide, 401 sans le secret).
-- Phase 53 (11/12/2026) : le défi des promos. Demande de Yllan : le lien de groupe fait entrer les gens, il faut
-- maintenant un rendez-vous qui les fasse revenir.
--
-- Un défi réunit plusieurs groupes (un par promo : « ENSEA 1A », « ENSEA 2A »...) pendant quelques semaines. Chaque
-- semaine, du lundi au dimanche, les promos sont classées sur le nombre moyen de séances par membre : une séance par
-- jour au plus compte, et on divise par le nombre de membres pour qu'une petite promo ait ses chances. Le lundi, la
-- semaine repart à zéro ; le classement général additionne toutes les semaines du défi.
--
-- Une personne qui a touché le lien de deux promos du même défi ne compte que dans la première rejointe.
--
-- Ce que voit un membre : les noms des promos, leur nombre de membres et leurs totaux. Jamais le détail par personne,
-- jamais une photo. Les séances d'un objectif « Privé » ne comptent pas.
--
-- 1. circle_challenges (nom, lundi de départ, nombre de semaines, lot) et circle_groups.challenge_id.
-- 2. challenge_board() : ce que l'app affiche (carte du fil et classement). Rien si la personne n'est dans aucun
--    groupe d'un défi à venir, en cours, ou fini depuis moins de 3 jours. Le calcul est dans challenge_board_for.
-- 3. create_circle_challenge : crée le défi et y range les groupes. Réservée au propriétaire de la base.
-- 4. challenge_push_list : pour la notification du dimanche 19 h (fonction notify-promo-challenge, tâche
--    reiz-defi-promos : voir la fin de ce fichier). Réservée au serveur.
--
-- Demande la phase 52 (circle_groups, circle_group_members).
--
-- Retour arrière :
--   select cron.unschedule('reiz-defi-promos');   -- si la tâche a été créée
--   drop function if exists public.challenge_push_list(timestamptz), public.challenge_board(),
--     public.challenge_board_for(uuid, timestamptz), public.create_circle_challenge(text, date, integer, text, text[]);
--   alter table public.circle_groups drop column if exists challenge_id;
--   drop table if exists public.circle_challenges;

begin;

-- ---------------------------------------------------------------- 1. Les défis
create table if not exists public.circle_challenges (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 40),
  starts_on date not null check (extract(isodow from starts_on) = 1),   -- toujours un lundi
  weeks integer not null default 4 check (weeks between 1 and 12),
  prize text check (prize is null or length(btrim(prize)) between 1 and 40), -- « 50 € », affiché tel quel
  created_at timestamptz not null default now()
);
alter table public.circle_challenges enable row level security;
revoke all on public.circle_challenges from anon, authenticated;

alter table public.circle_groups add column if not exists challenge_id uuid references public.circle_challenges(id) on delete set null;
create index if not exists circle_groups_challenge_idx on public.circle_groups (challenge_id);

-- ---------------------------------------------------------------- 2. Le classement
-- challenge_board_for(personne, instant) renvoie null, ou :
--   { challenge, state: 'upcoming' | 'running' | 'ended', name, prize, weeks, week, starts_on, days_to_start,
--     my_group, my_week, my_today,
--     groups: [{ id, name, members, week, total, today }] }
-- `week` (dans groups) : jours avec séance cette semaine, tous membres confondus. `total` : depuis le début du défi.
-- `today` : membres qui ont déjà une séance aujourd'hui (la notification du dimanche s'en sert pour ne pas promettre
-- un dépassement impossible : chacun ne peut plus ajouter qu'une séance ce soir).
-- L'app fait le classement (moyenne par membre) à partir de ces nombres. Seules les séances postées jusqu'à `p_at`
-- comptent : l'essai à blanc de la notification peut se placer un dimanche soir passé.
-- challenge_board() (l'app) = challenge_board_for(moi, maintenant). La notification lit la même chose : ce qu'elle
-- annonce est ce que la personne voit en la touchant.
create or replace function public.challenge_board_for(p_uid uuid, p_at timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := p_uid;
  v_today date := (p_at at time zone 'Europe/Paris')::date;
  v_my uuid;
  v_cid uuid;
  v_c circle_challenges%rowtype;
  v_end date;     -- lendemain du dernier jour du défi
  v_week integer;
  v_wstart date;  -- lundi de la semaine en cours du défi
  v_state text;
  v_groups jsonb;
begin
  if v_uid is null then return null; end if;

  -- Mon groupe dans un défi à venir, en cours, ou fini depuis moins de 3 jours (le plus récent, puis le premier rejoint).
  select g.id, c.id into v_my, v_cid
  from circle_group_members m
  join circle_groups g on g.id = m.group_id
  join circle_challenges c on c.id = g.challenge_id
  where m.user_id = v_uid
    and v_today < c.starts_on + c.weeks * 7 + 3
  order by c.starts_on desc, m.joined_at, g.id
  limit 1;
  if v_my is null then return null; end if;

  select * into v_c from circle_challenges where id = v_cid;
  v_end := v_c.starts_on + v_c.weeks * 7;
  v_state := case when v_today < v_c.starts_on then 'upcoming' when v_today < v_end then 'running' else 'ended' end;
  v_week := greatest(1, least(v_c.weeks, (v_today - v_c.starts_on) / 7 + 1));
  v_wstart := v_c.starts_on + (v_week - 1) * 7;

  -- Les membres du défi, chacun dans UNE promo : celle qu'il a rejointe en premier (même règle que my_group).
  -- Quelqu'un qui touche le lien de deux promos ne compte pas deux fois.
  with mem as (
    select distinct on (m.user_id) m.user_id, m.group_id
    from circle_group_members m
    join circle_groups g on g.id = m.group_id
    where g.challenge_id = v_c.id
    order by m.user_id, m.joined_at, m.group_id
  ),
  -- Un jour avec au moins une séance = 1, par personne. Heure de Paris.
  days as (
    select distinct m.group_id, u.user_id, (u.created_at at time zone 'Europe/Paris')::date as day
    from mem m
    join updates u on u.user_id = m.user_id
    left join objectives o on o.id = u.objective_id
    where v_state <> 'upcoming'
      and u.created_at >= (v_c.starts_on::timestamp at time zone 'Europe/Paris')
      and u.created_at < (least(v_today + 1, v_end)::timestamp at time zone 'Europe/Paris')
      and u.created_at <= p_at
      and coalesce(o.visibility, 'friends') <> 'private'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'name', g.name,
           'members', (select count(*) from mem m where m.group_id = g.id),
           'week', (select count(*) from days d where d.group_id = g.id and d.day >= v_wstart),
           'total', (select count(*) from days d where d.group_id = g.id),
           'today', (select count(*) from days d where d.group_id = g.id and d.day = v_today)
         ) order by g.name), '[]'::jsonb)
  into v_groups
  from circle_groups g
  where g.challenge_id = v_c.id;

  return jsonb_build_object(
    'challenge', v_c.id,
    'state', v_state,
    'name', v_c.name,
    'prize', v_c.prize,
    'weeks', v_c.weeks,
    'week', v_week,
    'starts_on', v_c.starts_on,
    'days_to_start', greatest(0, v_c.starts_on - v_today),
    'my_group', v_my,
    -- Mes jours de la semaine (« Toi : 2 séances cette semaine ») et aujourd'hui (le bouton « Poster ma séance »).
    'my_week', (select count(distinct (u.created_at at time zone 'Europe/Paris')::date)
                from updates u left join objectives o on o.id = u.objective_id
                where u.user_id = v_uid and v_state <> 'upcoming'
                  and u.created_at >= (v_wstart::timestamp at time zone 'Europe/Paris')
                  and u.created_at < (least(v_today + 1, v_end)::timestamp at time zone 'Europe/Paris')
                  and u.created_at <= p_at
                  and coalesce(o.visibility, 'friends') <> 'private'),
    'my_today', exists (select 1 from updates u left join objectives o on o.id = u.objective_id
                        where u.user_id = v_uid
                          and u.created_at >= (v_today::timestamp at time zone 'Europe/Paris')
                          and u.created_at <= p_at
                          and coalesce(o.visibility, 'friends') <> 'private'),
    'groups', v_groups
  );
end $$;
-- Le classement de n'importe qui : jamais pour une app (une app ne lit que le sien, par challenge_board).
revoke all on function public.challenge_board_for(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.challenge_board()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$ select public.challenge_board_for(auth.uid(), now()) $$;
revoke all on function public.challenge_board() from public, anon;
grant execute on function public.challenge_board() to authenticated;

-- ---------------------------------------------------------------- 3. Créer un défi (propriétaire de la base seulement)
-- Exemple, après avoir créé un groupe par promo avec create_circle_group (phase 52). Le nom sans « Défi » : l'app
-- écrit elle-même « DÉFI BDS ENSEA, SEMAINE 2 SUR 4 ».
--   select public.create_circle_challenge('BDS ENSEA', '2027-01-11', 4, '50 €', array['ensea1a', 'ensea2a', 'ensea3a']);
create or replace function public.create_circle_challenge(p_name text, p_starts_on date, p_weeks integer default 4,
                                                          p_prize text default null, p_codes text[] default '{}')
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_n integer;
begin
  insert into circle_challenges (name, starts_on, weeks, prize)
  values (btrim(p_name), p_starts_on, coalesce(p_weeks, 4), nullif(btrim(coalesce(p_prize, '')), ''))
  returning id into v_id;
  update circle_groups set challenge_id = v_id where code = any (select lower(btrim(c)) from unnest(p_codes) c);
  get diagnostics v_n = row_count;
  if v_n <> coalesce(array_length(p_codes, 1), 0) then
    raise exception 'Un des codes ne correspond à aucun groupe : rien n''est créé.';
  end if;
  return v_id;
end $$;
revoke all on function public.create_circle_challenge(text, date, integer, text, text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------- 4. La notification du dimanche soir
-- Lue par la fonction Edge notify-promo-challenge : chaque membre d'un défi EN COURS à l'instant `p_at`, avec son
-- classement tel que son app l'afficherait (même choix de défi que challenge_board : le plus récent, puis le groupe
-- rejoint en premier). Renvoie [{ user_id, board }]. Réservée au serveur.
create or replace function public.challenge_push_list(p_at timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_today date := (p_at at time zone 'Europe/Paris')::date;
  v_out jsonb := '[]'::jsonb;
  v_uid uuid;
  v_board jsonb;
begin
  for v_uid in
    select distinct m.user_id
    from circle_group_members m
    join circle_groups g on g.id = m.group_id
    join circle_challenges c on c.id = g.challenge_id
    where v_today >= c.starts_on and v_today < c.starts_on + c.weeks * 7
  loop
    v_board := challenge_board_for(v_uid, p_at);
    -- Un membre qui voit d'abord un autre défi (à venir, plus récent) ne reçoit rien : la notification ouvrirait
    -- un classement qui ne parle pas de la même chose.
    if v_board->>'state' = 'running' then
      v_out := v_out || jsonb_build_array(jsonb_build_object('user_id', v_uid, 'board', v_board));
    end if;
  end loop;
  return v_out;
end $$;
revoke all on function public.challenge_push_list(timestamptz) from public, anon, authenticated;

commit;

-- Vérifications après application :
--   select to_regclass('public.circle_challenges');
--   select column_name from information_schema.columns where table_name = 'circle_groups' and column_name = 'challenge_id';
--   select has_function_privilege('authenticated', 'public.challenge_board()', 'execute');      -- true
--   select has_function_privilege('anon', 'public.challenge_board()', 'execute');               -- false
--   select has_function_privilege('authenticated', 'public.challenge_push_list(timestamptz)', 'execute'); -- false
--   select has_function_privilege('authenticated', 'public.challenge_board_for(uuid, timestamptz)', 'execute'); -- false


-- ==================================================================== La notification du dimanche 19 h
-- Fonction Edge supabase/functions/notify-promo-challenge (détail en tête de son index.ts). Chaque étape avec
-- l'accord de Yllan, APRÈS l'application de ce fichier :
--   1. déployer :  node supabase/functions/sync-texts.mjs && node supabase/functions/sync-push.mjs
--                  supabase functions deploy notify-promo-challenge --project-ref vpaizbtetwsnvbpmeuab --use-api
--   2. PARTIE A puis B : essai à blanc (n'envoie rien, n'écrit rien)
--   3. PARTIE C : la tâche de chaque dimanche

-- ============ PARTIE A : essai à blanc ============
-- « at » place l'essai à un dimanche 19 h 05 (ici le 17 janvier 2027, heure de Paris = 18 h 05 UTC en hiver).
-- select net.http_post(
--   url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/notify-promo-challenge?dry=1&at=2027-01-17T18:05:00Z',
--   headers := jsonb_build_object(
--     'Content-Type',  'application/json',
--     'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_service_key'),
--     'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_secret')
--   ),
--   body    := '{}'::jsonb,
--   timeout_milliseconds := 60000
-- );

-- ============ PARTIE B : lire la réponse (10 secondes après) ============
-- select status_code, content, created from net._http_response
-- where content like '%"recoit"%' or content like 'Défi%' order by created desc limit 3;

-- ============ PARTIE C : la tâche de chaque dimanche ============
-- Toutes les 10 minutes, le dimanche de 17 h à 18 h 50 UTC : 19 h à Paris tombe à 18 h UTC en hiver et 17 h UTC en
-- été. La fonction regarde l'heure de Paris et ne fait rien en dehors de 19 h 00 à 19 h 40. Quatre passages dans la
-- fenêtre : si l'un rate, le suivant rattrape, et le journal (encouragement_log, kind promo_week) empêche le doublon.
-- select cron.schedule(
--   'reiz-defi-promos',
--   '*/10 17-18 * * 0',
--   $cron$
--   select net.http_post(
--     url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/notify-promo-challenge',
--     headers := jsonb_build_object(
--       'Content-Type',  'application/json',
--       'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_service_key'),
--       'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_secret')
--     ),
--     body    := '{}'::jsonb,
--     timeout_milliseconds := 60000
--   );
--   $cron$
-- );
-- Ce qui est parti :
-- select l.sent_at, u.username, l.ref from encouragement_log l join users u on u.id = l.user_id
-- where l.kind = 'promo_week' order by l.sent_at desc limit 50;
