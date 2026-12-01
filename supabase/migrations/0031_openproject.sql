-- SimpleSLR: two-way OpenProject integration
-- Run once in the Supabase SQL Editor, after 0030. Safe to re-run.
--
-- A review links to ONE parent work package in OpenProject (the SLR,
-- e.g. "Literature review" inside a larger research project). Only
-- that work package and the stage subtasks under it are ever touched.
--
-- Ownership, so neither side overwrites the other:
--   OpenProject owns dates, assignees and the deadline (pulled in);
--   SimpleSLR owns % complete, status and progress comments (pushed out).
--
-- The API token is encrypted by the app server (AES-256-GCM, key in the
-- OPENPROJECT_SECRET_KEY environment variable) and kept in a table no
-- client can read; only SECURITY DEFINER functions reach it.

-- ----------------------------------------------------------------
-- The link: one per review.
-- ----------------------------------------------------------------
create table if not exists public.openproject_links (
  project_id uuid primary key references public.projects(id) on delete cascade,
  base_url text not null,
  parent_wp_id integer not null,
  op_project_id integer,
  op_project_name text,
  parent_subject text,
  parent_start date,
  parent_due date,
  parent_assignee_op_id integer,
  parent_assignee_name text,
  -- OpenProject status ids for not started / in progress / done;
  -- null keys mean "leave the status alone".
  status_map jsonb not null default '{}'::jsonb,
  -- false when OpenProject runs status-based progress, where % complete
  -- cannot be set through the API; null until checked.
  progress_writable boolean,
  token_hint text,
  last_pulled_at timestamptz,
  last_pushed_at timestamptz,
  last_error text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------
-- Stage subtasks under the parent. Only stages the review uses.
-- ----------------------------------------------------------------
create table if not exists public.openproject_stages (
  project_id uuid not null references public.projects(id) on delete cascade,
  stage text not null check (stage in (
    'search', 'title_abstract', 'full_text', 'snowball',
    'appraisal', 'synthesis', 'reporting'
  )),
  wp_id integer not null,
  subject text,
  -- Pulled from OpenProject (OpenProject owns these).
  start_date date,
  due_date date,
  assignee_op_id integer,
  assignee_name text,
  op_status_name text,
  -- Owned by SimpleSLR.
  manual_done boolean not null default false,
  last_pct integer,
  last_status text,
  last_comment_pct integer,
  last_summary text,
  synced_at timestamptz,
  primary key (project_id, stage)
);

create index if not exists openproject_stages_wp_idx
  on public.openproject_stages (wp_id);

-- ----------------------------------------------------------------
-- Optional team mapping: a SimpleSLR member <-> an OpenProject user.
-- Never creates or removes anyone on either side.
-- ----------------------------------------------------------------
create table if not exists public.openproject_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  op_user_id integer not null,
  op_name text,
  matched_by text not null default 'manual' check (matched_by in ('email', 'manual')),
  primary key (project_id, user_id)
);

-- ----------------------------------------------------------------
-- The encrypted API token. RLS on, no policies: unreadable by clients.
-- ----------------------------------------------------------------
create table if not exists public.openproject_secrets (
  project_id uuid primary key references public.projects(id) on delete cascade,
  token_ciphertext text not null,
  updated_at timestamptz not null default now()
);

alter table public.openproject_links enable row level security;
alter table public.openproject_stages enable row level security;
alter table public.openproject_members enable row level security;
alter table public.openproject_secrets enable row level security;

-- Members see the schedule; owners configure it.
drop policy if exists op_links_select on public.openproject_links;
create policy op_links_select on public.openproject_links
  for select to authenticated using (public.is_member(project_id));
drop policy if exists op_links_insert on public.openproject_links;
create policy op_links_insert on public.openproject_links
  for insert to authenticated with check (public.is_owner(project_id));
drop policy if exists op_links_update on public.openproject_links;
create policy op_links_update on public.openproject_links
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
drop policy if exists op_links_delete on public.openproject_links;
create policy op_links_delete on public.openproject_links
  for delete to authenticated using (public.is_owner(project_id));

drop policy if exists op_stages_select on public.openproject_stages;
create policy op_stages_select on public.openproject_stages
  for select to authenticated using (public.is_member(project_id));
drop policy if exists op_stages_insert on public.openproject_stages;
create policy op_stages_insert on public.openproject_stages
  for insert to authenticated with check (public.is_owner(project_id));
drop policy if exists op_stages_update on public.openproject_stages;
create policy op_stages_update on public.openproject_stages
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
drop policy if exists op_stages_delete on public.openproject_stages;
create policy op_stages_delete on public.openproject_stages
  for delete to authenticated using (public.is_owner(project_id));

drop policy if exists op_members_select on public.openproject_members;
create policy op_members_select on public.openproject_members
  for select to authenticated using (public.is_member(project_id));
drop policy if exists op_members_insert on public.openproject_members;
create policy op_members_insert on public.openproject_members
  for insert to authenticated with check (public.is_owner(project_id));
drop policy if exists op_members_update on public.openproject_members;
create policy op_members_update on public.openproject_members
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
drop policy if exists op_members_delete on public.openproject_members;
create policy op_members_delete on public.openproject_members
  for delete to authenticated using (public.is_owner(project_id));

-- ----------------------------------------------------------------
-- Token access. Owners store it; members' sync requests read the
-- ciphertext through the app server, which alone holds the key.
-- ----------------------------------------------------------------
create or replace function public.openproject_set_token(
  p_project uuid,
  p_ciphertext text
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_project) then
    raise exception 'only a project owner can connect OpenProject';
  end if;
  insert into public.openproject_secrets (project_id, token_ciphertext, updated_at)
  values (p_project, p_ciphertext, now())
  on conflict (project_id) do update
    set token_ciphertext = excluded.token_ciphertext,
        updated_at = now();
end $$;

create or replace function public.openproject_token(p_project uuid)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v text;
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  select token_ciphertext into v
  from public.openproject_secrets where project_id = p_project;
  return v;
end $$;

-- Pulled schedule data (OpenProject-owned fields only), written on a
-- member's refresh. p_parent: {start, due, assignee_op_id,
-- assignee_name, subject}; p_stages: [{wp_id, subject, start, due,
-- assignee_op_id, assignee_name, status_name}].
create or replace function public.openproject_record_pull(
  p_project uuid,
  p_parent jsonb,
  p_stages jsonb
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  s jsonb;
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  if p_parent is not null then
    update public.openproject_links set
      parent_subject = p_parent->>'subject',
      parent_start = nullif(p_parent->>'start', '')::date,
      parent_due = nullif(p_parent->>'due', '')::date,
      parent_assignee_op_id = nullif(p_parent->>'assignee_op_id', '')::integer,
      parent_assignee_name = p_parent->>'assignee_name',
      last_pulled_at = now()
    where project_id = p_project;
  end if;
  for s in select * from jsonb_array_elements(coalesce(p_stages, '[]'::jsonb)) loop
    update public.openproject_stages set
      subject = s->>'subject',
      start_date = nullif(s->>'start', '')::date,
      due_date = nullif(s->>'due', '')::date,
      assignee_op_id = nullif(s->>'assignee_op_id', '')::integer,
      assignee_name = s->>'assignee_name',
      op_status_name = s->>'status_name'
    where project_id = p_project and wp_id = (s->>'wp_id')::integer;
  end loop;
end $$;

-- Push bookkeeping (SimpleSLR-owned fields only). p_stages:
-- [{stage, pct, status, comment_pct, summary}].
create or replace function public.openproject_record_push(
  p_project uuid,
  p_stages jsonb,
  p_error text,
  p_progress_writable boolean
)
returns void
language plpgsql security definer set search_path = public as $$
declare
  s jsonb;
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  update public.openproject_links set
    last_pushed_at = now(),
    last_error = p_error,
    progress_writable = coalesce(p_progress_writable, progress_writable)
  where project_id = p_project;
  for s in select * from jsonb_array_elements(coalesce(p_stages, '[]'::jsonb)) loop
    update public.openproject_stages set
      last_pct = (s->>'pct')::integer,
      last_status = s->>'status',
      last_comment_pct = coalesce((s->>'comment_pct')::integer, last_comment_pct),
      last_summary = s->>'summary',
      synced_at = now()
    where project_id = p_project and stage = s->>'stage';
  end loop;
end $$;

-- Disconnect also forgets the token.
create or replace function public.openproject_disconnect(p_project uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_project) then
    raise exception 'only a project owner can disconnect OpenProject';
  end if;
  delete from public.openproject_stages where project_id = p_project;
  delete from public.openproject_members where project_id = p_project;
  delete from public.openproject_secrets where project_id = p_project;
  delete from public.openproject_links where project_id = p_project;
end $$;

-- Signed-in users only (see 0030).
revoke execute on function public.openproject_set_token(uuid, text) from public, anon;
revoke execute on function public.openproject_token(uuid) from public, anon;
revoke execute on function public.openproject_record_pull(uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.openproject_record_push(uuid, jsonb, text, boolean) from public, anon;
revoke execute on function public.openproject_disconnect(uuid) from public, anon;
grant execute on function public.openproject_set_token(uuid, text) to authenticated;
grant execute on function public.openproject_token(uuid) to authenticated;
grant execute on function public.openproject_record_pull(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.openproject_record_push(uuid, jsonb, text, boolean) to authenticated;
grant execute on function public.openproject_disconnect(uuid) to authenticated;
