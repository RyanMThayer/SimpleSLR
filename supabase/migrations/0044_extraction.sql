-- 0044: structured data extraction.
-- Run once in the Supabase SQL Editor, after 0043. Safe to re-run.
--
-- A team-defined extraction form (fields with a definition and a
-- type), filled in per included study in the reading room. It follows
-- Kitchenham and Charters (2007, section 6.4): the form is piloted on a
-- sample of studies, and extraction is done by one researcher, by an
-- extractor and a checker, or independently by two or more researchers
-- whose disagreements are resolved by consensus and recorded. The
-- Report shows the result as a characteristics-of-included-studies
-- table (PRISMA 2020 items 9, 10b and 17).
--
-- Value rows with extractor_id null hold the team's final values in
-- every mode. In independent mode each reviewer also keeps their own
-- rows; the database hides other reviewers' rows for a study until you
-- have marked your own extraction of it as done (or the team resolved
-- it), and locks your own rows from then on, so agreement figures stay
-- honest.

-- ----------------------------------------------------------------
-- 1. Project settings
-- ----------------------------------------------------------------
alter table public.projects
  add column if not exists extraction_enabled boolean not null default false,
  add column if not exists extraction_mode text not null default 'single',
  add column if not exists extraction_pilot_closed_at timestamptz,
  add column if not exists extraction_pilot_studies integer;

alter table public.projects drop constraint if exists projects_extraction_mode_check;
alter table public.projects
  add constraint projects_extraction_mode_check
  check (extraction_mode in ('single', 'checker', 'independent'));

-- ----------------------------------------------------------------
-- 2. Tables
-- ----------------------------------------------------------------
create table if not exists public.extraction_fields (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  label text not null,
  -- What the field means and how to fill it (PRISMA 2020 item 10b).
  definition text,
  kind text not null default 'text'
    check (kind in ('text', 'long_text', 'single', 'multi', 'number', 'yes_no')),
  options text[] not null default '{}',
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.extraction_values (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  field_id uuid not null references public.extraction_fields(id) on delete cascade,
  -- Null = the team's final value; a uuid = that reviewer's own value
  -- in independent mode.
  extractor_id uuid references public.profiles(id) on delete cascade,
  -- A string, a list of strings, a number or a boolean, by field kind.
  value jsonb,
  -- The report does not give this information.
  not_reported boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create unique index if not exists extraction_values_final_key
  on public.extraction_values (field_id, record_id)
  where extractor_id is null;
create unique index if not exists extraction_values_reviewer_key
  on public.extraction_values (field_id, record_id, extractor_id)
  where extractor_id is not null;

-- Who finished which step for a study: 'extracted' (an extractor is
-- done), 'checked' (a checker confirmed the values) or 'resolved' (the
-- consensus values are settled after independent extraction).
create table if not exists public.extraction_status (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  step text not null check (step in ('extracted', 'checked', 'resolved')),
  created_at timestamptz not null default now(),
  unique (record_id, user_id, step)
);

-- The separate record of corrections and disagreements that
-- Kitchenham and Charters (2007, section 6.4.3) ask for: a checker's
-- correction of an extractor's value, or a consensus value chosen
-- after independent extraction. Append-only.
create table if not exists public.extraction_log (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  field_id uuid references public.extraction_fields(id) on delete cascade,
  kind text not null check (kind in ('correction', 'resolution')),
  before jsonb,
  after jsonb,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now()
);

create index if not exists extraction_fields_project_idx on public.extraction_fields (project_id);
create index if not exists extraction_values_project_idx on public.extraction_values (project_id);
create index if not exists extraction_values_record_idx on public.extraction_values (record_id);
create index if not exists extraction_values_extractor_idx on public.extraction_values (extractor_id);
create index if not exists extraction_values_updated_by_idx on public.extraction_values (updated_by);
create index if not exists extraction_status_project_idx on public.extraction_status (project_id);
create index if not exists extraction_status_user_idx on public.extraction_status (user_id);
create index if not exists extraction_log_project_idx on public.extraction_log (project_id);
create index if not exists extraction_log_record_idx on public.extraction_log (record_id);
create index if not exists extraction_log_field_idx on public.extraction_log (field_id);
create index if not exists extraction_log_changed_by_idx on public.extraction_log (changed_by);

-- ----------------------------------------------------------------
-- 3. Row level security
-- ----------------------------------------------------------------
alter table public.extraction_fields enable row level security;
alter table public.extraction_values enable row level security;
alter table public.extraction_status enable row level security;
alter table public.extraction_log enable row level security;

-- True once the current user marked their own extraction of a study
-- as done. Security definer so the value policies can call it without
-- recursing through extraction_status's own policies.
create or replace function public.extraction_done(p_record uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.extraction_status s
     where s.record_id = p_record
       and s.user_id = (select auth.uid())
       and s.step = 'extracted'
  );
$$;
revoke execute on function public.extraction_done(uuid) from public, anon;
grant execute on function public.extraction_done(uuid) to authenticated;

-- True once a study's independent values may be shown to the current
-- user: they finished their own extraction of it, or the team already
-- resolved it (then blinding no longer matters, and everyone's Report
-- computes agreement over the same values).
create or replace function public.extraction_visible(p_record uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.extraction_done(p_record)
      or exists (
        select 1 from public.extraction_status s
         where s.record_id = p_record
           and s.step = 'resolved'
      );
$$;
revoke execute on function public.extraction_visible(uuid) from public, anon;
grant execute on function public.extraction_visible(uuid) to authenticated;

-- Fields: members read, owners write (the appraisal questions pattern).
drop policy if exists extraction_fields_select on public.extraction_fields;
create policy extraction_fields_select on public.extraction_fields
  for select to authenticated using (public.is_member(project_id));
drop policy if exists extraction_fields_insert on public.extraction_fields;
create policy extraction_fields_insert on public.extraction_fields
  for insert to authenticated with check (public.is_owner(project_id));
drop policy if exists extraction_fields_update on public.extraction_fields;
create policy extraction_fields_update on public.extraction_fields
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
drop policy if exists extraction_fields_delete on public.extraction_fields;
create policy extraction_fields_delete on public.extraction_fields
  for delete to authenticated using (public.is_owner(project_id));

-- Values: members read the final values and their own; other
-- reviewers' values only after finishing their own extraction of that
-- study, or once the team resolved it. A member writes the final values, or their own values until
-- they mark their extraction done.
drop policy if exists extraction_values_select on public.extraction_values;
create policy extraction_values_select on public.extraction_values
  for select to authenticated
  using (
    public.is_member(project_id)
    and (
      extractor_id is null
      or extractor_id = (select auth.uid())
      or public.extraction_visible(record_id)
    )
  );
drop policy if exists extraction_values_insert on public.extraction_values;
create policy extraction_values_insert on public.extraction_values
  for insert to authenticated
  with check (
    public.is_member(project_id)
    and (
      extractor_id is null
      or (extractor_id = (select auth.uid()) and not public.extraction_done(record_id))
    )
  );
drop policy if exists extraction_values_update on public.extraction_values;
create policy extraction_values_update on public.extraction_values
  for update to authenticated
  using (
    public.is_member(project_id)
    and (
      extractor_id is null
      or (extractor_id = (select auth.uid()) and not public.extraction_done(record_id))
    )
  )
  with check (
    public.is_member(project_id)
    and (
      extractor_id is null
      or (extractor_id = (select auth.uid()) and not public.extraction_done(record_id))
    )
  );
drop policy if exists extraction_values_delete on public.extraction_values;
create policy extraction_values_delete on public.extraction_values
  for delete to authenticated
  using (
    public.is_member(project_id)
    and (
      extractor_id is null
      or (extractor_id = (select auth.uid()) and not public.extraction_done(record_id))
    )
  );

-- Status: members read all and add their own steps. Removing a step
-- is for owners (reopening a study) or your own unfinished-check
-- steps; an independent extractor cannot unmark 'extracted' after
-- seeing the others.
drop policy if exists extraction_status_select on public.extraction_status;
create policy extraction_status_select on public.extraction_status
  for select to authenticated using (public.is_member(project_id));
drop policy if exists extraction_status_insert on public.extraction_status;
create policy extraction_status_insert on public.extraction_status
  for insert to authenticated
  with check (public.is_member(project_id) and user_id = (select auth.uid()));
drop policy if exists extraction_status_delete on public.extraction_status;
create policy extraction_status_delete on public.extraction_status
  for delete to authenticated
  using (
    public.is_owner(project_id)
    or (
      public.is_member(project_id)
      and user_id = (select auth.uid())
      and step <> 'extracted'
    )
  );

-- Log: members read all and append their own entries.
drop policy if exists extraction_log_select on public.extraction_log;
create policy extraction_log_select on public.extraction_log
  for select to authenticated using (public.is_member(project_id));
drop policy if exists extraction_log_insert on public.extraction_log;
create policy extraction_log_insert on public.extraction_log
  for insert to authenticated
  with check (public.is_member(project_id) and changed_by = (select auth.uid()));
