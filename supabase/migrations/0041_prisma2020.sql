-- 0041: PRISMA2020 flow diagram boxes.
-- Run once in the Supabase SQL Editor, after 0040. Safe to re-run.
--
-- The flow diagram follows the box set of the PRISMA2020 R package and
-- Shiny app (Haddaway et al., 2022, https://doi.org/10.1002/cl2.1230).
-- Three additions make the remaining boxes computable:
--
-- 1. Each search source has a type. Registers count under "Registers"
--    in the databases and registers column; websites and organizations
--    count in the "other methods" column, next to citation searching.
-- 2. A review update records how many studies, and reports of them,
--    the previous version included ("Previous studies" column).
-- 3. Optional links and hover text per diagram box, imported from the
--    PRISMA2020 CSV template, for the interactive HTML export.

alter table public.project_databases
  add column if not exists source_type text not null default 'database';

alter table public.project_databases
  drop constraint if exists project_databases_source_type_check;
alter table public.project_databases
  add constraint project_databases_source_type_check
  check (source_type in ('database', 'register', 'website', 'organization'));

alter table public.projects
  add column if not exists previous_studies integer,
  add column if not exists previous_reports integer,
  add column if not exists prisma_links jsonb not null default '{}'::jsonb;

alter table public.projects drop constraint if exists projects_previous_counts_check;
alter table public.projects
  add constraint projects_previous_counts_check
  check (
    (previous_studies is null or previous_studies >= 0)
    and (previous_reports is null or previous_reports >= 0)
  );
