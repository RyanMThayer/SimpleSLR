-- SimpleSLR: snowballing stopping rule
-- Run once in the Supabase SQL Editor, after 0034. Safe to re-run.
--
-- Each project chooses when snowballing counts as finished:
--   'fixed'       a set number of rounds (1 = only the original seeds)
--   'saturation'  until a round adds no new included papers (Wohlin 2014)
--   'manual'      when the team marks it done
-- Existing projects keep today's behavior (saturation). Owners set the
-- rule through the existing owner-gated projects update policy; any
-- member can mark snowballing done through snowball_set_done.

alter table public.projects
  add column if not exists snowball_rule text not null default 'saturation',
  add column if not exists snowball_rounds integer not null default 1,
  add column if not exists snowball_done_at timestamptz,
  add column if not exists snowball_done_by uuid references public.profiles(id) on delete set null;

alter table public.projects drop constraint if exists projects_snowball_rule_check;
alter table public.projects add constraint projects_snowball_rule_check
  check (snowball_rule in ('fixed', 'saturation', 'manual'));
alter table public.projects drop constraint if exists projects_snowball_rounds_check;
alter table public.projects add constraint projects_snowball_rounds_check
  check (snowball_rounds between 1 and 10);

create or replace function public.snowball_set_done(p_project uuid, p_done boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_project) then
    raise exception 'not a member of this project';
  end if;
  update public.projects set
    snowball_done_at = case when p_done then now() else null end,
    snowball_done_by = case when p_done then auth.uid() else null end
  where id = p_project;
end $$;

revoke execute on function public.snowball_set_done(uuid, boolean) from public, anon;
grant execute on function public.snowball_set_done(uuid, boolean) to authenticated;
