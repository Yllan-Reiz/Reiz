-- Phase 57 (12/12/2026) : l'objectif course.
--
-- Remarque de Soinic (ambassadeur, athlétisme), rapportée par Yllan : « il a mis un objectif de 10 km, sauf que des
-- fois, pour faire 10 km, il fait du 13 km ». En course, l'entraînement ne ressemble pas à l'objectif : le chiffre
-- d'un objectif « record » (10 km) ne peut pas monter sortie après sortie comme une charge en muscu.
--
-- Un objectif course est un objectif à rythme comme les autres (3 sorties par semaine, rappels, flamme), avec en plus
-- l'épreuve visée : race_km (10) et race_min (50, ou vide pour « juste le finir »). Chaque post peut noter sa sortie :
-- run_km et run_min, facultatifs. L'objectif est atteint le jour où une sortie fait l'épreuve (assez longue, et à
-- l'allure visée si un temps est donné). Tout est calculé dans l'app (src/lib/race.ts).
--
-- Colonnes vides par défaut : rien ne change pour les objectifs et les posts existants. Les règles d'accès (RLS) des
-- deux tables s'appliquent telles quelles.
--
-- Retour arrière : en bas du fichier.

alter table public.objectives
  add column if not exists race_km numeric check (race_km is null or (race_km > 0 and race_km <= 1000)),
  add column if not exists race_min numeric check (race_min is null or (race_min > 0 and race_min <= 6000));

alter table public.updates
  add column if not exists run_km numeric check (run_km is null or (run_km > 0 and run_km <= 1000)),
  add column if not exists run_min numeric check (run_min is null or (run_min > 0 and run_min <= 6000));

-- Retour arrière :
--   alter table public.objectives drop column if exists race_km, drop column if exists race_min;
--   alter table public.updates drop column if exists run_km, drop column if exists run_min;
-- (et FEATURES.raceGoal à false dans l'app)
