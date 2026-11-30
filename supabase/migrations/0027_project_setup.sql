-- 0027: project setup screen.
--
-- description: a short free-text summary of the review, set on the new
--   project setup screen and editable in settings.
-- ai_enabled: per-project switch for every AI feature (the AI prescreen
--   and the AI pass). Off hides them for the whole team and the API
--   routes refuse to run them. Defaults to on so existing projects keep
--   today's behavior.
--
-- Both are written through the existing owner-gated projects update
-- policy; no new RPC is needed. Safe to run more than once.

alter table public.projects
  add column if not exists description text,
  add column if not exists ai_enabled boolean not null default true;
