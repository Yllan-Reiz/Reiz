-- Phase 47 : ceux qui postent le plus sont proposés en premier (02/12/2026, demande de Yllan : « affiche aussi les
-- personnes qui postent le plus au début sur tous les endroits où l'on voit ça, c'est logique »).
--
-- Partout où Reiz propose des gens à ajouter, l'ordre vient du serveur. Cette phase change seulement ce classement,
-- dans les quatre fonctions concernées. Rien d'autre ne bouge : mêmes personnes, mêmes colonnes, mêmes droits.
--
--   suggest_friends  (rangée « Tu connais peut-être » du fil, « Amis recommandés », inscription)
--       avant : le plus d'amis en commun d'abord            après : le plus de posts d'abord, puis les amis en commun
--   new_members      (« Nouveaux sur Reiz », inscription)
--       avant : amis en commun, puis les plus récents       après : le plus de posts, puis amis en commun, puis récents
--   discover_people  (recherche et pastilles de sport)
--       avant : type de résultat, puis amis en commun       après : type de résultat, puis le plus de posts, puis amis
--   discover_feed    (fil de découverte flouté, « membres qui postent » de l'inscription)
--       avant : amis d'amis d'abord, puis séance récente    après : amis d'amis d'abord, puis le plus de posts
--       (les amis d'amis restent devant : c'était la demande du 26/11, avec « En commun : Ilan »)
--
-- « Le plus de posts » = nombre de séances des 30 derniers jours sur un objectif « Mon cercle » ou « Public », c'est-à-
-- dire celles qu'un nouvel ami verra vraiment. Seul l'ordre change : ce nombre n'est jamais envoyé à l'app.
--
-- Le bloc relit la définition en place et n'y remplace que la ligne du tri : aucune fonction n'est retapée à la main.
-- Il peut être relancé sans risque (une fonction déjà passée est laissée telle quelle) et s'arrête sans rien changer
-- si un tri n'a pas la forme attendue.

do $do$
declare
  v_act text := '(select count(*) from public.updates ap join public.objectives ao on ao.id = ap.objective_id '
             || 'where ap.user_id = %s and ap.created_at > now() - interval ''30 days'' and ao.visibility in (''friends'', ''public''))';
  r record;
  d text;
begin
  for r in
    select * from (values
      ('public.suggest_friends(integer)',
       'order by mutual desc, u.full_name',
       'order by /* phase 47 */ ' || format(v_act, 'u.id') || ' desc, mutual desc, u.full_name'),
      ('public.new_members(integer)',
       'order by mutual desc, u.created_at desc',
       'order by /* phase 47 */ ' || format(v_act, 'u.id') || ' desc, mutual desc, u.created_at desc'),
      ('public.discover_people(text[], integer)',
       'order by b.rank, mutual desc, u.full_name',
       'order by /* phase 47 */ b.rank, ' || format(v_act, 'u.id') || ' desc, mutual desc, u.full_name'),
      ('public.discover_feed(integer, boolean)',
       'order by (coalesce(mu.n, 0) > 0) desc, lp.created_at desc',
       'order by /* phase 47 */ (coalesce(mu.n, 0) > 0) desc, ' || format(v_act, 'lp.user_id') || ' desc, lp.created_at desc')
    ) as t(fn, avant, apres)
  loop
    d := pg_get_functiondef(r.fn::regprocedure);
    if position('/* phase 47 */' in d) > 0 then continue; end if;
    if position(r.avant in d) = 0 then raise exception 'Phase 47 : tri attendu introuvable dans %', r.fn; end if;
    execute replace(d, r.avant, r.apres);
  end loop;
end $do$;

-- Retour arrière : le même bloc à l'envers, qui remet les quatre tris d'avant.
--
-- do $do$
-- declare r record; d text; i int; j int;
-- begin
--   for r in
--     select * from (values
--       ('public.suggest_friends(integer)',         'order by mutual desc, u.full_name'),
--       ('public.new_members(integer)',             'order by mutual desc, u.created_at desc'),
--       ('public.discover_people(text[], integer)', 'order by b.rank, mutual desc, u.full_name'),
--       ('public.discover_feed(integer, boolean)',  'order by (coalesce(mu.n, 0) > 0) desc, lp.created_at desc')
--     ) as t(fn, avant)
--   loop
--     d := pg_get_functiondef(r.fn::regprocedure);
--     i := position('order by /* phase 47 */' in d);
--     if i = 0 then continue; end if;
--     j := position(E'\n' in substr(d, i));
--     execute substr(d, 1, i - 1) || r.avant || substr(d, i + j - 1);
--   end loop;
-- end $do$;
