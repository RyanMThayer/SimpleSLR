-- 0037: privacy cleanup (GDPR review, December 2026).
-- Run once in the Supabase SQL Editor, after 0036. Safe to re-run.
--
-- 1. Invites are deleted once they are claimed. Until now a claimed
--    invite kept the invitee's email address forever, readable by every
--    project member, even after the person left the team or deleted
--    their account. Joining copies everything the invite was for into
--    project_members, so nothing is lost.
-- 2. Account deletion now also erases every invite addressed to the
--    account (claimed or not) and the person's feedback submissions.
--    The screenshots of those submissions are removed from storage by
--    /api/delete-account, which reads their paths first.

-- ----------------------------------------------------------------
-- 1. Claiming an invite deletes it
-- ----------------------------------------------------------------
create or replace function public.claim_project_invites()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_count integer := 0;
  r record;
begin
  if auth.uid() is null then
    return 0;
  end if;
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email = '' then
    return 0;
  end if;
  for r in
    select id, project_id, role from public.project_invites
    where lower(email) = v_email
  loop
    insert into public.project_members (project_id, user_id, role)
    values (r.project_id, auth.uid(), r.role)
    on conflict (project_id, user_id) do nothing;
    delete from public.project_invites where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

revoke execute on function public.claim_project_invites() from public, anon;
grant execute on function public.claim_project_invites() to authenticated;

-- Invites that were claimed before this migration.
delete from public.project_invites where accepted_at is not null;

-- ----------------------------------------------------------------
-- 2. Account deletion erases invites and feedback too
-- ----------------------------------------------------------------
create or replace function public.delete_own_account()
returns uuid[]
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_blockers text;
  v_deleted uuid[];
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;

  -- Projects where the caller is the only owner but other members
  -- remain: deleting would orphan the team, so hand over ownership
  -- (or delete the project) first.
  select string_agg(p.name, ', ') into v_blockers
  from public.projects p
  join public.project_members me
    on me.project_id = p.id and me.user_id = v_uid and me.role = 'owner'
  where exists (
      select 1 from public.project_members o
      where o.project_id = p.id and o.user_id <> v_uid
    )
    and not exists (
      select 1 from public.project_members o
      where o.project_id = p.id and o.user_id <> v_uid
        and o.role = 'owner'
    );
  if v_blockers is not null then
    raise exception 'You are the only owner of: %. Make a teammate an owner in Settings, or delete those reviews, then try again.',
      v_blockers;
  end if;

  -- Delete every project where the caller is the only member; the
  -- cascades remove records, decisions, votes, links, and invites.
  select coalesce(array_agg(p.id), '{}') into v_deleted
  from public.projects p
  where exists (
      select 1 from public.project_members m
      where m.project_id = p.id and m.user_id = v_uid
    )
    and not exists (
      select 1 from public.project_members m
      where m.project_id = p.id and m.user_id <> v_uid
    );
  delete from public.projects where id = any (v_deleted);

  -- Leave every remaining project.
  delete from public.project_members where user_id = v_uid;

  -- Anonymize the tombstone. Rows that must stay attributable for
  -- the audit trail (screening decisions, resolved conflicts) now
  -- show "Deleted user" with no personal data behind it.
  update public.profiles
     set email = null,
         display_name = 'Deleted user'
   where id = v_uid;

  -- Every invite addressed to the caller, claimed or not.
  if v_email <> '' then
    delete from public.project_invites where lower(email) = v_email;
  end if;

  -- Feedback the caller sent while signed in (0036; skipped on a
  -- database that does not have the table yet).
  if to_regclass('public.feedback') is not null then
    execute 'delete from public.feedback where user_id = $1' using v_uid;
  end if;

  return v_deleted;
end $$;

revoke execute on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;
