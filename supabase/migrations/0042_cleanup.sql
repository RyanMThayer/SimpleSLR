-- 0042: database cleanup after the December 2026 audit.
-- Run once in the Supabase SQL Editor, after 0041. Safe to re-run.
-- Changes no data the app uses and no access rights.
--
-- 1. Removes three leftovers the app no longer uses:
--    - projects.picot (PICOT framing, removed from the app; never filled in)
--    - record_fulltext (page-text cache from 0016; empty and never read)
--    - zotero_record_push() (replaced by zotero_record_sync() in 0033)
-- 2. Indexes the foreign keys that cascading deletes follow (deleting a
--    record, concept, reason, code or search source), so deleting a
--    large project stays fast. Foreign keys on user columns (created_by
--    and similar) are left alone: profiles are anonymized on account
--    deletion, never deleted, so those keys are never followed.
-- 3. Rewrites the access rules that call auth.uid() so Postgres
--    evaluates it once per query instead of once per row (Supabase
--    advisor lint 0003). The rules themselves are unchanged.

begin;

-- ----------------------------------------------------------------
-- 1. Leftovers
-- ----------------------------------------------------------------
alter table public.projects drop column if exists picot;
drop table if exists public.record_fulltext;
drop function if exists public.zotero_record_push(uuid, text, integer, text);

-- ----------------------------------------------------------------
-- 2. Foreign-key indexes
-- ----------------------------------------------------------------
create index if not exists appraisal_judgments_record_idx on public.appraisal_judgments (record_id);
create index if not exists appraisal_judgments_project_idx on public.appraisal_judgments (project_id);
create index if not exists appraisal_notes_project_idx on public.appraisal_notes (project_id);
create index if not exists appraisal_questions_project_idx on public.appraisal_questions (project_id);
create index if not exists concept_excerpts_concept_idx on public.concept_excerpts (concept_id);
create index if not exists concept_suggestions_concept_idx on public.concept_suggestions (concept_id);
create index if not exists concept_suggestions_excerpt_idx on public.concept_suggestions (accepted_excerpt_id);
create index if not exists dismissed_pairs_a_idx on public.dismissed_pairs (a);
create index if not exists dismissed_pairs_b_idx on public.dismissed_pairs (b);
create index if not exists exclusion_reasons_project_idx on public.exclusion_reasons (project_id);
create index if not exists import_batches_database_idx on public.import_batches (database_id);
create index if not exists import_batches_seed_idx on public.import_batches (seed_record_id);
create index if not exists mendeley_items_record_idx on public.mendeley_items (record_id);
create index if not exists mendeley_watches_database_idx on public.mendeley_watches (database_id);
create index if not exists pilot_decisions_project_idx on public.pilot_decisions (project_id);
create index if not exists pilot_decisions_record_idx on public.pilot_decisions (record_id);
create index if not exists pilot_decisions_reason_idx on public.pilot_decisions (reason_id);
create index if not exists pilot_round_records_record_idx on public.pilot_round_records (record_id);
create index if not exists records_duplicate_of_idx on public.records (duplicate_of);
create index if not exists decisions_reason_idx on public.screening_decisions (reason_id);
create index if not exists decisions_inclusion_code_idx on public.screening_decisions (inclusion_code_id);
create index if not exists resolutions_reason_idx on public.screening_resolutions (reason_id);
create index if not exists resolutions_inclusion_code_idx on public.screening_resolutions (inclusion_code_id);
create index if not exists zotero_items_record_idx on public.zotero_items (record_id);
create index if not exists zotero_watches_database_idx on public.zotero_watches (database_id);

-- ----------------------------------------------------------------
-- 3. auth.uid() once per query
-- ----------------------------------------------------------------
alter policy ai_fulltext_acks_insert on public.ai_fulltext_acks
  with check ((public.is_member(project_id) AND (user_id = (select auth.uid())) AND (EXISTS ( SELECT 1
   FROM public.records r
  WHERE ((r.id = ai_fulltext_acks.record_id) AND (r.project_id = ai_fulltext_acks.project_id))))));
alter policy appraisal_judgments_delete on public.appraisal_judgments
  using ((public.is_member(project_id) AND ((appraiser_id IS NULL) OR (appraiser_id = (select auth.uid())))));
alter policy appraisal_judgments_insert on public.appraisal_judgments
  with check ((public.is_member(project_id) AND ((appraiser_id IS NULL) OR (appraiser_id = (select auth.uid())))));
alter policy appraisal_judgments_update on public.appraisal_judgments
  using ((public.is_member(project_id) AND ((appraiser_id IS NULL) OR (appraiser_id = (select auth.uid())))))
  with check ((public.is_member(project_id) AND ((appraiser_id IS NULL) OR (appraiser_id = (select auth.uid())))));
alter policy appraisal_notes_delete on public.appraisal_notes
  using ((public.is_member(project_id) AND ((appraiser_id IS NULL) OR (appraiser_id = (select auth.uid())))));
alter policy appraisal_notes_insert on public.appraisal_notes
  with check ((public.is_member(project_id) AND ((appraiser_id IS NULL) OR (appraiser_id = (select auth.uid())))));
alter policy appraisal_notes_update on public.appraisal_notes
  using ((public.is_member(project_id) AND ((appraiser_id IS NULL) OR (appraiser_id = (select auth.uid())))))
  with check ((public.is_member(project_id) AND ((appraiser_id IS NULL) OR (appraiser_id = (select auth.uid())))));
alter policy calendar_feeds_delete on public.calendar_feeds
  using ((user_id = (select auth.uid())));
alter policy calendar_feeds_insert on public.calendar_feeds
  with check ((user_id = (select auth.uid())));
alter policy calendar_feeds_select on public.calendar_feeds
  using ((user_id = (select auth.uid())));
alter policy calendar_feeds_update on public.calendar_feeds
  using ((user_id = (select auth.uid())))
  with check ((user_id = (select auth.uid())));
alter policy "feedback insert" on public.feedback
  with check (((user_id IS NULL) OR (user_id = (select auth.uid()))));
alter policy batches_insert on public.import_batches
  with check ((public.is_member(project_id) AND (imported_by = (select auth.uid()))));
alter policy pilot_decisions_delete on public.pilot_decisions
  using (((decided_by = (select auth.uid())) AND public.pilot_round_open(round_id) AND (NOT public.pilot_revealed(round_id))));
alter policy pilot_decisions_insert on public.pilot_decisions
  with check ((public.is_member(project_id) AND (decided_by = (select auth.uid())) AND public.pilot_round_open(round_id) AND (EXISTS ( SELECT 1
   FROM public.pilot_round_records x
  WHERE ((x.round_id = pilot_decisions.round_id) AND (x.record_id = pilot_decisions.record_id) AND (x.project_id = pilot_decisions.project_id))))));
alter policy pilot_decisions_select on public.pilot_decisions
  using ((public.is_member(project_id) AND ((decided_by = (select auth.uid())) OR public.pilot_revealed(round_id))));
alter policy pilot_decisions_update on public.pilot_decisions
  using (((decided_by = (select auth.uid())) AND public.pilot_round_open(round_id) AND (NOT public.pilot_revealed(round_id))))
  with check (((decided_by = (select auth.uid())) AND public.pilot_round_open(round_id)));
alter policy prescreen_extractions_insert on public.prescreen_extractions
  with check ((public.is_member(project_id) AND (created_by = (select auth.uid()))));
alter policy prescreen_runs_insert on public.prescreen_runs
  with check ((public.is_member(project_id) AND (started_by = (select auth.uid()))));
alter policy prescreen_votes_insert on public.prescreen_votes
  with check ((public.is_member(project_id) AND (created_by = (select auth.uid()))));
alter policy profiles_select on public.profiles
  using (((id = (select auth.uid())) OR public.shares_project_with(id)));
alter policy profiles_update on public.profiles
  using ((id = (select auth.uid())))
  with check ((id = (select auth.uid())));
alter policy invites_insert on public.project_invites
  with check ((public.is_owner(project_id) AND (invited_by = (select auth.uid()))));
alter policy members_delete on public.project_members
  using ((user_id = (select auth.uid())));
alter policy projects_delete on public.projects
  using ((EXISTS ( SELECT 1
   FROM public.project_members
  WHERE ((project_members.project_id = projects.id) AND (project_members.user_id = (select auth.uid())) AND (project_members.role = 'owner'::text)))));
alter policy decisions_delete on public.screening_decisions
  using ((decided_by = (select auth.uid())));
alter policy decisions_insert on public.screening_decisions
  with check ((public.is_member(project_id) AND (decided_by = (select auth.uid()))));
alter policy decisions_update on public.screening_decisions
  using ((decided_by = (select auth.uid())))
  with check ((decided_by = (select auth.uid())));
alter policy resolutions_insert on public.screening_resolutions
  with check ((public.is_member(project_id) AND (resolved_by = (select auth.uid()))));
alter policy resolutions_update on public.screening_resolutions
  using (public.is_member(project_id))
  with check ((public.is_member(project_id) AND (resolved_by = (select auth.uid()))));

commit;
