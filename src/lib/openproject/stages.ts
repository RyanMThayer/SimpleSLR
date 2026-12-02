/**
 * OpenProject integration: the pure parts (no network, no database),
 * shared by the server routes and the UI and covered by tests.
 *
 * Ownership rule: OpenProject owns dates, assignees and the deadline;
 * SimpleSLR owns % complete, status and progress comments. Nothing here
 * ever produces a write to an OpenProject-owned field.
 */

export type OpStage =
  | "search"
  | "title_abstract"
  | "full_text"
  | "snowball"
  | "appraisal"
  | "synthesis"
  | "reporting";

export type StageDef = {
  key: OpStage;
  /** Subject used when SimpleSLR creates the subtask. */
  subject: string;
  /** Short label for the UI. */
  label: string;
  /** Possessive phrase for "Your ... is due" lines. */
  phrase: string;
  /** No count to measure; progress is 0 until an owner marks it done. */
  manual: boolean;
};

export const STAGES: StageDef[] = [
  { key: "search", subject: "Search and import", label: "Search", phrase: "search", manual: false },
  { key: "title_abstract", subject: "Title and abstract screening", label: "Title/abstract screening", phrase: "title/abstract screening", manual: false },
  { key: "full_text", subject: "Full-text screening", label: "Full-text screening", phrase: "full-text screening", manual: false },
  { key: "snowball", subject: "Snowballing", label: "Snowballing", phrase: "snowballing", manual: false },
  { key: "appraisal", subject: "Quality appraisal", label: "Quality appraisal", phrase: "quality appraisal", manual: false },
  { key: "synthesis", subject: "Data extraction and synthesis", label: "Extraction and synthesis", phrase: "synthesis", manual: false },
  { key: "reporting", subject: "Reporting", label: "Reporting", phrase: "report", manual: true },
];

export const STAGE_KEYS = STAGES.map((s) => s.key);

export function stageDef(key: string): StageDef | undefined {
  return STAGES.find((s) => s.key === key);
}

/**
 * Stages offered for a review. Appraisal only exists when the project
 * has quality appraisal turned on; everything else is offered, and
 * snowballing starts unticked because many reviews skip it.
 */
export function availableStages(project: { appraisal_enabled?: boolean | null }): OpStage[] {
  return STAGE_KEYS.filter((k) => k !== "appraisal" || project.appraisal_enabled === true);
}

export function defaultStages(project: { appraisal_enabled?: boolean | null }): OpStage[] {
  return availableStages(project).filter((k) => k !== "snowball");
}

// ----------------------------------------------------------------------
// Progress
// ----------------------------------------------------------------------

/** Counts gathered from the review, one block per measured stage. */
export type ReviewCounts = {
  databasesEnabled: number;
  databasesSearched: number;
  activeRecords: number;
  taSettled: number;
  taConflicts: number;
  ftEligible: number;
  ftSettled: number;
  ftNotRetrieved: number;
  included: number;
  appraised: number;
  synthesized: number;
  /** Snowball seeds: the included studies. */
  seeds: number;
  /** Seeds with a backward or forward search done (or marked searched). */
  seedsSearched: number;
  /** Active records that snowballing brought in. */
  snowballFound: number;
  /** Of those, how many reached a final screening outcome. */
  snowballScreened: number;
};

export type StageProgress = {
  stage: OpStage;
  pct: number;
  /** Human summary, e.g. "412 of 980 screened". */
  summary: string;
};

function pctOf(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((done / total) * 100)));
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * Progress for one stage. Rounding is downwards so a stage only reads
 * 100 % when every item is truly done; an owner's "mark done" forces
 * 100 % (and is the only way manual stages finish).
 */
export function stageProgress(
  stage: OpStage,
  c: ReviewCounts,
  manualDone: boolean
): StageProgress {
  let pct = 0;
  let summary = "";
  switch (stage) {
    case "search":
      pct = pctOf(c.databasesSearched, c.databasesEnabled);
      summary =
        c.databasesEnabled === 0
          ? `No databases planned yet · ${plural(c.activeRecords, "record")}`
          : `${c.databasesSearched} of ${plural(c.databasesEnabled, "database")} searched · ${plural(c.activeRecords, "record")} after deduplication`;
      break;
    case "title_abstract":
      pct = pctOf(c.taSettled, c.activeRecords);
      summary = `${c.taSettled} of ${c.activeRecords} screened`;
      if (c.taConflicts > 0) summary += ` · ${plural(c.taConflicts, "conflict")} open`;
      break;
    case "full_text":
      pct = pctOf(c.ftSettled, c.ftEligible);
      summary = `${c.ftSettled} of ${c.ftEligible} full texts screened`;
      if (c.ftNotRetrieved > 0) summary += ` · ${c.ftNotRetrieved} not retrievable`;
      break;
    case "appraisal":
      pct = pctOf(c.appraised, c.included);
      summary = `${c.appraised} of ${plural(c.included, "included study", "included studies")} appraised`;
      break;
    case "synthesis":
      pct = pctOf(c.synthesized, c.included);
      summary = `${c.synthesized} of ${plural(c.included, "included study", "included studies")} coded in the concept matrix`;
      break;
    case "snowball": {
      // Two halves of equal weight: searching the seeds, then screening
      // what the searches found. Papers included from snowballing join
      // the seed pool, so this only reaches 100 % at saturation (no
      // unsearched seeds and nothing left to screen).
      const seedPct = c.seeds > 0 ? (c.seedsSearched / c.seeds) * 100 : 0;
      const screenPct =
        c.snowballFound > 0
          ? (c.snowballScreened / c.snowballFound) * 100
          : c.seedsSearched > 0
            ? 100
            : 0;
      pct = Math.max(0, Math.min(100, Math.floor((seedPct + screenPct) / 2)));
      summary =
        c.seeds === 0
          ? "No included studies to snowball from yet"
          : `${c.seedsSearched} of ${plural(c.seeds, "seed")} searched · ${c.snowballScreened} of ${plural(c.snowballFound, "found paper")} screened`;
      break;
    }
    case "reporting":
      summary = manualDone ? "Marked done" : "Not marked done yet";
      break;
  }
  if (manualDone) {
    pct = 100;
    if (stage !== "reporting") summary += " · marked done";
  }
  return { stage, pct, summary };
}

/** Overall SLR progress for the parent: the plain mean of the stages. */
export function overallPct(stages: { pct: number }[]): number {
  if (stages.length === 0) return 0;
  return Math.floor(stages.reduce((a, s) => a + s.pct, 0) / stages.length);
}

export type StatusPhase = "not_started" | "in_progress" | "done";

export function phaseOf(pct: number): StatusPhase {
  if (pct >= 100) return "done";
  if (pct <= 0) return "not_started";
  return "in_progress";
}

/**
 * Whether a progress comment is worth posting: on the first push with
 * any progress, at completion, and otherwise every 10 points, so the
 * activity log stays readable.
 */
export function shouldComment(pct: number, lastCommentPct: number | null): boolean {
  if (lastCommentPct === null) return pct > 0;
  if (pct === lastCommentPct) return false;
  if (pct === 100) return true;
  return Math.abs(pct - lastCommentPct) >= 10;
}

// ----------------------------------------------------------------------
// Schedule
// ----------------------------------------------------------------------

export type ScheduleFlag = "done" | "overdue" | "behind" | "on_track" | "unscheduled";

function dayNumber(iso: string): number {
  // Dates are plain YYYY-MM-DD; compare as UTC days.
  return Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);
}

/**
 * Schedule state of a stage. Overdue: past the due date and not done.
 * Behind: inside the planned window, more than 20 points under the
 * share of the window already elapsed (a linear plan is a rough guide,
 * so the margin is generous).
 */
export function scheduleFlag(
  pct: number,
  start: string | null,
  due: string | null,
  today: string
): ScheduleFlag {
  if (pct >= 100) return "done";
  if (!due) return "unscheduled";
  const t = dayNumber(today);
  const d = dayNumber(due);
  if (t > d) return "overdue";
  if (start) {
    const s = dayNumber(start);
    if (d > s && t > s) {
      const expected = ((t - s) / (d - s)) * 100;
      if (expected - pct > 20) return "behind";
    }
  }
  return "on_track";
}

/** Days until a date (negative when past). */
export function daysUntil(date: string, today: string): number {
  return dayNumber(date) - dayNumber(today);
}

/** "Dec 15" style label, or "Dec 15, 2027" outside the current year. */
export function shortDate(iso: string, today: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
}

// ----------------------------------------------------------------------
// OpenProject payload parsing
// ----------------------------------------------------------------------

type HalLink = { href?: string | null; title?: string | null } | null | undefined;

export type OpWorkPackage = {
  id: number;
  subject?: string;
  startDate?: string | null;
  dueDate?: string | null;
  /** Milestones carry one date instead of start/due. */
  date?: string | null;
  percentageDone?: number | null;
  lockVersion?: number;
  _links?: {
    assignee?: HalLink;
    status?: HalLink;
    parent?: HalLink;
    project?: HalLink;
    type?: HalLink;
    schema?: HalLink;
    children?: { href: string; title?: string }[];
    [k: string]: unknown;
  };
};

/** Trailing numeric id of an API href such as /api/v3/users/12. */
export function idFromHref(href: string | null | undefined): number | null {
  if (!href) return null;
  const m = href.match(/\/(\d+)\/?$/);
  return m ? Number(m[1]) : null;
}

export type PulledSchedule = {
  wp_id: number;
  subject: string | null;
  start: string | null;
  due: string | null;
  assignee_op_id: number | null;
  assignee_name: string | null;
  status_name: string | null;
};

/** The OpenProject-owned fields of a work package, as SimpleSLR stores them. */
export function scheduleOf(wp: OpWorkPackage): PulledSchedule {
  const assignee = wp._links?.assignee;
  const status = wp._links?.status;
  return {
    wp_id: wp.id,
    subject: wp.subject ?? null,
    start: wp.startDate ?? wp.date ?? null,
    due: wp.dueDate ?? wp.date ?? null,
    assignee_op_id: idFromHref(assignee?.href),
    assignee_name: assignee?.href ? (assignee.title ?? null) : null,
    status_name: status?.title ?? null,
  };
}

/**
 * The base URL as stored: scheme and host (plus a sub-path, for
 * instances under one), never a trailing slash or /api/v3.
 */
export function normalizeBaseUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  // Tokens travel in the Authorization header: plain http only for
  // local development instances.
  if (u.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(u.hostname)) {
    return null;
  }
  let path = u.pathname.replace(/\/+$/, "");
  path = path.replace(/\/api\/v3.*$/, "");
  // A pasted work package or project URL: keep only the instance root.
  path = path.replace(/\/(projects|work_packages|wp)\/.*$/, "");
  return `${u.protocol}//${u.host}${path}`;
}

/**
 * A work package id from what the owner pasted: "123", "#123", or a
 * work package URL such as .../work_packages/123/activity.
 */
export function parseWpId(raw: string): number | null {
  const s = raw.trim();
  const m = s.match(/\/(?:work_packages|wp)\/(?:details\/)?(\d+)/) ?? s.match(/^#?(\d+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Status ids for the three phases, guessed from the names OpenProject uses by default. */
export function guessStatusMap(
  statuses: { id: number; name: string; isClosed?: boolean }[]
): Partial<Record<StatusPhase, number>> {
  const find = (re: RegExp) => statuses.find((s) => re.test(s.name))?.id;
  const out: Partial<Record<StatusPhase, number>> = {};
  const ns = find(/^new$/i) ?? find(/^(to do|todo|open|not started)$/i);
  const ip = find(/^in progress$/i) ?? find(/progress|in work|doing/i);
  const dn =
    find(/^(closed|done|completed|finished)$/i) ??
    statuses.find((s) => s.isClosed && !/reject|duplicate|cancel/i.test(s.name))?.id;
  if (ns !== undefined) out.not_started = ns;
  if (ip !== undefined) out.in_progress = ip;
  if (dn !== undefined) out.done = dn;
  return out;
}

/** Progress comment text posted on a stage subtask. */
export function progressComment(p: StageProgress): string {
  const def = stageDef(p.stage);
  return `SimpleSLR progress update for ${def?.label.toLowerCase() ?? p.stage}: ${p.pct}% complete. ${p.summary}.`;
}

// ----------------------------------------------------------------------
// Stored rows (migration 0031)
// ----------------------------------------------------------------------

export type OpLinkRow = {
  project_id: string;
  base_url: string;
  parent_wp_id: number;
  op_project_id: number | null;
  op_project_name: string | null;
  parent_subject: string | null;
  parent_start: string | null;
  parent_due: string | null;
  parent_assignee_op_id: number | null;
  parent_assignee_name: string | null;
  status_map: Partial<Record<StatusPhase, number>>;
  progress_writable: boolean | null;
  token_hint: string | null;
  last_pulled_at: string | null;
  last_pushed_at: string | null;
  last_error: string | null;
};

export type OpStageRow = {
  project_id: string;
  stage: OpStage;
  wp_id: number;
  subject: string | null;
  start_date: string | null;
  due_date: string | null;
  assignee_op_id: number | null;
  assignee_name: string | null;
  op_status_name: string | null;
  manual_done: boolean;
  last_pct: number | null;
  last_status: string | null;
  last_comment_pct: number | null;
  last_summary: string | null;
  synced_at: string | null;
};

export type OpMemberRow = {
  project_id: string;
  user_id: string;
  op_user_id: number;
  op_name: string | null;
  matched_by: "email" | "manual";
};

/** Stages in their canonical order. */
export function sortStages<T extends { stage: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => STAGE_KEYS.indexOf(a.stage as OpStage) - STAGE_KEYS.indexOf(b.stage as OpStage));
}

/**
 * Email matches between SimpleSLR members and OpenProject users, for
 * members not yet paired. Each OpenProject user pairs at most once.
 */
export function emailMatches(
  members: { user_id: string; email: string | null }[],
  people: { id: number; name: string; email: string | null }[],
  alreadyPaired: Set<string>
): { user_id: string; op_user_id: number; op_name: string }[] {
  const byEmail = new Map<string, { id: number; name: string }>();
  for (const p of people) if (p.email) byEmail.set(p.email.toLowerCase(), p);
  const used = new Set<number>();
  const out: { user_id: string; op_user_id: number; op_name: string }[] = [];
  for (const m of members) {
    if (alreadyPaired.has(m.user_id) || !m.email) continue;
    const p = byEmail.get(m.email.toLowerCase());
    if (!p || used.has(p.id)) continue;
    used.add(p.id);
    out.push({ user_id: m.user_id, op_user_id: p.id, op_name: p.name });
  }
  return out;
}
