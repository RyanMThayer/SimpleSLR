-- 0029: audit trail and AI provenance.
-- Run once in the Supabase SQL Editor, after 0027 (and 0028 if you have
-- it; this file does not depend on 0028). Safe to re-run.
--
-- 1. audit_events: an append-only history written ONLY by triggers.
--    screening_decisions and screening_resolutions are upserted in
--    place, and criteria edits can delete decisions in bulk, so the
--    tables themselves only ever show the latest state. Every insert,
--    change and removal of an opinion or resolution, every record
--    status change (AI prescreen removal, human restore, duplicate
--    marking) and every record deletion now leaves a row here, with
--    who did it and when. Members can read it; nobody can write,
--    edit or delete it through the API.
--
-- 2. prescreen_runs: one row per AI prescreen run (live or
--    validation), with models, prompt version and outcome counts, so
--    validation results (agreement with human screening) are kept and
--    can be reported instead of vanishing with the browser message.
--
-- 3. project_databases.platform and .search_string: PRISMA-S item 1
--    (name the platform/interface of each database) and item 8 (the
--    exact search string as run in each database).
--
-- 4. projects.registration and .protocol_url: PRISMA 2020 item 24
--    (registration and protocol).

-- ----------------------------------------------------------------
-- 1. Audit events
-- ----------------------------------------------------------------
create table if not exists public.audit_events (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  -- No foreign key: the history must outlive a deleted record.
  record_id uuid,
  entity text not null
    check (entity in ('screening_decision', 'screening_resolution', 'record_status', 'record')),
  action text not null check (action in ('insert', 'update', 'delete')),
  stage text,
  old_value jsonb,
  new_value jsonb,
  -- The signed-in user whose request made the change (null for
  -- maintenance run outside the app).
  actor uuid,
  created_at timestamptz not null default now()
);

create index if not exists audit_events_project_idx
  on public.audit_events (project_id, created_at);
create index if not exists audit_events_record_idx
  on public.audit_events (record_id);

alter table public.audit_events enable row level security;

drop policy if exists audit_events_select on public.audit_events;
create policy audit_events_select on public.audit_events
  for select to authenticated using (public.is_member(project_id));
-- Deliberately no insert/update/delete policies.

-- Opinions and resolutions.
create or replace function public.audit_screening_row()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entity text := case tg_table_name
    when 'screening_decisions' then 'screening_decision'
    else 'screening_resolution' end;
  v_old jsonb;
  v_new jsonb;
  v_project uuid;
  v_record uuid;
  v_stage text;
begin
  if tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    v_project := old.project_id; v_record := old.record_id; v_stage := old.stage;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_project := new.project_id; v_record := new.record_id; v_stage := new.stage;
  else
    v_new := to_jsonb(new);
    v_project := new.project_id; v_record := new.record_id; v_stage := new.stage;
  end if;
  -- Ignore no-op upserts (same verdict, reason and code re-saved).
  if tg_op = 'UPDATE'
     and (v_old - 'decided_at' - 'resolved_at') = (v_new - 'decided_at' - 'resolved_at') then
    return null;
  end if;
  -- A whole project being deleted cascades here; nothing to keep.
  if not exists (select 1 from public.projects where id = v_project) then
    return null;
  end if;
  insert into public.audit_events
    (project_id, record_id, entity, action, stage, old_value, new_value, actor)
  values
    (v_project, v_record, v_entity, lower(tg_op), v_stage, v_old, v_new, auth.uid());
  return null;
end $$;

drop trigger if exists audit_screening_decisions on public.screening_decisions;
create trigger audit_screening_decisions
  after insert or update or delete on public.screening_decisions
  for each row execute function public.audit_screening_row();

drop trigger if exists audit_screening_resolutions on public.screening_resolutions;
create trigger audit_screening_resolutions
  after insert or update or delete on public.screening_resolutions
  for each row execute function public.audit_screening_row();

-- Record status changes and record deletions.
create or replace function public.audit_record_row()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.status is not distinct from new.status then
      return null;
    end if;
    if not exists (select 1 from public.projects where id = new.project_id) then
      return null;
    end if;
    insert into public.audit_events
      (project_id, record_id, entity, action, old_value, new_value, actor)
    values (
      new.project_id, new.id, 'record_status', 'update',
      jsonb_build_object('status', old.status),
      jsonb_build_object('status', new.status, 'duplicate_of', new.duplicate_of),
      auth.uid()
    );
  else
    if not exists (select 1 from public.projects where id = old.project_id) then
      return null;
    end if;
    insert into public.audit_events
      (project_id, record_id, entity, action, old_value, actor)
    values (
      old.project_id, old.id, 'record', 'delete',
      jsonb_build_object(
        'title', old.title, 'doi', old.doi, 'status', old.status,
        'source_label', old.source_label
      ),
      auth.uid()
    );
  end if;
  return null;
end $$;

drop trigger if exists audit_records on public.records;
create trigger audit_records
  after update of status or delete on public.records
  for each row execute function public.audit_record_row();

-- Nobody calls these directly.
revoke all on function public.audit_screening_row() from public, anon, authenticated;
revoke all on function public.audit_record_row() from public, anon, authenticated;

-- ----------------------------------------------------------------
-- 2. Prescreen runs
-- ----------------------------------------------------------------
create table if not exists public.prescreen_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  mode text not null check (mode in ('live', 'validate')),
  models text[] not null default '{}',
  prompt_version text not null,
  -- Records sent to the pipeline in this run.
  evaluated integer not null default 0,
  -- Live: records removed. Validate: records it WOULD have removed.
  removed integer not null default 0,
  failed integer not null default 0,
  -- Validate only: records the team included at title/abstract, and
  -- how many of those the prescreen would have removed (should be 0).
  human_included integer,
  human_included_removed integer,
  stopped_early boolean not null default false,
  started_by uuid not null references public.profiles(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists prescreen_runs_project_idx
  on public.prescreen_runs (project_id, started_at);

alter table public.prescreen_runs enable row level security;

drop policy if exists prescreen_runs_select on public.prescreen_runs;
create policy prescreen_runs_select on public.prescreen_runs
  for select to authenticated using (public.is_member(project_id));
drop policy if exists prescreen_runs_insert on public.prescreen_runs;
create policy prescreen_runs_insert on public.prescreen_runs
  for insert to authenticated
  with check (public.is_member(project_id) and started_by = auth.uid());

-- ----------------------------------------------------------------
-- 3. PRISMA-S: platform and search string as run, per database
-- ----------------------------------------------------------------
alter table public.project_databases
  add column if not exists platform text,
  add column if not exists search_string text;

-- ----------------------------------------------------------------
-- 4. PRISMA 2020 item 24: registration and protocol
-- ----------------------------------------------------------------
alter table public.projects
  add column if not exists registration text,
  add column if not exists protocol_url text;
