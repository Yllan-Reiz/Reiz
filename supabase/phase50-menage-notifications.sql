-- Phase 50 : ménage des notifications (08/12/2026)
-- ================================================
-- Deux tâches planifiées qui ne servaient plus :
--   reiz-rappel-quotidien : l'ancien rappel de 18 h (notify-daily-reminder), éteint depuis que le rappel du jour
--     (notify-moment, tâche reiz-moment) le remplace.
--   reiz-defis-fin : clôturait chaque matin les défis (duels d'une semaine). Les défis sont cachés de l'app depuis le
--     05/11/2026 (FEATURES.duels = false) et aucun n'est en cours : elle ne faisait plus rien.
-- Six vieilles fonctions retirées du serveur et du dépôt (aucun appel dans les journaux, aucun déclencheur, aucune
-- tâche ne les visait ; tout passe par send-push et notify-moment) : notify-comment, notify-like, notify-friend-post,
-- notify-friend-request, notify-random-reminder, notify-daily-reminder. Leur code reste dans l'historique git.

select cron.unschedule('reiz-rappel-quotidien');
select cron.unschedule('reiz-defis-fin');

-- Le jour où les défis reviennent (FEATURES.duels = true), remettre leur clôture du matin :
-- select cron.schedule('reiz-defis-fin', '0 7 * * *', $$select public.duel_close_due()$$);
