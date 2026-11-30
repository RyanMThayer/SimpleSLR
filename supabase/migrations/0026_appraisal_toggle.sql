-- 0026: quality appraisal becomes an opt-in project feature, and
-- verdicts gain "partly" for the Kitchenham and Charters (2007)
-- Yes / Partly / No scale (scored 1 / 0.5 / 0 on the Report).
-- Off by default so reviews that do not appraise see no extra UI.
-- Projects that already defined appraisal questions keep it on.

alter table public.projects
  add column if not exists appraisal_enabled boolean not null default false;

update public.projects p
   set appraisal_enabled = true
 where exists (
   select 1 from public.appraisal_questions q where q.project_id = p.id
 );

alter table public.appraisal_judgments
  drop constraint if exists appraisal_judgments_verdict_check;
alter table public.appraisal_judgments
  add constraint appraisal_judgments_verdict_check
  check (verdict in ('yes', 'partly', 'no', 'unclear', 'na'));
