-- SimpleSLR: site feedback
-- Run once in the Supabase SQL Editor, after 0035. Safe to re-run.
--
-- Anyone (signed in or not) can SEND feedback; nobody can read it
-- through the API. Read submissions in the Supabase dashboard (Table
-- Editor > feedback, Storage > feedback). Screenshots go to a PRIVATE
-- bucket; do not make it public.

create table if not exists public.feedback (
  id uuid primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  contact_email text,
  message text not null,
  page text,
  user_agent text,
  screenshot_path text,
  constraint feedback_message_len check (char_length(message) between 1 and 5000),
  constraint feedback_page_len check (page is null or char_length(page) <= 500),
  constraint feedback_email_len check (contact_email is null or char_length(contact_email) <= 254),
  constraint feedback_ua_len check (user_agent is null or char_length(user_agent) <= 500)
);

alter table public.feedback enable row level security;

-- Insert only. A signed-in sender can only attach their own user id;
-- a signed-out sender cannot attach one at all. No select, update or
-- delete policies, so the API can never read submissions back.
drop policy if exists "feedback insert" on public.feedback;
create policy "feedback insert" on public.feedback
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

grant insert on public.feedback to anon, authenticated;

-- Private screenshot bucket: 4 MB images only, upload-only for clients.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback', 'feedback', false, 4194304,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "feedback screenshot insert" on storage.objects;
create policy "feedback screenshot insert" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'feedback');
