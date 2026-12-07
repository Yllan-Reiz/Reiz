-- Phase 49 : « Il ne manque que toi » (07/12/2026)
-- =================================================
-- Quand tous les amis de ta semaine l'ont validée sauf toi (2 amis au moins), et que tu peux encore y arriver :
-- « Il ne manque que toi. Tes 4 amis ont validé leur semaine. Une séance et ton cercle est au complet. »
-- Calcul dans la fonction notify-week-bilan, appelée avec ?mode=last (détail en tête de son index.ts).
-- Une fois par semaine au plus, entre 9 h et 22 h à l'heure du membre. Aucune table ni colonne nouvelle.
-- Le bilan du dimanche (même fonction, sans mode) n'est PAS planifié par cette tâche : il reste à faire (phase 48).

-- Essai à blanc sur la vraie base (n'envoie rien, n'écrit rien), puis lire la réponse dans net._http_response :
-- select net.http_post(
--   url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/notify-week-bilan?mode=last&dry=1',
--   headers := jsonb_build_object('Content-Type', 'application/json',
--     'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_service_key'),
--     'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_secret')),
--   body := '{}'::jsonb, timeout_milliseconds := 60000);

-- La tâche : toutes les 10 minutes, tous les jours.
select cron.schedule(
  'reiz-dernier-du-cercle',
  '*/10 * * * *',
  $cron$
  select net.http_post(
    url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/notify-week-bilan?mode=last',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_service_key'),
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_secret')
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $cron$
);

-- Pour l'arrêter : select cron.unschedule('reiz-dernier-du-cercle');
