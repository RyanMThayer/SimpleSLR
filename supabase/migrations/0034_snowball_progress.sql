-- SimpleSLR: snowballing progress
-- Run once in the Supabase SQL Editor, after 0033. Safe to re-run.
--
-- Records which seed papers have had their backward or forward search
-- done, so snowballing gets a real progress figure (seeds searched,
-- then found papers screened) instead of a manual "done" box.
--
-- A row is written when an OpenAlex search for the seed completes,
-- when references are imported from a file or entered by hand for it,
-- or when a member marks the seed searched ('marked'), for papers
-- OpenAlex does not know and nothing needs importing from.
--
-- Before this migration, seeds still count as searched once a snowball
-- import names them as its seed; only empty searches go unrecorded.

create table if not exists public.snowball_seed_searches (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  seed_record_id uuid not null references public.records(id) on delete cascade,
  direction text not null check (direction in ('backward', 'forward', 'marked')),
  searched_by uuid references public.profiles(id) on delete set null,
  searched_at timestamptz not null default now(),
  unique (seed_record_id, direction)
);

create index if not exists snowball_seed_searches_project_idx
  on public.snowball_seed_searches (project_id);

alter table public.snowball_seed_searches enable row level security;

drop policy if exists snowball_seed_searches_select on public.snowball_seed_searches;
create policy snowball_seed_searches_select on public.snowball_seed_searches
  for select to authenticated using (public.is_member(project_id));
drop policy if exists snowball_seed_searches_insert on public.snowball_seed_searches;
create policy snowball_seed_searches_insert on public.snowball_seed_searches
  for insert to authenticated with check (public.is_member(project_id));
drop policy if exists snowball_seed_searches_update on public.snowball_seed_searches;
create policy snowball_seed_searches_update on public.snowball_seed_searches
  for update to authenticated using (public.is_member(project_id)) with check (public.is_member(project_id));
drop policy if exists snowball_seed_searches_delete on public.snowball_seed_searches;
create policy snowball_seed_searches_delete on public.snowball_seed_searches
  for delete to authenticated using (public.is_member(project_id));
