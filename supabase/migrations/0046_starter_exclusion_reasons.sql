-- 0046: starter exclusion reasons for new projects.
-- Run once in the Supabase SQL Editor, after 0045. Safe to re-run.
--
-- A new project used to start with five exclusion reasons that no
-- source backed. Two of them did not hold up against Kitchenham and
-- Charters (2007), "Guidelines for performing systematic literature
-- reviews in software engineering", EBSE-2007-01:
--
-- - "Not peer reviewed": the guideline never names peer review as a
--   selection criterion and asks reviewers to search grey literature
--   against publication bias (section 6.1).
-- - "Full text not available": not an eligibility criterion. PRISMA
--   2020 counts these papers as "Reports not retrieved", which
--   SimpleSLR records as records.retrieval_status = 'not_retrieved'.
--
-- New projects now start with four reasons from sections 6.2.1 and
-- 6.2.2 (pp. 18-19): criteria based on the research question, and the
-- practical criteria of language, date of publication and research
-- design. Teams edit the list in Settings > Review protocol.
--
-- Existing projects keep their reasons; nothing here touches them.

create or replace function public.create_project(p_name text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'project name required';
  end if;
  insert into public.projects (name, created_by)
  values (trim(p_name), auth.uid())
  returning id into v_id;

  insert into public.project_members (project_id, user_id, role)
  values (v_id, auth.uid(), 'owner');

  insert into public.exclusion_reasons (project_id, label, position) values
    (v_id, 'Does not address the review questions', 1),
    (v_id, 'Language outside the protocol', 2),
    (v_id, 'Published outside the protocol''s date range', 3),
    (v_id, 'Study type or research design outside the protocol', 4);

  return v_id;
end $$;

revoke execute on function public.create_project(text) from public, anon;
grant execute on function public.create_project(text) to authenticated;
