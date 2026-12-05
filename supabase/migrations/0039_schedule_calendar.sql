-- SimpleSLR: stage due dates and the calendar feed
-- Run once in the Supabase SQL Editor, after 0038. Safe to re-run.
--
-- 1. stage_deadlines: a simple schedule for reviews that are not linked
--    to OpenProject. One optional due date and assignee per stage, plus
--    the overall deadline (stage 'review'). For reviews linked to
--    OpenProject, OpenProject's dates are used instead and these rows
--    are ignored.
-- 2. calendar_feeds: one private subscription link per user. The link's
--    token is stored as a SHA-256 hash (for lookup) and as ciphertext
--    encrypted by the app server (so "Copy link" can show it again).
--    Only the feed route, running with the service role, looks tokens
--    up; users can read and change their own row only.

-- ----------------------------------------------------------------
-- 1. Stage due dates
-- ----------------------------------------------------------------
create table if not exists public.stage_deadlines (
  project_id uuid not null references public.projects(id) on delete cascade,
  stage text not null check (stage in (
    'review', 'search', 'title_abstract', 'full_text', 'snowball',
    'appraisal', 'synthesis', 'reporting'
  )),
  due_date date not null,
  assignee uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (project_id, stage)
);

alter table public.stage_deadlines enable row level security;

drop policy if exists stage_deadlines_select on public.stage_deadlines;
create policy stage_deadlines_select on public.stage_deadlines
  for select to authenticated using (public.is_member(project_id));
drop policy if exists stage_deadlines_insert on public.stage_deadlines;
create policy stage_deadlines_insert on public.stage_deadlines
  for insert to authenticated with check (public.is_owner(project_id));
drop policy if exists stage_deadlines_update on public.stage_deadlines;
create policy stage_deadlines_update on public.stage_deadlines
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
drop policy if exists stage_deadlines_delete on public.stage_deadlines;
create policy stage_deadlines_delete on public.stage_deadlines
  for delete to authenticated using (public.is_owner(project_id));

-- ----------------------------------------------------------------
-- 2. Calendar feed links
-- ----------------------------------------------------------------
create table if not exists public.calendar_feeds (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  token_ciphertext text not null,
  created_at timestamptz not null default now(),
  last_fetched_at timestamptz
);

alter table public.calendar_feeds enable row level security;

drop policy if exists calendar_feeds_select on public.calendar_feeds;
create policy calendar_feeds_select on public.calendar_feeds
  for select to authenticated using (user_id = auth.uid());
drop policy if exists calendar_feeds_insert on public.calendar_feeds;
create policy calendar_feeds_insert on public.calendar_feeds
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists calendar_feeds_update on public.calendar_feeds;
create policy calendar_feeds_update on public.calendar_feeds
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists calendar_feeds_delete on public.calendar_feeds;
create policy calendar_feeds_delete on public.calendar_feeds
  for delete to authenticated using (user_id = auth.uid());
