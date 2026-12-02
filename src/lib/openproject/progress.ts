import type { SupabaseClient } from "@supabase/supabase-js";
import { requiredFor, settledOutcome } from "@/lib/outcomes";
import { fetchResolutions, resKey } from "@/lib/resolutions";
import type { ReviewCounts } from "./stages";
import { recordRounds, scopeSnowball, snowballRuleOf, type SnowballCounts } from "@/lib/snowballRule";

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
  /** Snowballing stopping rule (migration 0035). */
  snowball_rule?: string | null;
  snowball_rounds?: number | null;
  snowball_done_at?: string | null;
};

/**
 * Title/abstract and full-text outcomes for every active record, using
 * the same team rules as the screening room (quotas and resolutions).
 */
async function screeningTally(supabase: SupabaseClient, project: ScreeningProject) {
  const pid = project.id;
  const [records, decisions, resMap] = await Promise.all([
    all<{ id: string; retrieval_status: string | null; batch_id: string | null }>((a, b) =>
      supabase.from("records").select("id, retrieval_status, batch_id").eq("project_id", pid).eq("status", "active").range(a, b)
    ),
    all<{ record_id: string; decision: string; stage: string; reason_id: string | null }>((a, b) =>
      supabase.from("screening_decisions").select("record_id, decision, stage, reason_id").eq("project_id", pid).range(a, b)
    ),
    fetchResolutions(supabase, pid),
  ]);

  const ta = new Map<string, { decision: string; reason_id: string | null }[]>();
  const ft = new Map<string, { decision: string; reason_id: string | null }[]>();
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
  const states = new Map<string, RecordScreening>();
  // The reason behind an exclusion: the settling resolution's, else
  // the first reviewer's who gave one.
  const reasonOf = (stage: "title_abstract" | "full_text", id: string) => {
    const res = resMap.get(resKey(stage, id));
    if (res) return res.reason_id ?? null;
    const list = (stage === "full_text" ? ft : ta).get(id) ?? [];
    return list.find((d) => d.decision === "exclude" && d.reason_id)?.reason_id ?? null;
  };
  for (const r of records) {
    const t = settledOutcome(ta.get(r.id) ?? [], resMap.get(resKey("title_abstract", r.id)), taReq);
    if (t === "included" || t === "excluded") taSettled++;
    if (t === "conflict") taConflicts++;
    if (t !== "included") {
      states.set(r.id, {
        outcome: t === "excluded" ? "excluded_ta" : t === "conflict" ? "conflict" : "undecided",
        reasonId: t === "excluded" ? reasonOf("title_abstract", r.id) : null,
        taIncluded: false,
      });
      continue;
    }
    if (r.retrieval_status === "not_retrieved") {
      ftNotRetrieved++;
      states.set(r.id, { outcome: "not_retrieved", reasonId: null, taIncluded: true });
      continue;
    }
    ftEligible++;
    const f = settledOutcome(ft.get(r.id) ?? [], resMap.get(resKey("full_text", r.id)), ftReq);
    if (f === "included" || f === "excluded") ftSettled++;
    if (f === "included") includedIds.push(r.id);
    states.set(r.id, {
      outcome: f === "included" ? "included" : f === "excluded" ? "excluded_ft" : f === "conflict" ? "conflict" : "awaiting_ft",
      reasonId: f === "excluded" ? reasonOf("full_text", r.id) : null,
      taIncluded: true,
    });
  }
  return { records, activeRecords: records.length, taSettled, taConflicts, ftEligible, ftSettled, ftNotRetrieved, includedIds, states };
}

export type RecordScreening = {
  outcome: "included" | "excluded_ta" | "excluded_ft" | "conflict" | "not_retrieved" | "awaiting_ft" | "undecided";
  reasonId: string | null;
  /** Passed title and abstract screening (so its full text matters). */
  taIncluded: boolean;
};

/** Every active record's settled team outcome and exclusion reason. */
export async function recordScreening(
  supabase: SupabaseClient,
  project: ScreeningProject
): Promise<Map<string, RecordScreening>> {
  return (await screeningTally(supabase, project)).states;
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
  const snowball = (await snowballCounts(supabase, project, includedIds, tally.records, tally.states)).counts;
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
    ...snowball,
  };
}

/** Final outcomes: nothing left to screen for the record. */
const SCREENED = new Set<RecordScreening["outcome"]>(["included", "excluded_ta", "excluded_ft", "not_retrieved"]);

/**
 * Snowballing progress under the project's stopping rule: seeds (the
 * included studies, within the rule's rounds) whose backward or
 * forward search is done, and records snowballing brought in that have
 * a final screening outcome. A seed counts as searched once a search
 * was recorded for it (migration 0034), or, for older data, once a
 * snowball import or provenance link names it as the seed.
 */
async function snowballCounts(
  supabase: SupabaseClient,
  project: ScreeningProject,
  seedIds: string[],
  records: { id: string; batch_id: string | null }[],
  states: Map<string, RecordScreening>
): Promise<{ counts: SnowballCounts; rounds: Map<string, number>; searched: Set<string> }> {
  const pid = project.id;
  const [searches, links, batches] = await Promise.all([
    all<{ seed_record_id: string }>((a, b) =>
      supabase.from("snowball_seed_searches").select("seed_record_id").eq("project_id", pid).range(a, b)
    ),
    all<{ record_id: string; seed_record_id: string }>((a, b) =>
      supabase.from("snowball_links").select("record_id, seed_record_id").eq("project_id", pid).range(a, b)
    ),
    all<{ id: string; origin: string | null; seed_record_id: string | null }>((a, b) =>
      supabase.from("import_batches").select("id, origin, seed_record_id").eq("project_id", pid).range(a, b)
    ),
  ]);
  const snowBatches = batches.filter((b) => b.origin === "snowball_backward" || b.origin === "snowball_forward");
  const searched = new Set<string>([
    ...searches.map((s) => s.seed_record_id),
    ...links.map((l) => l.seed_record_id),
    ...snowBatches.map((b) => b.seed_record_id).filter((id): id is string => id !== null),
  ]);
  const snowBatchIds = new Set(snowBatches.map((b) => b.id));
  const found = records.filter((r) => r.batch_id !== null && snowBatchIds.has(r.batch_id)).map((r) => r.id);
  const rounds = recordRounds(records, snowBatches, links);
  const counts = scopeSnowball(snowballRuleOf(project), seedIds, rounds, searched, found, (id) => {
    const o = states.get(id)?.outcome;
    return o !== undefined && SCREENED.has(o);
  });
  return { counts, rounds, searched };
}

/**
 * Snowballing status for the Snowballing page: the rule-scoped counts,
 * each record's round, and the seeds already searched.
 */
export async function snowballStatus(supabase: SupabaseClient, project: ScreeningProject) {
  const tally = await screeningTally(supabase, project);
  return snowballCounts(supabase, project, tally.includedIds, tally.records, tally.states);
}
