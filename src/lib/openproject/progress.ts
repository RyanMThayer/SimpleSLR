import type { SupabaseClient } from "@supabase/supabase-js";
import { requiredFor, settledOutcome } from "@/lib/outcomes";
import { fetchResolutions, resKey } from "@/lib/resolutions";
import type { ReviewCounts } from "./stages";

/** Every row of a query, 1000 at a time (PostgREST's page size). */
async function all<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error || !data) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

type ScreeningProject = {
  id: string;
  required_opinions_ta?: number | null;
  required_opinions_ft?: number | null;
};

/**
 * Title/abstract and full-text outcomes for every active record, using
 * the same team rules as the screening room (quotas and resolutions).
 */
async function screeningTally(supabase: SupabaseClient, project: ScreeningProject) {
  const pid = project.id;
  const [records, decisions, resMap] = await Promise.all([
    all<{ id: string; retrieval_status: string | null }>((a, b) =>
      supabase.from("records").select("id, retrieval_status").eq("project_id", pid).eq("status", "active").range(a, b)
    ),
    all<{ record_id: string; decision: string; stage: string }>((a, b) =>
      supabase.from("screening_decisions").select("record_id, decision, stage").eq("project_id", pid).range(a, b)
    ),
    fetchResolutions(supabase, pid),
  ]);

  const ta = new Map<string, { decision: string }[]>();
  const ft = new Map<string, { decision: string }[]>();
  for (const d of decisions) {
    const map = d.stage === "full_text" ? ft : d.stage === "title_abstract" ? ta : null;
    if (!map) continue;
    const list = map.get(d.record_id) ?? [];
    list.push(d);
    map.set(d.record_id, list);
  }
  const taReq = requiredFor(project, "title_abstract");
  const ftReq = requiredFor(project, "full_text");

  let taSettled = 0;
  let taConflicts = 0;
  let ftEligible = 0;
  let ftSettled = 0;
  let ftNotRetrieved = 0;
  const includedIds: string[] = [];
  for (const r of records) {
    const t = settledOutcome(ta.get(r.id) ?? [], resMap.get(resKey("title_abstract", r.id)), taReq);
    if (t === "included" || t === "excluded") taSettled++;
    if (t === "conflict") taConflicts++;
    if (t !== "included") continue;
    if (r.retrieval_status === "not_retrieved") {
      ftNotRetrieved++;
      continue;
    }
    ftEligible++;
    const f = settledOutcome(ft.get(r.id) ?? [], resMap.get(resKey("full_text", r.id)), ftReq);
    if (f === "included" || f === "excluded") ftSettled++;
    if (f === "included") includedIds.push(r.id);
  }
  return { activeRecords: records.length, taSettled, taConflicts, ftEligible, ftSettled, ftNotRetrieved, includedIds };
}

/** Ids of the studies the team included after full-text screening. */
export async function includedRecordIds(supabase: SupabaseClient, project: ScreeningProject): Promise<string[]> {
  return (await screeningTally(supabase, project)).includedIds;
}

/**
 * The counts behind each stage's progress, using the same team
 * outcome rules as the screening room (quotas and resolutions).
 */
export async function gatherCounts(
  supabase: SupabaseClient,
  project: ScreeningProject
): Promise<ReviewCounts> {
  const pid = project.id;
  const [dbs, tally] = await Promise.all([
    all<{ enabled: boolean; searched_on: string | null; raw_hit_count: number | null }>((a, b) =>
      supabase.from("project_databases").select("enabled, searched_on, raw_hit_count").eq("project_id", pid).range(a, b)
    ),
    screeningTally(supabase, project),
  ]);
  const enabled = dbs.filter((d) => d.enabled);
  const { includedIds, taSettled, taConflicts, ftEligible, ftSettled, ftNotRetrieved } = tally;
  const included = new Set(includedIds);

  // Appraisal: an included study is appraised once every question has
  // a verdict (from anyone). Before migration 0025 the tables are
  // missing and the queries just return nothing.
  const [questions, judgments, tags] = await Promise.all([
    all<{ id: string }>((a, b) => supabase.from("appraisal_questions").select("id").eq("project_id", pid).range(a, b)),
    all<{ record_id: string; question_id: string }>((a, b) =>
      supabase.from("appraisal_judgments").select("record_id, question_id").eq("project_id", pid).range(a, b)
    ),
    all<{ record_id: string }>((a, b) => supabase.from("concept_tags").select("record_id").eq("project_id", pid).range(a, b)),
  ]);
  const qCount = questions.length;
  const answered = new Map<string, Set<string>>();
  for (const j of judgments) {
    if (!included.has(j.record_id)) continue;
    const s = answered.get(j.record_id) ?? new Set<string>();
    s.add(j.question_id);
    answered.set(j.record_id, s);
  }
  const appraised = qCount === 0 ? 0 : [...answered.values()].filter((s) => s.size >= qCount).length;
  const synthesized = new Set(tags.map((t) => t.record_id).filter((id) => included.has(id))).size;

  return {
    databasesEnabled: enabled.length,
    databasesSearched: enabled.filter((d) => d.searched_on !== null || d.raw_hit_count !== null).length,
    activeRecords: tally.activeRecords,
    taSettled,
    taConflicts,
    ftEligible,
    ftSettled,
    ftNotRetrieved,
    included: included.size,
    appraised,
    synthesized,
  };
}
