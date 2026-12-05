-- 0045: concept hierarchy, codebook, memos and coding agreement check.
-- Run once in the Supabase SQL Editor, after 0044. Safe to re-run.
--
-- Follows Bandara, Furtmueller, Gorbacheva, Miskon and Beekhuyzen
-- (2015), "Achieving rigor in literature reviews", CAIS 37, Article 8:
--
-- 1. Parent and child concepts. Categories may link to superordinate,
--    parallel and subordinate categories ("parent", "sibling" or
--    "child"), which axial coding builds (p. 170).
-- 2. A codebook. Each concept has a definition, rules for assigning
--    it, and quotes marked as examples: the coding manual of category
--    names, definitions or rules for assigning codes, and examples
--    (p. 177).
-- 3. Dated memos, linked to a concept, to a paper, or standalone as a
--    project diary, for the four uses in Appendix C (p. 201).
-- 4. Changes to a concept's label, definition, rules or parent go into
--    the audit trail (0029), so the codebook's evolution can be traced
--    ("a logbook that captures the fine tuning", p. 177).
-- 5. A coding agreement check: two or more coders code the same sample
--    of papers on their own, the team compares their coding (percent
--    agreement and kappa per concept), revises the coding rules, and
--    repeats until consistency is sufficient (p. 177). Blinding is
--    enforced by the database, as in the screening pilot (0038).

-- ----------------------------------------------------------------
-- 1. Concepts: parent and coding rules; quotes as codebook examples
-- ----------------------------------------------------------------
alter table public.concepts
  add column if not exists parent_id uuid references public.concepts(id) on delete set null,
  add column if not exists coding_rules text;

create index if not exists concepts_parent_idx on public.concepts (parent_id);

alter table public.concept_excerpts
  add column if not exists is_example boolean not null default false;

-- A parent must be in the same project and must not be the concept
-- itself or one of its descendants.
create or replace function public.check_concept_parent()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_cursor uuid := new.parent_id;
  v_steps integer := 0;
begin
  if new.parent_id is null then
    return new;
  end if;
  if not exists (
    select 1 from public.concepts
     where id = new.parent_id and project_id = new.project_id
  ) then
    raise exception 'The parent concept is not in this project.';
  end if;
  while v_cursor is not null loop
    if v_cursor = new.id then
      raise exception 'A concept cannot sit under itself or under one of its own child concepts.';
    end if;
    v_steps := v_steps + 1;
    if v_steps > 100 then
      raise exception 'The concept hierarchy is too deep.';
    end if;
    select parent_id into v_cursor from public.concepts where id = v_cursor;
  end loop;
  return new;
end $$;

drop trigger if exists concepts_parent_check on public.concepts;
create trigger concepts_parent_check
  before insert or update of parent_id on public.concepts
  for each row execute function public.check_concept_parent();

-- Merging moves the source's child concepts under the destination and
-- records the merge in the audit trail (the delete event carries
-- merged_into).
create or replace function public.merge_concepts(p_src uuid, p_dst uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_src_project uuid;
  v_dst_project uuid;
begin
  if p_src = p_dst then
    raise exception 'cannot merge a concept into itself';
  end if;
  select project_id into v_src_project from public.concepts where id = p_src;
  select project_id into v_dst_project from public.concepts where id = p_dst;
  if v_src_project is null or v_dst_project is null
     or v_src_project <> v_dst_project then
    raise exception 'concepts not found or in different projects';
  end if;
  if not public.is_member(v_src_project) then
    raise exception 'not a member of this project';
  end if;

  -- If the destination sits under the source, lift it to the source's
  -- own parent first so the hierarchy stays a tree.
  update public.concepts d
     set parent_id = (select s.parent_id from public.concepts s where s.id = p_src)
   where d.id = p_dst
     and exists (
       with recursive up as (
         select parent_id from public.concepts where id = p_dst
         union all
         select c.parent_id from public.concepts c join up on c.id = up.parent_id
       )
       select 1 from up where parent_id = p_src
     );

  update public.concepts set parent_id = p_dst where parent_id = p_src;

  update public.concept_tags t
     set concept_id = p_dst
   where t.concept_id = p_src
     and not exists (
       select 1 from public.concept_tags d
       where d.concept_id = p_dst and d.record_id = t.record_id
     );
  delete from public.concept_tags where concept_id = p_src;

  update public.concept_excerpts
     set concept_id = p_dst
   where concept_id = p_src;

  update public.concept_memos
     set concept_id = p_dst
   where concept_id = p_src;

  perform set_config('simpleslr.merged_into', p_dst::text, true);
  delete from public.concepts where id = p_src;
  perform set_config('simpleslr.merged_into', '', true);
end;
$$;

-- ----------------------------------------------------------------
-- 2. Memos
-- ----------------------------------------------------------------
create table if not exists public.concept_memos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  -- Both null: a standalone memo (project diary).
  concept_id uuid references public.concepts(id) on delete set null,
  record_id uuid references public.records(id) on delete set null,
  -- The uses Bandara et al. (2015, p. 201) list: a project diary,
  -- definitions of concepts and how they change, concept development,
  -- theory development.
  kind text not null default 'diary'
    check (kind in ('diary', 'definition', 'concept', 'theory')),
  body text not null,
  author_id uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists concept_memos_project_idx on public.concept_memos (project_id, created_at);
create index if not exists concept_memos_concept_idx on public.concept_memos (concept_id);
create index if not exists concept_memos_record_idx on public.concept_memos (record_id);
create index if not exists concept_memos_author_idx on public.concept_memos (author_id);

alter table public.concept_memos enable row level security;

-- Members read every memo; each member writes, edits and deletes only
-- their own, so a memo's date and author stay trustworthy.
drop policy if exists concept_memos_select on public.concept_memos;
create policy concept_memos_select on public.concept_memos
  for select to authenticated using (public.is_member(project_id));
drop policy if exists concept_memos_insert on public.concept_memos;
create policy concept_memos_insert on public.concept_memos
  for insert to authenticated
  with check (public.is_member(project_id) and author_id = (select auth.uid()));
drop policy if exists concept_memos_update on public.concept_memos;
create policy concept_memos_update on public.concept_memos
  for update to authenticated
  using (public.is_member(project_id) and author_id = (select auth.uid()))
  with check (public.is_member(project_id) and author_id = (select auth.uid()));
drop policy if exists concept_memos_delete on public.concept_memos;
create policy concept_memos_delete on public.concept_memos
  for delete to authenticated
  using (public.is_member(project_id) and author_id = (select auth.uid()));

create or replace function public.touch_concept_memo()
returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.created_at := old.created_at;
  return new;
end $$;

drop trigger if exists concept_memos_touch on public.concept_memos;
create trigger concept_memos_touch
  before update on public.concept_memos
  for each row execute function public.touch_concept_memo();

-- ----------------------------------------------------------------
-- 3. Concept changes in the audit trail
-- ----------------------------------------------------------------
alter table public.audit_events drop constraint if exists audit_events_entity_check;
alter table public.audit_events
  add constraint audit_events_entity_check
  check (entity in (
    'screening_decision', 'screening_resolution', 'record_status', 'record',
    'concept'
  ));

create or replace function public.audit_concept_row()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_project uuid := coalesce(new.project_id, old.project_id);
  v_old jsonb;
  v_new jsonb;
  v_merged text := nullif(current_setting('simpleslr.merged_into', true), '');
begin
  if not exists (select 1 from public.projects where id = v_project) then
    return null;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := jsonb_build_object(
      'id', old.id, 'label', old.label, 'description', old.description,
      'coding_rules', old.coding_rules, 'parent_id', old.parent_id
    );
  end if;
  if tg_op in ('UPDATE', 'INSERT') then
    v_new := jsonb_build_object(
      'id', new.id, 'label', new.label, 'description', new.description,
      'coding_rules', new.coding_rules, 'parent_id', new.parent_id
    );
  elsif v_merged is not null then
    v_new := jsonb_build_object('merged_into', v_merged);
  end if;
  -- Only the codebook fields count; reordering is not a change.
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;
  insert into public.audit_events
    (project_id, record_id, entity, action, old_value, new_value, actor)
  values
    (v_project, null, 'concept', lower(tg_op), v_old, v_new, auth.uid());
  return null;
end $$;

drop trigger if exists audit_concepts on public.concepts;
create trigger audit_concepts
  after insert or update or delete on public.concepts
  for each row execute function public.audit_concept_row();

-- ----------------------------------------------------------------
-- 4. Coding agreement check
-- ----------------------------------------------------------------
create table if not exists public.concept_check_rounds (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  round_no integer not null,
  sample_size integer not null,
  -- The codebook as it stood when the round started (label,
  -- definition, rules, parent per concept), so the team can see what
  -- the round tested after the rules change.
  codebook jsonb not null default '[]',
  started_by uuid references public.profiles(id) on delete set null,
  started_at timestamptz not null default now(),
  closed_by uuid references public.profiles(id) on delete set null,
  closed_at timestamptz,
  -- What the team changed in the coding rules after this round.
  outcome_note text,
  unique (project_id, round_no)
);

create table if not exists public.concept_check_records (
  round_id uuid not null references public.concept_check_rounds(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  position integer not null default 0,
  primary key (round_id, record_id)
);

-- One row per concept a coder assigned to a paper in the round.
create table if not exists public.concept_check_codes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  round_id uuid not null references public.concept_check_rounds(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  concept_id uuid not null references public.concepts(id) on delete cascade,
  coded_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (round_id, record_id, concept_id, coded_by)
);

-- A coder finished a paper: every concept they did not assign counts
-- as absent from it.
create table if not exists public.concept_check_done (
  round_id uuid not null references public.concept_check_rounds(id) on delete cascade,
  record_id uuid not null references public.records(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  done_at timestamptz not null default now(),
  primary key (round_id, record_id, user_id)
);

create index if not exists concept_check_rounds_project_idx
  on public.concept_check_rounds (project_id, round_no);
create index if not exists concept_check_rounds_started_by_idx
  on public.concept_check_rounds (started_by);
create index if not exists concept_check_rounds_closed_by_idx
  on public.concept_check_rounds (closed_by);
create index if not exists concept_check_records_project_idx
  on public.concept_check_records (project_id);
create index if not exists concept_check_records_record_idx
  on public.concept_check_records (record_id);
create index if not exists concept_check_codes_round_idx
  on public.concept_check_codes (round_id, coded_by);
create index if not exists concept_check_codes_project_idx
  on public.concept_check_codes (project_id);
create index if not exists concept_check_codes_record_idx
  on public.concept_check_codes (record_id);
create index if not exists concept_check_codes_concept_idx
  on public.concept_check_codes (concept_id);
create index if not exists concept_check_codes_coded_by_idx
  on public.concept_check_codes (coded_by);
create index if not exists concept_check_done_project_idx
  on public.concept_check_done (project_id);
create index if not exists concept_check_done_record_idx
  on public.concept_check_done (record_id);
create index if not exists concept_check_done_user_idx
  on public.concept_check_done (user_id);

-- True when the caller may see every coder's codes in a round: the
-- round is closed, or the caller finished every paper in it.
create or replace function public.concept_check_revealed(p_round uuid)
returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
     select 1 from public.concept_check_rounds r
     where r.id = p_round
       and public.is_member(r.project_id)
       and (
         r.closed_at is not null
         or (
           select count(*) from public.concept_check_done d
           where d.round_id = r.id and d.user_id = auth.uid()
         ) >= (
           select count(*) from public.concept_check_records x
           where x.round_id = r.id
         )
       )
   ) $$;

-- True while the caller may still change their coding of a paper: the
-- round is open and they have not marked the paper done.
create or replace function public.concept_check_editable(p_round uuid, p_record uuid)
returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
     select 1 from public.concept_check_rounds r
     where r.id = p_round and r.closed_at is null
   )
   and not exists (
     select 1 from public.concept_check_done d
     where d.round_id = p_round and d.record_id = p_record
       and d.user_id = auth.uid()
   ) $$;

-- Per-coder progress without revealing any code.
create or replace function public.concept_check_progress(p_round uuid)
returns table (user_id uuid, done integer)
language plpgsql stable security definer set search_path = public as $$
declare
  v_project uuid;
begin
  select project_id into v_project from public.concept_check_rounds where id = p_round;
  if v_project is null or not public.is_member(v_project) then
    raise exception 'not a member of this project';
  end if;
  return query
    select d.user_id, count(*)::integer
    from public.concept_check_done d
    where d.round_id = p_round
    group by d.user_id;
end $$;

-- Opens a round on papers the app drew at random from the papers in
-- synthesis (included after full text, or the whole reading set).
-- Owners only; one open round at a time.
create or replace function public.start_concept_check_round(p_project uuid, p_records uuid[])
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_round uuid;
  v_no integer;
  v_drawn integer;
begin
  if not public.is_owner(p_project) then
    raise exception 'Only project owners can start a coding check round.';
  end if;
  if exists (
    select 1 from public.concept_check_rounds
    where project_id = p_project and closed_at is null
  ) then
    raise exception 'Close the open coding check round before starting a new one.';
  end if;
  if not exists (select 1 from public.concepts where project_id = p_project) then
    raise exception 'Add concepts and their definitions before testing the coding rules.';
  end if;

  select coalesce(max(round_no), 0) + 1 into v_no
  from public.concept_check_rounds where project_id = p_project;

  insert into public.concept_check_rounds (project_id, round_no, sample_size, codebook, started_by)
  select p_project, v_no, 0,
         coalesce((
           select jsonb_agg(jsonb_build_object(
             'id', c.id, 'label', c.label, 'description', c.description,
             'coding_rules', c.coding_rules, 'parent_id', c.parent_id
           ) order by c.position, c.created_at)
           from public.concepts c where c.project_id = p_project
         ), '[]'::jsonb),
         auth.uid()
  returning id into v_round;

  insert into public.concept_check_records (round_id, record_id, project_id, position)
  select v_round, r.id, p_project, s.ord
  from unnest(p_records) with ordinality as s(id, ord)
  join public.records r on r.id = s.id
  where r.project_id = p_project and r.status = 'active'
  on conflict do nothing;
  get diagnostics v_drawn = row_count;

  if v_drawn < 2 then
    raise exception 'A coding check needs at least 2 papers (found %).', v_drawn;
  end if;

  update public.concept_check_rounds set sample_size = v_drawn where id = v_round;
  return v_round;
end $$;

revoke execute on function public.start_concept_check_round(uuid, uuid[]) from anon, public;
revoke execute on function public.concept_check_progress(uuid) from anon, public;
revoke execute on function public.concept_check_revealed(uuid) from anon, public;
revoke execute on function public.concept_check_editable(uuid, uuid) from anon, public;
revoke execute on function public.check_concept_parent() from anon, public;
revoke execute on function public.audit_concept_row() from anon, public;
grant execute on function public.start_concept_check_round(uuid, uuid[]) to authenticated;
grant execute on function public.concept_check_progress(uuid) to authenticated;
grant execute on function public.concept_check_revealed(uuid) to authenticated;
grant execute on function public.concept_check_editable(uuid, uuid) to authenticated;

alter table public.concept_check_rounds enable row level security;
alter table public.concept_check_records enable row level security;
alter table public.concept_check_codes enable row level security;
alter table public.concept_check_done enable row level security;

drop policy if exists concept_check_rounds_select on public.concept_check_rounds;
create policy concept_check_rounds_select on public.concept_check_rounds
  for select to authenticated using (public.is_member(project_id));
-- Rounds are created by start_concept_check_round; owners close them
-- and record what changed.
drop policy if exists concept_check_rounds_update on public.concept_check_rounds;
create policy concept_check_rounds_update on public.concept_check_rounds
  for update to authenticated
  using (public.is_owner(project_id)) with check (public.is_owner(project_id));
drop policy if exists concept_check_rounds_delete on public.concept_check_rounds;
create policy concept_check_rounds_delete on public.concept_check_rounds
  for delete to authenticated using (public.is_owner(project_id));

drop policy if exists concept_check_records_select on public.concept_check_records;
create policy concept_check_records_select on public.concept_check_records
  for select to authenticated using (public.is_member(project_id));

drop policy if exists concept_check_codes_select on public.concept_check_codes;
create policy concept_check_codes_select on public.concept_check_codes
  for select to authenticated
  using (
    public.is_member(project_id)
    and (coded_by = (select auth.uid()) or public.concept_check_revealed(round_id))
  );
drop policy if exists concept_check_codes_insert on public.concept_check_codes;
create policy concept_check_codes_insert on public.concept_check_codes
  for insert to authenticated
  with check (
    public.is_member(project_id)
    and coded_by = (select auth.uid())
    and public.concept_check_editable(round_id, record_id)
    and exists (
      select 1 from public.concept_check_records x
      where x.round_id = concept_check_codes.round_id
        and x.record_id = concept_check_codes.record_id
        and x.project_id = concept_check_codes.project_id
    )
    and exists (
      select 1 from public.concepts c
      where c.id = concept_check_codes.concept_id
        and c.project_id = concept_check_codes.project_id
    )
  );
drop policy if exists concept_check_codes_delete on public.concept_check_codes;
create policy concept_check_codes_delete on public.concept_check_codes
  for delete to authenticated
  using (
    coded_by = (select auth.uid())
    and public.concept_check_editable(round_id, record_id)
  );

drop policy if exists concept_check_done_select on public.concept_check_done;
create policy concept_check_done_select on public.concept_check_done
  for select to authenticated
  using (
    public.is_member(project_id)
    and (user_id = (select auth.uid()) or public.concept_check_revealed(round_id))
  );
-- Marking a paper done is final for that coder: no update or delete,
-- so nobody revises after seeing the others.
drop policy if exists concept_check_done_insert on public.concept_check_done;
create policy concept_check_done_insert on public.concept_check_done
  for insert to authenticated
  with check (
    public.is_member(project_id)
    and user_id = (select auth.uid())
    and exists (
      select 1 from public.concept_check_rounds r
      where r.id = concept_check_done.round_id
        and r.project_id = concept_check_done.project_id
        and r.closed_at is null
    )
    and exists (
      select 1 from public.concept_check_records x
      where x.round_id = concept_check_done.round_id
        and x.record_id = concept_check_done.record_id
    )
  );
