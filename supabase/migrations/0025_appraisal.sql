-- 0025: critical appraisal of included studies.
-- Team-defined appraisal questions (the team names and cites the
-- instrument they adapted, e.g. MMAT or a CASP checklist), judged
-- per study on a fixed Yes/No/Unclear/NA scale, with a per-study
-- note. Two modes on the project, mirroring independent screening:
-- shared (one team appraisal per study, appraiser_id null) or
-- independent (one row set per reviewer). Appraisal is descriptive
-- only: it never changes screening outcomes or PRISMA counts.

alter table public.projects
  add column if not exists appraisal_instrument text,
  add column if not exists appraisal_independent boolean not null default false;

create table if not exists public.appraisal_questions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  label text not null,
  guidance text,
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.appraisal_judgments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  question_id uuid not null references public.appraisal_questions(id) on delete cascade,
  -- Null appraiser = the shared team appraisal; a uuid = that
  -- reviewer's own judgment in independent mode.
  appraiser_id uuid references public.profiles(id) on delete cascade,
  verdict text not null check (verdict in ('yes', 'partly', 'no', 'unclear', 'na')),
  updated_at timestamptz not null default now()
);

create unique index if not exists appraisal_judgments_shared_key
  on public.appraisal_judgments (question_id, record_id)
  where appraiser_id is null;

create unique index if not exists appraisal_judgments_reviewer_key
  on public.appraisal_judgments (question_id, record_id, appraiser_id)
  where appraiser_id is not null;

create table if not exists public.appraisal_notes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  appraiser_id uuid references public.profiles(id) on delete cascade,
  note text not null,
  updated_at timestamptz not null default now()
);

create unique index if not exists appraisal_notes_shared_key
  on public.appraisal_notes (record_id)
  where appraiser_id is null;

create unique index if not exists appraisal_notes_reviewer_key
  on public.appraisal_notes (record_id, appraiser_id)
  where appraiser_id is not null;

alter table public.appraisal_questions enable row level security;
alter table public.appraisal_judgments enable row level security;
alter table public.appraisal_notes enable row level security;

-- Questions: members read, owners write (the criteria pattern).
create policy appraisal_questions_select on public.appraisal_questions
  for select to authenticated using (public.is_member(project_id));
create policy appraisal_questions_insert on public.appraisal_questions
  for insert to authenticated with check (public.is_owner(project_id));
create policy appraisal_questions_update on public.appraisal_questions
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
create policy appraisal_questions_delete on public.appraisal_questions
  for delete to authenticated using (public.is_owner(project_id));

-- Judgments and notes: members read all; a member writes either the
-- shared row (appraiser_id null) or their own row, never someone
-- else's.
create policy appraisal_judgments_select on public.appraisal_judgments
  for select to authenticated using (public.is_member(project_id));
create policy appraisal_judgments_insert on public.appraisal_judgments
  for insert to authenticated
  with check (
    public.is_member(project_id)
    and (appraiser_id is null or appraiser_id = auth.uid())
  );
create policy appraisal_judgments_update on public.appraisal_judgments
  for update to authenticated
  using (
    public.is_member(project_id)
    and (appraiser_id is null or appraiser_id = auth.uid())
  )
  with check (
    public.is_member(project_id)
    and (appraiser_id is null or appraiser_id = auth.uid())
  );
create policy appraisal_judgments_delete on public.appraisal_judgments
  for delete to authenticated
  using (
    public.is_member(project_id)
    and (appraiser_id is null or appraiser_id = auth.uid())
  );

create policy appraisal_notes_select on public.appraisal_notes
  for select to authenticated using (public.is_member(project_id));
create policy appraisal_notes_insert on public.appraisal_notes
  for insert to authenticated
  with check (
    public.is_member(project_id)
    and (appraiser_id is null or appraiser_id = auth.uid())
  );
create policy appraisal_notes_update on public.appraisal_notes
  for update to authenticated
  using (
    public.is_member(project_id)
    and (appraiser_id is null or appraiser_id = auth.uid())
  )
  with check (
    public.is_member(project_id)
    and (appraiser_id is null or appraiser_id = auth.uid())
  );
create policy appraisal_notes_delete on public.appraisal_notes
  for delete to authenticated
  using (
    public.is_member(project_id)
    and (appraiser_id is null or appraiser_id = auth.uid())
  );
