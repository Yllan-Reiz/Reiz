-- Phase 45 (01/12/2026) : les ambassadeurs de Reiz.
-- Une petite liste, tenue par l'équipe, de membres qui :
--   1. portent le sceau bleu des comptes certifiés à côté de leur nom (fil, profils, listes, commentaires) ;
--   2. sont publics : les posts de leurs objectifs réglés sur « Public » entrent dans le fil de tous les membres,
--      amis ou non, et ne sont jamais floutés ;
--   3. ont leur grande carte en tête de l'onglet Amis (« Ambassadeurs Reiz » : dernière séance, jauge, série).
--
-- AUCUNE règle de sécurité n'est modifiée. Le serveur montrait déjà à tout membre les posts d'un objectif réglé sur
-- « Public » (can_see_update, objectives_select, lecture du stockage). Être ambassadeur ne rend donc public que ce
-- que la personne a elle-même réglé sur Public : un objectif « Mon cercle », « Cercle proche » ou « Moi seul » reste
-- réservé. Dans l'app, les nouveaux objectifs d'un ambassadeur sont Publics d'office (il peut le changer).
--
-- Pourquoi une table à part et pas une colonne sur `users` : un membre a le droit de modifier sa propre ligne de
-- `users`. Avec une colonne, il faudrait un garde-fou pour qu'il ne se nomme pas ambassadeur tout seul. Ici,
-- l'app n'a que le droit de LIRE : nommer ou retirer un ambassadeur ne se fait que depuis l'éditeur SQL.
--
-- Sans cette table, l'app ne plante pas : la liste reste vide, aucun sceau, pas de section (src/lib/ambassadors.ts).
--
-- Appliqué en production le 01/12/2026 vers 20 h (migration phase45_ambassadeurs), à la demande de Yllan, avec les
-- deux premiers ambassadeurs : @yllan et @nathan5612. Essai à blanc du même soir, vu par un membre qui n'est l'ami
-- d'aucun des deux : 2 ambassadeurs lus, les 2 posts publics de nathan5612 visibles avec leurs médias, aucun post de
-- yllan (ses objectifs étaient encore sur « Mon cercle »), écriture dans la table refusée.

create table if not exists public.ambassadors (
  -- Un membre = une ligne. Si le compte est supprimé, la ligne part avec.
  user_id uuid primary key references public.users(id) on delete cascade,
  -- Ordre dans la section de l'onglet Amis : le plus petit d'abord.
  position int not null default 0,
  since timestamptz not null default now()
);

alter table public.ambassadors enable row level security;

-- Lecture pour tout membre connecté. Aucune règle d'écriture : l'app ne peut ni ajouter, ni modifier, ni retirer.
drop policy if exists ambassadors_select on public.ambassadors;
create policy ambassadors_select on public.ambassadors
  for select to authenticated using (true);

revoke all on public.ambassadors from anon, authenticated;
grant select on public.ambassadors to authenticated;

-- Vérification : une ligne « ambassadors_select | SELECT ».
select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'ambassadors';

-- Les deux premiers ambassadeurs (01/12/2026).
insert into public.ambassadors (user_id, position)
select u.id, case u.username when 'yllan' then 0 else 1 end
from public.users u
where u.username in ('yllan', 'nathan5612')
on conflict (user_id) do nothing;

-- Nommer un ambassadeur (remplacer le pseudo, sans @) :
--   insert into public.ambassadors (user_id, position)
--   select id, 0 from public.users where username = 'pseudo'
--   on conflict (user_id) do nothing;
--
-- Retirer un ambassadeur :
--   delete from public.ambassadors where user_id = (select id from public.users where username = 'pseudo');
--
-- Rendre publics les objectifs d'un ambassadeur qui étaient sur « Mon cercle » (lui-même peut le faire dans l'app :
-- l'objectif, Modifier, « Public »). ATTENTION : tout l'historique de ces objectifs devient visible de tous les membres.
--   update public.objectives set visibility = 'public'
--   where visibility = 'friends' and user_id = (select id from public.users where username = 'pseudo');
--
-- Voir la liste :
--   select u.username, u.full_name, a.position, a.since
--   from public.ambassadors a join public.users u on u.id = a.user_id order by a.position, a.since;
--
-- Revenir en arrière (l'app retombe toute seule sur « aucun ambassadeur ») :
--   drop table if exists public.ambassadors;
