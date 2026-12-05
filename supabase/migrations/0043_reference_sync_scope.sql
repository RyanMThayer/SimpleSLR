-- 0043: which records "Send to Zotero / Mendeley" sends.
--
-- Off (the default): only studies that passed title and abstract
-- screening, in "2 Full texts assessed" and "3 Studies included".
-- On: every screened record as well, in "1 Records screened", with
-- the exclusion reason as a tag. Project owners change it on the
-- review's Settings page; the existing projects update policy covers it.

alter table public.projects
  add column if not exists refs_send_all boolean not null default false;

notify pgrst, 'reload schema';
