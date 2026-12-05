-- 0043: which records "Send to Zotero / Mendeley" sends.
--
-- On (the default): every screened record, in "1 Records screened",
-- with the exclusion reason as a tag, plus "2 Full texts assessed" and
-- "3 Studies included". Off: only studies that passed title and
-- abstract screening. Project owners change it in Project settings >
-- Integrations; the existing projects update policy covers it.
--
-- Safe to run again, also over an earlier copy of this file that
-- added the column with default false.

alter table public.projects
  add column if not exists refs_send_all boolean not null default true;
alter table public.projects
  alter column refs_send_all set default true;
-- The option was not released before this, so nobody chose "off" yet.
update public.projects set refs_send_all = true where refs_send_all = false;

notify pgrst, 'reload schema';
