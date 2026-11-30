import type {
  AuditEvent,
  RecordRow,
  ScreeningDecision,
  ScreeningResolution,
} from "./types";

/**
 * The screening log: one row per event, in time order, built from the
 * trigger-written audit history (migration 0029) and, for anything
 * older than that history, from the current decision tables.
 *
 * Each decision or resolution "key" (record + stage + reviewer, or
 * record + stage for resolutions) is reconstructed like this:
 *  - no audit events: the current row is the only evidence, logged as
 *    it stands (this is how every pre-0029 decision appears);
 *  - audit events whose first one is a change or removal: the row
 *    existed before the audit trail began, so its earlier state is
 *    logged from that event's old value, marked as such;
 *  - then every audited insert, change and removal, in order.
 * Record status changes add the AI prescreen's removals, the human
 * overrules of them, duplicate marking, and record deletions.
 */

export type LogRow = {
  time: string;
  stage: string;
  event: string;
  decision: string;
  reasonOrCode: string;
  /** Whose opinion or verdict this is. */
  reviewer: string;
  /** Who performed the action, when someone else did (e.g. an owner's
   * criteria edit removing a teammate's opinion). */
  by: string;
  /** "yes" when an AI made or suggested this judgment. */
  ai: "yes" | "no";
  doi: string;
  title: string;
};

export const LOG_HEADER = [
  "time",
  "stage",
  "event",
  "decision",
  "reason_or_code",
  "reviewer",
  "performed_by",
  "ai",
  "doi",
  "title",
];

export function logRowCells(r: LogRow): string[] {
  return [
    r.time,
    r.stage,
    r.event,
    r.decision,
    r.reasonOrCode,
    r.reviewer,
    r.by,
    r.ai,
    r.doi,
    r.title,
  ];
}

export type LogInput = {
  decisions: ScreeningDecision[];
  resolutions: ScreeningResolution[];
  audit: AuditEvent[];
  records: RecordRow[];
  nameOf: (uid: string | null | undefined) => string;
  reasonLabel: (id: string | null | undefined) => string;
  codeLabel: (id: string | null | undefined) => string;
};

const iso = (s: string) => s.replace(/\.\d+/, "").replace(/\+00:00$/, "Z");
const cap = (s?: string | null) => {
  const x = s ?? "";
  return x.length > 100 ? x.slice(0, 97) + "..." : x;
};
const stageOf = (s: string | null | undefined) =>
  s === "full_text" ? "full text" : s === "title_abstract" ? "title/abstract" : "";

type Verdict = {
  decision?: unknown;
  reason_id?: unknown;
  inclusion_code_id?: unknown;
  decided_by?: unknown;
  resolved_by?: unknown;
  decided_at?: unknown;
  resolved_at?: unknown;
};

const str = (v: unknown): string | null =>
  typeof v === "string" && v ? v : null;

export function buildScreeningLog(input: LogInput): LogRow[] {
  const rec = new Map(input.records.map((r) => [r.id, r]));
  const detail = (v: Verdict) =>
    v.decision === "exclude"
      ? str(v.reason_id)
        ? input.reasonLabel(str(v.reason_id))
        : ""
      : str(v.inclusion_code_id)
        ? input.codeLabel(str(v.inclusion_code_id))
        : "";
  const rows: LogRow[] = [];
  const base = (recordId: string | null) => {
    const r = recordId ? rec.get(recordId) : undefined;
    return { doi: r?.doi ?? "", title: cap(r?.title) };
  };

  // Group audit events per key.
  const decKey = (recordId: string, stage: string, by: string) =>
    `d:${recordId}:${stage}:${by}`;
  const resKeyOf = (recordId: string, stage: string) =>
    `r:${recordId}:${stage}`;
  const audited = new Set<string>();
  const firstByKey = new Map<string, AuditEvent>();
  const sorted = [...input.audit].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id
  );
  for (const e of sorted) {
    if (e.entity !== "screening_decision" && e.entity !== "screening_resolution") {
      continue;
    }
    const v = (e.new_value ?? e.old_value ?? {}) as Verdict;
    const key =
      e.entity === "screening_decision"
        ? decKey(e.record_id ?? "", e.stage ?? "", str(v.decided_by) ?? "")
        : resKeyOf(e.record_id ?? "", e.stage ?? "");
    audited.add(key);
    if (!firstByKey.has(key)) firstByKey.set(key, e);
  }

  // Pre-audit state.
  for (const d of input.decisions) {
    if (audited.has(decKey(d.record_id, d.stage, d.decided_by))) continue;
    rows.push({
      time: iso(d.decided_at),
      stage: stageOf(d.stage),
      event: "opinion",
      decision: d.decision,
      reasonOrCode: detail(d),
      reviewer: input.nameOf(d.decided_by),
      by: "",
      ai: "no",
      ...base(d.record_id),
    });
  }
  for (const r of input.resolutions) {
    if (audited.has(resKeyOf(r.record_id, r.stage))) continue;
    rows.push({
      time: iso(r.resolved_at),
      stage: stageOf(r.stage),
      event: "conflict resolution",
      decision: r.decision,
      reasonOrCode: detail(r),
      reviewer: input.nameOf(r.resolved_by),
      by: "",
      ai: "no",
      ...base(r.record_id),
    });
  }
  for (const e of firstByKey.values()) {
    if (e.action === "insert" || !e.old_value) continue;
    const v = e.old_value as Verdict;
    const isRes = e.entity === "screening_resolution";
    const owner = str(isRes ? v.resolved_by : v.decided_by);
    const at = str(isRes ? v.resolved_at : v.decided_at);
    rows.push({
      time: iso(at ?? e.created_at),
      stage: stageOf(e.stage),
      event: isRes ? "conflict resolution" : "opinion",
      decision: String(v.decision ?? ""),
      reasonOrCode: detail(v),
      reviewer: input.nameOf(owner),
      by: "",
      ai: "no",
      ...base(e.record_id),
    });
  }

  // Audited events.
  for (const e of sorted) {
    const at = iso(e.created_at);
    if (e.entity === "screening_decision" || e.entity === "screening_resolution") {
      const isRes = e.entity === "screening_resolution";
      const v = (e.action === "delete" ? e.old_value : e.new_value) as Verdict | null;
      if (!v) continue;
      const owner = str(isRes ? v.resolved_by : v.decided_by);
      const noun = isRes ? "conflict resolution" : "opinion";
      const event =
        e.action === "insert"
          ? noun
          : e.action === "update"
            ? `${noun} changed${
                e.old_value && (e.old_value as Verdict).decision !== v.decision
                  ? ` (was ${String((e.old_value as Verdict).decision)})`
                  : ""
              }`
            : `${noun} removed`;
      rows.push({
        time: at,
        stage: stageOf(e.stage),
        event,
        decision: String(v.decision ?? ""),
        reasonOrCode: detail(v),
        reviewer: input.nameOf(owner),
        by: e.actor && e.actor !== owner ? input.nameOf(e.actor) : "",
        ai: "no",
        ...base(e.record_id),
      });
    } else if (e.entity === "record_status") {
      const from = str(e.old_value?.status);
      const to = str(e.new_value?.status);
      let event = `status ${from ?? "?"} to ${to ?? "?"}`;
      let decision = "";
      let ai: "yes" | "no" = "no";
      let reviewer = "";
      if (to === "prescreen_excluded") {
        event = "removed by AI prescreen";
        decision = "exclude";
        ai = "yes";
        reviewer = "AI prescreen";
      } else if (from === "prescreen_excluded" && to === "active") {
        event = "AI removal overruled, returned to human screening";
        reviewer = input.nameOf(e.actor);
      } else if (to === "duplicate") {
        event = "marked as duplicate";
        reviewer = input.nameOf(e.actor);
      } else if (from === "duplicate" && to === "active") {
        event = "duplicate marking undone";
        reviewer = input.nameOf(e.actor);
      }
      rows.push({
        time: at,
        stage: from === "prescreen_excluded" || to === "prescreen_excluded" ? "title/abstract" : "",
        event,
        decision,
        reasonOrCode: "",
        reviewer,
        by: ai === "yes" && e.actor ? `run by ${input.nameOf(e.actor)}` : "",
        ai,
        ...base(e.record_id),
      });
    } else if (e.entity === "record") {
      rows.push({
        time: at,
        stage: "",
        event: "record deleted",
        decision: "",
        reasonOrCode: "",
        reviewer: input.nameOf(e.actor),
        by: "",
        ai: "no",
        doi: str(e.old_value?.doi) ?? "",
        title: cap(str(e.old_value?.title)),
      });
    }
  }

  return rows.sort((a, b) => a.time.localeCompare(b.time));
}

/**
 * Records the AI prescreen removed and a person later returned to
 * human screening, from the audit history.
 */
export function overruledAiRemovals(audit: AuditEvent[]): Set<string> {
  const out = new Set<string>();
  for (const e of audit) {
    if (
      e.entity === "record_status" &&
      e.record_id &&
      e.old_value?.status === "prescreen_excluded" &&
      e.new_value?.status === "active"
    ) {
      out.add(e.record_id);
    }
  }
  return out;
}
