-- Phase 44 (30/11/2026) : savoir quelles notifications ont vraiment sonné.
-- send-push écrit pushed_at quand Expo (ou Apple, pour la carte du duo) a accepté la notification. Le regroupement des
-- posts d'amis compare désormais au dernier post qui a SONNÉ : avant, un post silencieux en faisait taire un autre, et
-- sur cinq posts espacés de 35 minutes seul le premier sonnait.
-- À appliquer AVANT de déployer send-push (sans la colonne, send-push garde l'ancienne règle et l'écrit dans ses logs).
-- Appliqué en production le 30/11/2026 à 23 h 01 avec l'accord de Yllan (migration phase44_notifications_sonnees),
-- puis send-push déployé dans la foulée.

alter table public.notifications add column if not exists pushed_at timestamptz;

-- Pour retrouver vite le dernier post d'ami qui a sonné chez quelqu'un.
create index if not exists notifications_friend_post_pushed_idx
  on public.notifications (recipient_id, pushed_at)
  where type = 'friend_post' and pushed_at is not null;

-- Vérification : une ligne « pushed_at | timestamp with time zone ».
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'notifications' and column_name = 'pushed_at';

-- Revenir en arrière (après avoir remis l'ancienne fonction send-push) :
--   drop index if exists public.notifications_friend_post_pushed_idx;
--   alter table public.notifications drop column if exists pushed_at;
