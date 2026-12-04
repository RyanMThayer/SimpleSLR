-- 0038: pilot screening round.
-- Run once in the Supabase SQL Editor, after 0037. Safe to re-run.
--
-- Before full title and abstract screening, every reviewer screens the
-- same random sample of records on their own. The team then compares
-- the decisions and agreement (Cohen's or Fleiss' kappa) and refines
-- the eligibility criteria before screening the rest, as Kitchenham
-- and Charters (2007) recommend. A team can run several rounds, each
-- on a fresh sample.
--
-- Pilot decisions live in their own tables. They never enter the
-- screening queues, the team outcomes, or the PRISMA counts; pilot
-- records are screened again in the main screening under the final
-- criteria.
--
-- Blinding is enforced by the database: a reviewer can read other
-- reviewers' pilot decisions only after deciding every record in the
-- round themselves, or once an owner closes the round. A reviewer's
-- decisions lock at that point, so nobody revises after seeing the
-- others and the agreement figure stays honest.

-- ----------------------------------------------------------------
-- 1. Project settings
-- ----------------------------------------------------------------
alter table public.projects
  add column if not exists pilot_enabled boolean not null default false,
  add column if not exists pilot_size integer not null default 30;

alter table public.projects drop constraint if exists projects_pilot_size_check;
alter table public.projects
  add constraint projects_pilot_size_check check (pilot_size between 10 and 100);

-- ----------------------------------------------------------------
-- 2. Tables
-- ----------------------------------------------------------------
create table if not exists public.pilot_rounds (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  round_no integer not null,
  sample_size integer not null,
  -- The criteria as they stood when the round started, so the team
  -- can see what the round tested after the criteria change.
  inclusion_criteria text,
  exclusion_reasons text[] not null default '{}',
  started_by uuid references public.profiles(id),
  started_at timestamptz not null default now(),
  closed_by uuid references public.profiles(id),
  closed_at timestamptz,
  -- What the team changed in the criteria after this round.
  outcome_note text,
  unique (project_id, round_no)
);

create table if not exists public.pilot_round_records (
  round_id uuid not null references public.pilot_rounds(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  position integer not null default 0,
  primary key (round_id, record_id)
);

create table if not exists public.pilot_decisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  round_id uuid not null references public.pilot_rounds(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  decision text not null check (decision in ('include', 'exclude')),
  reason_id uuid references public.exclusion_reasons(id) on delete set null,
  note text,
  decided_by uuid not null default auth.uid() references public.profiles(id),
  decided_at timestamptz not null default now(),
  unique (round_id, record_id, decided_by)
);

create index if not exists pilot_rounds_project_idx
  on public.pilot_rounds (project_id, round_no);
create index if not exists pilot_round_records_project_idx
  on public.pilot_round_records (project_id);
create index if not exists pilot_decisions_round_idx
  on public.pilot_decisions (round_id, decided_by);

-- ----------------------------------------------------------------
-- 3. Helpers
-- ----------------------------------------------------------------

-- True when the caller may see every reviewer's decisions in a round:
-- the round is closed, or the caller has decided all of its records.
create or replace function public.pilot_revealed(p_round uuid)
returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
     select 1 from public.pilot_rounds r
     where r.id = p_round
       and public.is_member(r.project_id)
       and (
         r.closed_at is not null
         or (
           select count(*) from public.pilot_decisions d
           where d.round_id = r.id and d.decided_by = auth.uid()
         ) >= (
           select count(*) from public.pilot_round_records x
           where x.round_id = r.id
         )
       )
   ) $$;

-- True while a round is open for decisions.
create or replace function public.pilot_round_open(p_round uuid)
returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
     select 1 from public.pilot_rounds
     where id = p_round and closed_at is null
   ) $$;

-- Per-reviewer progress without revealing any decision.
create or replace function public.pilot_progress(p_round uuid)
returns table (user_id uuid, decided integer)
language plpgsql stable security definer set search_path = public as $$
declare
  v_project uuid;
begin
  select project_id into v_project from public.pilot_rounds where id = p_round;
  if v_project is null or not public.is_member(v_project) then
    raise exception 'not a member of this project';
  end if;
  return query
    select d.decided_by, count(*)::integer
    from public.pilot_decisions d
    where d.round_id = p_round
    group by d.decided_by;
end $$;

-- Draws a random sample of active records not used in an earlier
-- round and opens a new round on it. Owners only; one open round at a
-- time.
create or replace function public.start_pilot_round(p_project uuid, p_size integer)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_round uuid;
  v_no integer;
  v_size integer := greatest(10, least(coalesce(p_size, 30), 100));
  v_drawn integer;
begin
  if not public.is_owner(p_project) then
    raise exception 'Only project owners can start a pilot round.';
  end if;
  if exists (
    select 1 from public.pilot_rounds
    where project_id = p_project and closed_at is null
  ) then
    raise exception 'Close the open pilot round before starting a new one.';
  end if;

  select coalesce(max(round_no), 0) + 1 into v_no
  from public.pilot_rounds where project_id = p_project;

  insert into public.pilot_rounds (
    project_id, round_no, sample_size, inclusion_criteria,
    exclusion_reasons, started_by
  )
  select p.id, v_no, 0, p.inclusion_criteria,
         coalesce((
           select array_agg(e.label order by e.position)
           from public.exclusion_reasons e where e.project_id = p.id
         ), '{}'),
         auth.uid()
  from public.projects p where p.id = p_project
  returning id into v_round;

  insert into public.pilot_round_records (round_id, record_id, project_id, position)
  select v_round, s.id, p_project, row_number() over ()
  from (
    select r.id
    from public.records r
    where r.project_id = p_project
      and r.status = 'active'
      and not exists (
        select 1 from public.pilot_round_records x
        where x.project_id = p_project and x.record_id = r.id
      )
    order by random()
    limit v_size
  ) s;
  get diagnostics v_drawn = row_count;

  if v_drawn < 5 then
    raise exception 'Not enough records for a pilot round (found %, need at least 5). Import records first.', v_drawn;
  end if;

  update public.pilot_rounds set sample_size = v_drawn where id = v_round;
  return v_round;
end $$;

revoke execute on function public.start_pilot_round(uuid, integer) from anon, public;
revoke execute on function public.pilot_progress(uuid) from anon, public;
revoke execute on function public.pilot_revealed(uuid) from anon, public;
revoke execute on function public.pilot_round_open(uuid) from anon, public;
grant execute on function public.start_pilot_round(uuid, integer) to authenticated;
grant execute on function public.pilot_progress(uuid) to authenticated;
grant execute on function public.pilot_revealed(uuid) to authenticated;
grant execute on function public.pilot_round_open(uuid) to authenticated;

-- ----------------------------------------------------------------
-- 4. Row level security
-- ----------------------------------------------------------------
alter table public.pilot_rounds enable row level security;
alter table public.pilot_round_records enable row level security;
alter table public.pilot_decisions enable row level security;

drop policy if exists pilot_rounds_select on public.pilot_rounds;
create policy pilot_rounds_select on public.pilot_rounds
  for select to authenticated
  using (public.is_member(project_id));

-- Rounds are created by start_pilot_round; owners close them and
-- record what changed.
drop policy if exists pilot_rounds_update on public.pilot_rounds;
create policy pilot_rounds_update on public.pilot_rounds
  for update to authenticated
  using (public.is_owner(project_id))
  with check (public.is_owner(project_id));

drop policy if exists pilot_rounds_delete on public.pilot_rounds;
create policy pilot_rounds_delete on public.pilot_rounds
  for delete to authenticated
  using (public.is_owner(project_id));

drop policy if exists pilot_round_records_select on public.pilot_round_records;
create policy pilot_round_records_select on public.pilot_round_records
  for select to authenticated
  using (public.is_member(project_id));

drop policy if exists pilot_decisions_select on public.pilot_decisions;
create policy pilot_decisions_select on public.pilot_decisions
  for select to authenticated
  using (
    public.is_member(project_id)
    and (decided_by = auth.uid() or public.pilot_revealed(round_id))
  );

drop policy if exists pilot_decisions_insert on public.pilot_decisions;
create policy pilot_decisions_insert on public.pilot_decisions
  for insert to authenticated
  with check (
    public.is_member(project_id)
    and decided_by = auth.uid()
    and public.pilot_round_open(round_id)
    and exists (
      select 1 from public.pilot_round_records x
      where x.round_id = pilot_decisions.round_id
        and x.record_id = pilot_decisions.record_id
        and x.project_id = pilot_decisions.project_id
    )
  );

drop policy if exists pilot_decisions_update on public.pilot_decisions;
create policy pilot_decisions_update on public.pilot_decisions
  for update to authenticated
  using (
    decided_by = auth.uid()
    and public.pilot_round_open(round_id)
    and not public.pilot_revealed(round_id)
  )
  with check (decided_by = auth.uid() and public.pilot_round_open(round_id));

drop policy if exists pilot_decisions_delete on public.pilot_decisions;
create policy pilot_decisions_delete on public.pilot_decisions
  for delete to authenticated
  using (
    decided_by = auth.uid()
    and public.pilot_round_open(round_id)
    and not public.pilot_revealed(round_id)
  );
