-- SimpleSLR: Zotero integration
-- Run once in the Supabase SQL Editor, after 0031. Safe to re-run.
--
-- A review links to ONE Zotero library: the owner's personal library
-- or a group library the team shares. Members can then import records
-- from a collection, and send the included studies to a collection
-- called "SimpleSLR – Included" in that library.
--
-- The Zotero API key is encrypted by the app server (AES-256-GCM, same
-- OPENPROJECT_SECRET_KEY environment variable as OpenProject) and kept
-- in a table no client can read; only SECURITY DEFINER functions reach it.

-- ----------------------------------------------------------------
-- The link: one per review.
-- ----------------------------------------------------------------
create table if not exists public.zotero_links (
  project_id uuid primary key references public.projects(id) on delete cascade,
  library_type text not null check (library_type in ('user', 'group')),
  library_id text not null,
  library_name text,
  key_hint text,
  -- The "SimpleSLR – Included" collection, created on the first send.
  included_collection_key text,
  last_pushed_at timestamptz,
  last_push_count integer,
  last_error text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------
-- Which Zotero item each record corresponds to, so a study is never
-- added to Zotero twice. Filled when records are imported from Zotero
-- and when SimpleSLR creates an item on send.
-- ----------------------------------------------------------------
create table if not exists public.zotero_items (
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  item_key text not null,
  origin text not null default 'imported' check (origin in ('imported', 'pushed')),
  created_at timestamptz not null default now(),
  primary key (project_id, record_id)
);

create index if not exists zotero_items_key_idx
  on public.zotero_items (project_id, item_key);

-- ----------------------------------------------------------------
-- The encrypted API key. RLS on, no policies: unreadable by clients.
-- ----------------------------------------------------------------
create table if not exists public.zotero_secrets (
  project_id uuid primary key references public.projects(id) on delete cascade,
  key_ciphertext text not null,
  updated_at timestamptz not null default now()
);

alter table public.zotero_links enable row level security;
alter table public.zotero_items enable row level security;
alter table public.zotero_secrets enable row level security;

-- Members see the link; owners configure it.
drop policy if exists zotero_links_select on public.zotero_links;
create policy zotero_links_select on public.zotero_links
  for select to authenticated using (public.is_member(project_id));
drop policy if exists zotero_links_insert on public.zotero_links;
create policy zotero_links_insert on public.zotero_links
  for insert to authenticated with check (public.is_owner(project_id));
drop policy if exists zotero_links_update on public.zotero_links;
create policy zotero_links_update on public.zotero_links
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
drop policy if exists zotero_links_delete on public.zotero_links;
create policy zotero_links_delete on public.zotero_links
  for delete to authenticated using (public.is_owner(project_id));

-- Any member imports and sends, so any member keeps the item map.
drop policy if exists zotero_items_select on public.zotero_items;
create policy zotero_items_select on public.zotero_items
  for select to authenticated using (public.is_member(project_id));
drop policy if exists zotero_items_insert on public.zotero_items;
create policy zotero_items_insert on public.zotero_items
  for insert to authenticated with check (public.is_member(project_id));
drop policy if exists zotero_items_update on public.zotero_items;
create policy zotero_items_update on public.zotero_items
  for update to authenticated
  using (public.is_member(project_id)) with check (public.is_member(project_id));
drop policy if exists zotero_items_delete on public.zotero_items;
create policy zotero_items_delete on public.zotero_items
  for delete to authenticated using (public.is_member(project_id));

-- ----------------------------------------------------------------
-- Key access. Owners store it; members' requests read the ciphertext
-- through the app server, which alone holds the decryption key.
-- ----------------------------------------------------------------
create or replace function public.zotero_set_key(
  p_project uuid,
  p_ciphertext text
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_project) then
    raise exception 'only a project owner can connect Zotero';
  end if;
  insert into public.zotero_secrets (project_id, key_ciphertext, updated_at)
  values (p_project, p_ciphertext, now())
  on conflict (project_id) do update
    set key_ciphertext = excluded.key_ciphertext,
        updated_at = now();
end $$;

create or replace function public.zotero_key(p_project uuid)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v text;
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  select key_ciphertext into v
  from public.zotero_secrets where project_id = p_project;
  return v;
end $$;

-- Send bookkeeping, written by any member's send.
create or replace function public.zotero_record_push(
  p_project uuid,
  p_collection text,
  p_count integer,
  p_error text
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  update public.zotero_links set
    included_collection_key = coalesce(p_collection, included_collection_key),
    last_pushed_at = case when p_error is null then now() else last_pushed_at end,
    last_push_count = coalesce(p_count, last_push_count),
    last_error = p_error
  where project_id = p_project;
end $$;

-- Disconnect forgets the key and the item map. Nothing in Zotero changes.
create or replace function public.zotero_disconnect(p_project uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_project) then
    raise exception 'only a project owner can disconnect Zotero';
  end if;
  delete from public.zotero_items where project_id = p_project;
  delete from public.zotero_secrets where project_id = p_project;
  delete from public.zotero_links where project_id = p_project;
end $$;

-- Signed-in users only (see 0030).
revoke execute on function public.zotero_set_key(uuid, text) from public, anon;
revoke execute on function public.zotero_key(uuid) from public, anon;
revoke execute on function public.zotero_record_push(uuid, text, integer, text) from public, anon;
revoke execute on function public.zotero_disconnect(uuid) from public, anon;
grant execute on function public.zotero_set_key(uuid, text) to authenticated;
grant execute on function public.zotero_key(uuid) to authenticated;
grant execute on function public.zotero_record_push(uuid, text, integer, text) to authenticated;
grant execute on function public.zotero_disconnect(uuid) to authenticated;
