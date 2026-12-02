-- SimpleSLR: Zotero two-way sync
-- Run once in the Supabase SQL Editor, after 0032. Safe to re-run.
--
-- Adds, on top of 0032:
--  * PDFs: which Zotero attachment holds each record's PDF, so the
--    reading room can fetch it instead of anyone uploading it again.
--  * Tags and notes from Zotero, shown on each record.
--  * What SimpleSLR last wrote to each Zotero item (decision tags, stage
--    collection, the "SimpleSLR" note with codes and excerpts), so a
--    send only touches items that changed.
--  * Watched collections: new items added in Zotero are imported
--    automatically into the database they were first imported for.

-- ----------------------------------------------------------------
-- Per record: what Zotero holds and what SimpleSLR last sent.
-- ----------------------------------------------------------------
alter table public.zotero_items
  add column if not exists pdf_key text,
  add column if not exists pdf_missing boolean not null default false,
  add column if not exists zotero_tags text[] not null default '{}',
  -- [{key, text}] of the item's child notes, as plain text.
  add column if not exists zotero_notes jsonb not null default '[]'::jsonb,
  -- Library version when the item and its children were last read;
  -- null means "not read yet".
  add column if not exists pulled_version integer,
  add column if not exists pushed_state text,
  add column if not exists note_key text;

-- ----------------------------------------------------------------
-- Per review: the stage collections and the library version reached.
-- ----------------------------------------------------------------
alter table public.zotero_links
  add column if not exists parent_collection_key text,
  -- {"included": key, "excluded_ta": key, "excluded_ft": key}
  add column if not exists stage_collections jsonb not null default '{}'::jsonb,
  add column if not exists library_version integer,
  add column if not exists last_pulled_at timestamptz,
  add column if not exists last_pull_error text;

-- ----------------------------------------------------------------
-- Collections kept in sync: new items flow in automatically.
-- ----------------------------------------------------------------
create table if not exists public.zotero_watches (
  project_id uuid not null references public.projects(id) on delete cascade,
  collection_key text not null,
  collection_path text,
  database_id uuid references public.project_databases(id) on delete cascade,
  source_label text,
  -- Library version up to which this collection was imported.
  last_version integer not null default 0,
  last_checked_at timestamptz,
  last_imported integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (project_id, collection_key)
);

alter table public.zotero_watches enable row level security;

drop policy if exists zotero_watches_select on public.zotero_watches;
create policy zotero_watches_select on public.zotero_watches
  for select to authenticated using (public.is_member(project_id));
drop policy if exists zotero_watches_insert on public.zotero_watches;
create policy zotero_watches_insert on public.zotero_watches
  for insert to authenticated with check (public.is_member(project_id));
drop policy if exists zotero_watches_update on public.zotero_watches;
create policy zotero_watches_update on public.zotero_watches
  for update to authenticated
  using (public.is_member(project_id)) with check (public.is_member(project_id));
drop policy if exists zotero_watches_delete on public.zotero_watches;
create policy zotero_watches_delete on public.zotero_watches
  for delete to authenticated using (public.is_member(project_id));

-- ----------------------------------------------------------------
-- Bookkeeping any member's sync writes (links are owner-only).
-- ----------------------------------------------------------------
create or replace function public.zotero_record_sync(
  p_project uuid,
  p_state jsonb
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  update public.zotero_links set
    parent_collection_key = case when p_state ? 'parent_collection_key'
      then p_state->>'parent_collection_key' else parent_collection_key end,
    stage_collections = case when p_state ? 'stage_collections'
      then p_state->'stage_collections' else stage_collections end,
    included_collection_key = case when p_state ? 'included_collection_key'
      then p_state->>'included_collection_key' else included_collection_key end,
    library_version = case when p_state ? 'library_version'
      then (p_state->>'library_version')::integer else library_version end,
    last_pushed_at = case when p_state ? 'pushed' then now() else last_pushed_at end,
    last_push_count = case when p_state ? 'push_count'
      then (p_state->>'push_count')::integer else last_push_count end,
    last_error = case when p_state ? 'push_error'
      then p_state->>'push_error' else last_error end,
    last_pulled_at = case when p_state ? 'pulled' then now() else last_pulled_at end,
    last_pull_error = case when p_state ? 'pull_error'
      then p_state->>'pull_error' else last_pull_error end
  where project_id = p_project;
end $$;

-- Disconnect also forgets watched collections.
create or replace function public.zotero_disconnect(p_project uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_project) then
    raise exception 'only a project owner can disconnect Zotero';
  end if;
  delete from public.zotero_watches where project_id = p_project;
  delete from public.zotero_items where project_id = p_project;
  delete from public.zotero_secrets where project_id = p_project;
  delete from public.zotero_links where project_id = p_project;
end $$;

revoke execute on function public.zotero_record_sync(uuid, jsonb) from public, anon;
grant execute on function public.zotero_record_sync(uuid, jsonb) to authenticated;
revoke execute on function public.zotero_disconnect(uuid) from public, anon;
grant execute on function public.zotero_disconnect(uuid) to authenticated;
