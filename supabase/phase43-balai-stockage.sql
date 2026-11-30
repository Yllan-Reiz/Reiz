-- Phase 43 : balai du stockage (30/11/2026)
--
-- Pourquoi : supprimer un post ou un objectif laissait sa photo ou sa vidéo dans le bucket « updates » pour toujours
-- (36 fichiers, 92 Mo le 30/11/2026). L'app efface maintenant ses fichiers elle-même ; ce balai rattrape ce qui passe
-- quand même au travers (réseau coupé, vidéo préparée puis abandonnée, suppression de compte interrompue).
--
-- Deux morceaux :
--   - la fonction SQL ci-dessous, qui LISTE les fichiers orphelins (elle ne supprime rien, elle ne fait que lire) ;
--   - la fonction Edge supabase/functions/storage-cleanup, qui les efface par l'API du stockage. Supabase interdit
--     d'effacer directement dans la table storage.objects.
--
-- Mode d'emploi (SQL Editor de Supabase), dans cet ordre :
--   1. Exécuter la PARTIE A.
--   2. Déployer la fonction Edge :  supabase functions deploy storage-cleanup
--   3. Exécuter la PARTIE B (simulation), attendre 10 secondes, exécuter la PARTIE C et lire la réponse.
--   4. Si la réponse est bonne, exécuter la PARTIE D (passage chaque lundi).
-- Aucun secret à copier : la tâche lit les deux mêmes secrets que les autres tâches dans Vault (phase 32), et la
-- fonction Edge lit CRON_SECRET et SERVICE_KEY, déjà en place.


-- ============ PARTIE A : la liste des fichiers orphelins ============
-- Un fichier est orphelin si :
--   - aucun post (updates.photo_url) ni aucun profil (users.avatar_url) ne le cite. D'anciens enregistrements
--     contiennent une adresse complète au lieu du chemin : on compare sur ce qui suit « /object/public/updates/ »,
--     sans la partie après « ? ». Par prudence, un fichier est aussi gardé dès qu'une valeur CONTIENT son chemin ;
--   - il a plus de 24 heures (une vidéo est envoyée en avance, avant que son post existe). La marge ne peut pas
--     descendre sous 24 heures, même si on demande moins ;
--   - ce n'est pas une photo de profil (avatars/<id>.jpg) dont le propriétaire existe encore.

create or replace function public.storage_orphans(marge_heures integer default 24)
returns table (path text, size_bytes bigint, created_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with refs as materialized (
    select split_part(
             case when u.photo_url like 'http%'
                  then substring(u.photo_url from '/object/(?:public|sign)/updates/(.*)$')
                  else u.photo_url end, '?', 1) as path
    from public.updates u
    where u.photo_url is not null and u.photo_url <> ''
    union
    select split_part(
             case when p.avatar_url like 'http%'
                  then substring(p.avatar_url from '/object/(?:public|sign)/updates/(.*)$')
                  else p.avatar_url end, '?', 1)
    from public.users p
    where p.avatar_url is not null and p.avatar_url <> ''
  ),
  candidats as materialized (
    select o.name, (o.metadata->>'size')::bigint as size_bytes, o.created_at
    from storage.objects o
    where o.bucket_id = 'updates'
      and greatest(o.created_at, o.updated_at) < now() - make_interval(hours => greatest(coalesce(marge_heures, 24), 24))
      and not exists (select 1 from refs r where r.path = o.name)
      and not (
        o.name like 'avatars/%'
        and exists (
          select 1 from public.users p
          where p.id::text = regexp_replace(split_part(o.name, '/', 2), '\.[^.]*$', '')
        )
      )
  )
  select c.name, c.size_bytes, c.created_at
  from candidats c
  where not exists (select 1 from public.updates u where position(c.name in u.photo_url) > 0)
    and not exists (select 1 from public.users p where position(c.name in p.avatar_url) > 0)
  order by c.created_at;
$$;

-- Seul le serveur peut l'appeler : ni un visiteur, ni un compte connecté.
revoke all on function public.storage_orphans(integer) from public, anon, authenticated;
grant execute on function public.storage_orphans(integer) to service_role;

-- Contrôle : la liste, telle que le balai la voit.
-- select path, pg_size_pretty(size_bytes) as poids, created_at from public.storage_orphans();


-- ============ PARTIE B : essai à blanc (ne supprime rien) ============
-- Sans « apply », la fonction Edge répond seulement ce qu'elle effacerait.

select net.http_post(
  url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/storage-cleanup',
  headers := jsonb_build_object(
    'Content-Type',  'application/json',
    'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_service_key'),
    'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_secret')
  ),
  body    := '{}'::jsonb,
  timeout_milliseconds := 60000
);


-- ============ PARTIE C : lire la réponse (10 secondes après) ============
-- status_code doit valoir 200. « a_supprimer » (essai) ou « supprimes » (vrai passage) donne les fichiers.

select status_code, content::jsonb, created
from net._http_response
where content like '%orphelins_trouves%' or content like '%plafond%'
order by created desc
limit 3;


-- ============ PARTIE D : le passage de chaque semaine ============
-- Chaque lundi à 3 h UTC (4 h à Paris l'hiver, 5 h l'été). « apply » : true = il efface vraiment.
-- Au-delà de 50 fichiers orphelins d'un coup, la fonction ne supprime rien et répond 409 : à regarder à la main.

select cron.schedule(
  'reiz-balai-stockage',
  '0 3 * * 1',
  $cron$
  select net.http_post(
    url     := 'https://vpaizbtetwsnvbpmeuab.supabase.co/functions/v1/storage-cleanup',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_service_key'),
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reiz_cron_secret')
    ),
    body    := '{"apply": true}'::jsonb,
    timeout_milliseconds := 60000
  );
  $cron$
);

-- Contrôle : la tâche existe et elle est active.
-- select jobname, schedule, active from cron.job where jobname = 'reiz-balai-stockage';

-- Pour l'arrêter un jour :
-- select cron.unschedule('reiz-balai-stockage');
