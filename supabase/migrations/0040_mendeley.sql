-- SimpleSLR: Mendeley integration
-- Run once in the Supabase SQL Editor, after 0039. Safe to re-run.
--
-- Mirrors the Zotero integration (0032, 0033). A review links to ONE
-- Mendeley library: the connecting owner's personal library or one of
-- their private groups. Members import from folders, watched folders
-- bring new documents in automatically, tags, notes and PDFs are read
-- in the background, and a send writes decision tags, the "SimpleSLR"
-- folders and one note to each linked document.
--
-- Connecting uses Mendeley sign-in (OAuth). The refresh token, and the
-- short-lived access token cached from it, are encrypted by the app
-- server (AES-256-GCM, OPENPROJECT_SECRET_KEY) and kept in a table no
-- client can read; only SECURITY DEFINER functions reach it. The
-- tokens belong to the owner who connected: they are deleted when that
-- person leaves the review or deletes their account.

-- ----------------------------------------------------------------
-- The link: one per review.
-- ----------------------------------------------------------------
create table if not exists public.mendeley_links (
  project_id uuid primary key references public.projects(id) on delete cascade,
  library_type text not null default 'user' check (library_type in ('user', 'group')),
  group_id text,
  library_name text,
  account_name text,
  -- The "SimpleSLR" folder and its stage subfolders, created on the first send.
  parent_folder_id text,
  stage_folders jsonb not null default '{}'::jsonb,
  -- Documents changed in Mendeley after this time are read again.
  synced_since timestamptz,
  -- Features Mendeley refused for this library, e.g. {"notes": false};
  -- those are skipped from then on.
  capabilities jsonb not null default '{}'::jsonb,
  last_pulled_at timestamptz,
  last_pull_error text,
  last_pushed_at timestamptz,
  last_push_count integer,
  last_error text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------
-- Which Mendeley document each record corresponds to.
-- ----------------------------------------------------------------
create table if not exists public.mendeley_items (
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  document_id text not null,
  origin text not null default 'imported' check (origin in ('imported', 'pushed')),
  file_id text,
  pdf_missing boolean not null default false,
  mendeley_tags text[] not null default '{}',
  -- [{key, text}] of the document's notes, as plain text.
  mendeley_notes jsonb not null default '[]'::jsonb,
  -- When files and notes were last read; null means "read again".
  pulled_at timestamptz,
  pushed_state text,
  note_id text,
  created_at timestamptz not null default now(),
  primary key (project_id, record_id)
);

create index if not exists mendeley_items_doc_idx
  on public.mendeley_items (project_id, document_id);

-- ----------------------------------------------------------------
-- Folders kept in sync: new documents flow in automatically.
-- ----------------------------------------------------------------
create table if not exists public.mendeley_watches (
  project_id uuid not null references public.projects(id) on delete cascade,
  folder_id text not null,
  folder_path text,
  database_id uuid references public.project_databases(id) on delete cascade,
  source_label text,
  last_checked_at timestamptz,
  last_imported integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (project_id, folder_id)
);

-- ----------------------------------------------------------------
-- The encrypted tokens. RLS on, no policies: unreadable by clients.
-- ----------------------------------------------------------------
create table if not exists public.mendeley_secrets (
  project_id uuid primary key references public.projects(id) on delete cascade,
  owner_user_id uuid not null references public.profiles(id) on delete cascade,
  refresh_ciphertext text not null,
  access_ciphertext text,
  access_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.mendeley_links enable row level security;
alter table public.mendeley_items enable row level security;
alter table public.mendeley_watches enable row level security;
alter table public.mendeley_secrets enable row level security;

-- Members see the link; owners configure it.
drop policy if exists mendeley_links_select on public.mendeley_links;
create policy mendeley_links_select on public.mendeley_links
  for select to authenticated using (public.is_member(project_id));
drop policy if exists mendeley_links_insert on public.mendeley_links;
create policy mendeley_links_insert on public.mendeley_links
  for insert to authenticated with check (public.is_owner(project_id));
drop policy if exists mendeley_links_update on public.mendeley_links;
create policy mendeley_links_update on public.mendeley_links
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
drop policy if exists mendeley_links_delete on public.mendeley_links;
create policy mendeley_links_delete on public.mendeley_links
  for delete to authenticated using (public.is_owner(project_id));

-- Any member imports, syncs and sends, so any member keeps these.
drop policy if exists mendeley_items_select on public.mendeley_items;
create policy mendeley_items_select on public.mendeley_items
  for select to authenticated using (public.is_member(project_id));
drop policy if exists mendeley_items_insert on public.mendeley_items;
create policy mendeley_items_insert on public.mendeley_items
  for insert to authenticated with check (public.is_member(project_id));
drop policy if exists mendeley_items_update on public.mendeley_items;
create policy mendeley_items_update on public.mendeley_items
  for update to authenticated
  using (public.is_member(project_id)) with check (public.is_member(project_id));
drop policy if exists mendeley_items_delete on public.mendeley_items;
create policy mendeley_items_delete on public.mendeley_items
  for delete to authenticated using (public.is_member(project_id));

drop policy if exists mendeley_watches_select on public.mendeley_watches;
create policy mendeley_watches_select on public.mendeley_watches
  for select to authenticated using (public.is_member(project_id));
drop policy if exists mendeley_watches_insert on public.mendeley_watches;
create policy mendeley_watches_insert on public.mendeley_watches
  for insert to authenticated with check (public.is_member(project_id));
drop policy if exists mendeley_watches_update on public.mendeley_watches;
create policy mendeley_watches_update on public.mendeley_watches
  for update to authenticated
  using (public.is_member(project_id)) with check (public.is_member(project_id));
drop policy if exists mendeley_watches_delete on public.mendeley_watches;
create policy mendeley_watches_delete on public.mendeley_watches
  for delete to authenticated using (public.is_member(project_id));

-- ----------------------------------------------------------------
-- Token access. The connecting owner stores the tokens; members'
-- requests read and rotate the ciphertext through the app server,
-- which alone holds the decryption key.
-- ----------------------------------------------------------------
create or replace function public.mendeley_set_tokens(
  p_project uuid,
  p_refresh text,
  p_access text,
  p_expires timestamptz
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_project) then
    raise exception 'only a project owner can connect Mendeley';
  end if;
  insert into public.mendeley_secrets
    (project_id, owner_user_id, refresh_ciphertext, access_ciphertext, access_expires_at, updated_at)
  values (p_project, auth.uid(), p_refresh, p_access, p_expires, now())
  on conflict (project_id) do update
    set owner_user_id = auth.uid(),
        refresh_ciphertext = excluded.refresh_ciphertext,
        access_ciphertext = excluded.access_ciphertext,
        access_expires_at = excluded.access_expires_at,
        updated_at = now();
end $$;

create or replace function public.mendeley_tokens(p_project uuid)
returns table (refresh_ciphertext text, access_ciphertext text, access_expires_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  return query
    select s.refresh_ciphertext, s.access_ciphertext, s.access_expires_at
    from public.mendeley_secrets s where s.project_id = p_project;
end $$;

-- A member's sync refreshed the access token (and maybe the refresh token).
create or replace function public.mendeley_rotate_tokens(
  p_project uuid,
  p_refresh text,
  p_access text,
  p_expires timestamptz
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  update public.mendeley_secrets set
    refresh_ciphertext = coalesce(p_refresh, refresh_ciphertext),
    access_ciphertext = p_access,
    access_expires_at = p_expires,
    updated_at = now()
  where project_id = p_project;
end $$;

-- Bookkeeping any member's sync writes (links are owner-only).
create or replace function public.mendeley_record_sync(
  p_project uuid,
  p_state jsonb
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  update public.mendeley_links set
    parent_folder_id = case when p_state ? 'parent_folder_id'
      then p_state->>'parent_folder_id' else parent_folder_id end,
    stage_folders = case when p_state ? 'stage_folders'
      then p_state->'stage_folders' else stage_folders end,
    synced_since = case when p_state ? 'synced_since'
      then (p_state->>'synced_since')::timestamptz else synced_since end,
    capabilities = case when p_state ? 'capabilities'
      then capabilities || (p_state->'capabilities') else capabilities end,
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

-- Disconnect forgets the tokens, the document map and watched folders.
-- Nothing in Mendeley changes.
create or replace function public.mendeley_disconnect(p_project uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_project) then
    raise exception 'only a project owner can disconnect Mendeley';
  end if;
  delete from public.mendeley_watches where project_id = p_project;
  delete from public.mendeley_items where project_id = p_project;
  delete from public.mendeley_secrets where project_id = p_project;
  delete from public.mendeley_links where project_id = p_project;
end $$;

-- The tokens belong to the owner who connected: when they leave the
-- review, the review stops using their Mendeley account.
create or replace function public.mendeley_forget_leaver()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.mendeley_secrets
  where project_id = old.project_id and owner_user_id = old.user_id;
  return old;
end $$;

drop trigger if exists mendeley_forget_leaver on public.project_members;
create trigger mendeley_forget_leaver
  after delete on public.project_members
  for each row execute function public.mendeley_forget_leaver();

-- Signed-in users only (see 0030).
revoke execute on function public.mendeley_set_tokens(uuid, text, text, timestamptz) from public, anon;
revoke execute on function public.mendeley_tokens(uuid) from public, anon;
revoke execute on function public.mendeley_rotate_tokens(uuid, text, text, timestamptz) from public, anon;
revoke execute on function public.mendeley_record_sync(uuid, jsonb) from public, anon;
revoke execute on function public.mendeley_disconnect(uuid) from public, anon;
revoke execute on function public.mendeley_forget_leaver() from public, anon, authenticated;
grant execute on function public.mendeley_set_tokens(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.mendeley_tokens(uuid) to authenticated;
grant execute on function public.mendeley_rotate_tokens(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.mendeley_record_sync(uuid, jsonb) to authenticated;
grant execute on function public.mendeley_disconnect(uuid) to authenticated;
