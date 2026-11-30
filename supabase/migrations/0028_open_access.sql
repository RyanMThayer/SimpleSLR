-- 0028: open access status and AI full text acknowledgements.
-- Run once in the Supabase SQL Editor, after 0027_project_setup.sql.
-- Safe to re-run.
--
-- records.oa_*: open access status per record, looked up by DOI from
--   OpenAlex (whose open access data is Unpaywall's) and cached here.
--   oa_status is diamond, gold, hybrid, green, bronze, closed, or
--   not_found; null with oa_checked_at null means not checked yet.
--
-- projects.ai_terms_acked_*: who confirmed the terms of use notice
--   when AI was turned on (setup screen or Project settings), and when.
--
-- ai_fulltext_acks: an append-only log. Before the full text of a paper
--   that is not openly licensed is sent to an AI provider, the reviewer
--   chooses to proceed or skip; each choice is logged with the status
--   shown at the time. The AI pass route refuses such a paper until the
--   requesting reviewer has a 'proceed' row for it. Rows cannot be
--   edited or deleted by users, so the log stays honest.

alter table public.records
  add column if not exists oa_is_oa boolean,
  add column if not exists oa_status text,
  add column if not exists oa_license text,
  add column if not exists oa_url text,
  add column if not exists oa_checked_at timestamptz;

alter table public.projects
  add column if not exists ai_terms_acked_by uuid references public.profiles(id) on delete set null,
  add column if not exists ai_terms_acked_at timestamptz;

create table if not exists public.ai_fulltext_acks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  decision text not null check (decision in ('proceed', 'skip')),
  clearance text not null,
  oa_status text,
  oa_license text,
  created_at timestamptz not null default now()
);

create index if not exists ai_fulltext_acks_lookup_idx
  on public.ai_fulltext_acks (record_id, user_id, created_at desc);
create index if not exists ai_fulltext_acks_project_idx
  on public.ai_fulltext_acks (project_id);

alter table public.ai_fulltext_acks enable row level security;

drop policy if exists ai_fulltext_acks_select on public.ai_fulltext_acks;
create policy ai_fulltext_acks_select on public.ai_fulltext_acks
  for select to authenticated using (public.is_member(project_id));

drop policy if exists ai_fulltext_acks_insert on public.ai_fulltext_acks;
create policy ai_fulltext_acks_insert on public.ai_fulltext_acks
  for insert to authenticated
  with check (
    public.is_member(project_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.records r
      where r.id = ai_fulltext_acks.record_id
        and r.project_id = ai_fulltext_acks.project_id
    )
  );
-- No update or delete policies: the log is append only.
