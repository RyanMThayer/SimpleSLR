-- 0026: quality appraisal becomes an opt-in project feature.
-- Off by default so reviews that do not appraise see no extra UI.
-- Projects that already defined appraisal questions keep it on.

alter table public.projects
  add column if not exists appraisal_enabled boolean not null default false;

update public.projects p
   set appraisal_enabled = true
 where exists (
   select 1 from public.appraisal_questions q where q.project_id = p.id
 );
