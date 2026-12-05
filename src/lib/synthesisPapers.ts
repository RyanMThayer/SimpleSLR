import type { SupabaseClient } from "@supabase/supabase-js";
import { awaitingTeammates, requiredFor, settledOutcome } from "./outcomes";
import { fetchResolutions, resKey } from "./resolutions";
import type { Project, RecordRow } from "./types";

async function fetchPaged<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await build(from, from + page - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return out;
}

export type SynthesisPapers = {
  /** Active papers included at title/abstract (the reading set), by title. */
  records: RecordRow[];
  /** Of those, the ids included after full text. */
  ftIncluded: Set<string>;
  /** Papers still waiting for a teammate's screening opinion. */
  awaitingTa: number;
  awaitingFt: number;
};

/**
 * The papers in synthesis, as the concept matrix shows them: every
 * active record whose settled title/abstract outcome is include, and
 * which of them full text screening settled on include.
 */
export async function loadSynthesisPapers(
  supabase: SupabaseClient,
  project: Project
): Promise<SynthesisPapers> {
  const projectId = project.id;
  const taDecs = await fetchPaged<{ record_id: string; decision: string }>((f, t) =>
    supabase
      .from("screening_decisions")
      .select("record_id, decision")
      .eq("project_id", projectId)
      .eq("stage", "title_abstract")
      .range(f, t)
  );
  const byRecord = new Map<string, { decision: string }[]>();
  for (const d of taDecs) {
    const list = byRecord.get(d.record_id) ?? [];
    list.push(d);
    byRecord.set(d.record_id, list);
  }
  const resMap = await fetchResolutions(supabase, projectId);
  const includeIds = [...byRecord.entries()]
    .filter(
      ([id, decs]) =>
        settledOutcome(
          decs,
          resMap.get(resKey("title_abstract", id)),
          requiredFor(project, "title_abstract")
        ) === "included"
    )
    .map(([id]) => id);
  const recs: RecordRow[] = [];
  for (let i = 0; i < includeIds.length; i += 100) {
    const { data, error: rErr } = await supabase
      .from("records")
      .select("*")
      .eq("status", "active")
      .in("id", includeIds.slice(i, i + 100));
    if (rErr) throw new Error(rErr.message);
    recs.push(...((data ?? []) as RecordRow[]));
  }
  recs.sort((a, b) => a.title.localeCompare(b.title));

  const ftDecs = await fetchPaged<{ record_id: string; decision: string }>((f, t) =>
    supabase
      .from("screening_decisions")
      .select("record_id, decision")
      .eq("project_id", projectId)
      .eq("stage", "full_text")
      .range(f, t)
  );
  const ftByRecord = new Map<string, { decision: string }[]>();
  for (const d of ftDecs) {
    const list = ftByRecord.get(d.record_id) ?? [];
    list.push(d);
    ftByRecord.set(d.record_id, list);
  }
  const ftIncluded = new Set(
    [...ftByRecord.entries()]
      .filter(
        ([id, decs]) =>
          settledOutcome(
            decs,
            resMap.get(resKey("full_text", id)),
            requiredFor(project, "full_text")
          ) === "included"
      )
      .map(([id]) => id)
  );

  const waitIds = awaitingTeammates({
    ta: byRecord,
    ft: ftByRecord,
    resolutionFor: (stage, id) => resMap.get(resKey(stage, id)),
    taRequired: requiredFor(project, "title_abstract"),
    ftRequired: requiredFor(project, "full_text"),
  });
  // Full text waiters are title/abstract includes, so the active fetch
  // above already vetted them; title/abstract waiters need their own
  // liveness check.
  const recIds = new Set(recs.map((r) => r.id));
  const awaitingFt = waitIds.ft.filter((id) => recIds.has(id)).length;
  let awaitingTa = 0;
  for (let i = 0; i < waitIds.ta.length; i += 100) {
    const { data } = await supabase
      .from("records")
      .select("id")
      .eq("status", "active")
      .in("id", waitIds.ta.slice(i, i + 100));
    awaitingTa += (data ?? []).length;
  }
  return { records: recs, ftIncluded, awaitingTa, awaitingFt };
}
