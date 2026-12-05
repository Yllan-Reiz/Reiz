-- Phase 48 : le bilan du cercle, chaque dimanche à 18 h (heure du membre)
-- ========================================================================
-- ÉTAT AU 04/12/2026, 20 h 40 : la fonction Edge `notify-week-bilan` est DÉPLOYÉE (étape 1), l'essai à blanc sur la
-- vraie base est fait (étape 2 : 72 comptes, 1 seul recevrait, Yllan, interrupteur éteint), et un vrai envoi est parti
-- sur le seul téléphone de Yllan (étape 3 : « Bilan envoyé à 1 », rien noté au journal).
-- LA TÂCHE PLANIFIÉE N'EXISTE PAS (étape 4 non faite) : aucun bilan ne part tout seul. Chaque étape avec l'accord de Yllan :
--   1. déployer la fonction :  supabase functions deploy notify-week-bilan
--      (avant : node supabase/functions/sync-texts.mjs && node supabase/functions/sync-push.mjs)
--   2. PARTIE A puis B : essai à blanc sur la vraie base (n'envoie rien, n'écrit rien)
--   3. PARTIE C : un vrai envoi, sur le seul téléphone de Yllan
--   4. PARTIE D : la tâche de chaque dimanche
--
-- Ce que fait la fonction (détail en tête de supabase/functions/notify-week-bilan/index.ts) :
--   une notification par membre, le dimanche entre 18 h 00 et 18 h 40 à SON heure, qui dit combien d'amis ont validé
--   leur semaine, qui a validé en premier, et s'il peut encore valider la sienne avant minuit. Elle ne part pas si
--   le membre n'a aucun ami dans la semaine, s'il a coupé les encouragements, ou s'il n'y a rien à dire.
--   Une seule par semaine : chaque envoi est noté dans encouragement_log (kind 'week_bilan', ref 'bilan:<lundi>').
--   Tant que l'interrupteur OPEN_TO_ALL de la fonction est éteint, seuls les comptes de TESTERS la reçoivent
--   (même réglage que FEATURES.circleWeek et CIRCLE_WEEK_TESTERS dans src/lib/features.ts : à ouvrir ENSEMBLE,
--   sinon un membre reçoit un bilan qui ouvre un fil sans tableau).
--
-- Aucune table ni colonne nouvelle. Les secrets viennent du coffre (Vault), comme pour les autres tâches.


-- ============ PARTIE A : essai à blanc (n'envoie rien, n'écrit rien) ============
-- « dry=1 » : la fonction répond la liste de ce qu'elle enverrait. « at » place l'essai à une autre heure
-- (ici dimanche 6 décembre 2026, 18 h 05 à Paris). Sans « at », c'est l'heure réelle : hors dimanche 18 h,
-- la réponse est « Bilan : personne à cette heure ».

select net.http_post(
  url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/notify-week-bilan?dry=1&at=2026-12-06T17:05:00Z',
  headers := jsonb_build_object(
    'Content-Type',  'application/json',
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_service_key'),
    'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_secret')
  ),
  body    := '{}'::jsonb,
  timeout_milliseconds := 60000
);


-- ============ PARTIE B : lire la réponse (10 secondes après) ============
-- status_code doit valoir 200. Chaque ligne : le pseudo, « cercle » (validés / total), « lui » (ses séances),
-- « recoit » (oui ou non), « pourquoi_non », et le texte exact de la notification.

select status_code, content, created
from net._http_response
where content like '%"recoit"%' or content like 'Bilan%'
order by created desc
limit 3;


-- ============ PARTIE C : un vrai envoi, sur un seul téléphone ============
-- « only » = le pseudo, « force=1 » = tout de suite, quel que soit le jour. N'écrit pas dans le journal :
-- le vrai bilan du dimanche partira quand même. « force » est refusé sans « only ».

-- select net.http_post(
--   url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/notify-week-bilan?only=yllan&force=1',
--   headers := jsonb_build_object(
--     'Content-Type',  'application/json',
--     'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_service_key'),
--     'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_secret')
--   ),
--   body    := '{}'::jsonb,
--   timeout_milliseconds := 60000
-- );


-- ============ PARTIE D : la tâche de chaque dimanche ============
-- Toutes les 10 minutes, le dimanche et le lundi en heure UTC : le dimanche 18 h d'un membre aux États-Unis tombe
-- le lundi en UTC. La fonction ne lit que la table users tant que personne n'est à son dimanche 18 h, puis s'arrête.
-- Quatre passages tombent dans la fenêtre de 40 minutes : si l'un rate, le suivant rattrape, et le journal empêche
-- le doublon.

-- select cron.schedule(
--   'reiz-bilan-cercle',
--   '*/10 * * * 0,1',
--   $cron$
--   select net.http_post(
--     url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/notify-week-bilan',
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

-- Contrôle : la tâche existe et elle est active.
-- select jobname, schedule, active from cron.job where jobname = 'reiz-bilan-cercle';

-- Ce qui est parti (une ligne par membre et par semaine) :
-- select l.sent_at, u.username, l.ref from encouragement_log l join users u on u.id = l.user_id
-- where l.kind = 'week_bilan' order by l.sent_at desc limit 50;

-- Pour l'arrêter :
-- select cron.unschedule('reiz-bilan-cercle');
