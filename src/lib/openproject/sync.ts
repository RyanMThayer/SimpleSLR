import type { SupabaseClient } from "@supabase/supabase-js";
import {
  OpError,
  addComment,
  createChild,
  getWorkPackage,
  opClient,
  patchProgress,
  pickTaskType,
  progressWritable,
  type OpClient,
} from "./api";
import { decryptToken } from "./crypto";
import { gatherCounts } from "./progress";
import {
  overallPct,
  phaseOf,
  progressComment,
  scheduleOf,
  shouldComment,
  stageDef,
  stageProgress,
  type OpLinkRow,
  type OpStage,
  type OpStageRow,
  type OpWorkPackage,
  type PulledSchedule,
  type StageProgress,
  type StatusPhase,
} from "./stages";

/**
 * SERVER ONLY. Pull (OpenProject -> SimpleSLR: dates, assignees,
 * deadline) and push (SimpleSLR -> OpenProject: % complete, status,
 * progress comments). Runs with the signed-in member's Supabase
 * session, so RLS and the SECURITY DEFINER helpers of migration 0031
 * decide what may be read and written.
 */

export const STATUS_BASED_MESSAGE =
  "OpenProject is in status-based progress mode, so % complete cannot be set from outside. SimpleSLR still updates statuses and posts progress comments. To sync % complete, an OpenProject admin can switch Administration > Work packages > Progress tracking to work-based mode.";

/** How long a sync result stays fresh before the next automatic one. */
const THROTTLE_MS = 10 * 60 * 1000;

export async function loadLink(supabase: SupabaseClient, projectId: string) {
  const [link, stages] = await Promise.all([
    supabase.from("openproject_links").select("*").eq("project_id", projectId).maybeSingle(),
    supabase.from("openproject_stages").select("*").eq("project_id", projectId),
  ]);
  return {
    link: (link.data as OpLinkRow | null) ?? null,
    stages: (stages.data as OpStageRow[] | null) ?? [],
    missingTables: Boolean(link.error && /does not exist|schema cache/i.test(link.error.message)),
  };
}

export async function clientFor(
  supabase: SupabaseClient,
  projectId: string,
  baseUrl: string
): Promise<OpClient> {
  const { data, error } = await supabase.rpc("openproject_token", { p_project: projectId });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("No OpenProject token is saved for this review. A project owner can add one in Project settings.");
  return opClient(baseUrl, decryptToken(data as string));
}

export type SyncResult = {
  ok: boolean;
  skipped?: boolean;
  pushed: number;
  comments: number;
  warnings: string[];
  error?: string;
};

function isReadOnlyError(e: unknown): boolean {
  return (
    e instanceof OpError &&
    e.status === 422 &&
    (/ReadOnly|PropertyIsReadOnly/i.test(e.identifier ?? "") || /percent|% complete|read.?only/i.test(e.message))
  );
}

/**
 * Writes the SimpleSLR-owned fields of one work package. The status
 * only changes when the phase changes (not started, in progress,
 * done), so a status someone sets by hand in between, such as
 * "On hold", stays until the stage really moves on.
 */
async function pushOne(
  op: OpClient,
  wp: OpWorkPackage,
  pct: number,
  lastPhase: string | null,
  statusMap: Partial<Record<StatusPhase, number>>,
  writable: { value: boolean | null },
  warnings: string[]
): Promise<boolean> {
  const phase = phaseOf(pct);
  const fields: { percentageDone?: number; statusId?: number } = {};
  if (writable.value !== false && (wp.percentageDone ?? 0) !== pct) {
    fields.percentageDone = pct;
  }
  const wantStatus = statusMap[phase];
  const currentStatus = Number(wp._links?.status?.href?.match(/(\d+)$/)?.[1] ?? NaN);
  if (wantStatus !== undefined && phase !== lastPhase && currentStatus !== wantStatus) {
    fields.statusId = wantStatus;
  }
  if (fields.percentageDone === undefined && fields.statusId === undefined) return false;
  try {
    await patchProgress(op, wp, fields);
    return true;
  } catch (e) {
    if (fields.percentageDone !== undefined && isReadOnlyError(e)) {
      writable.value = false;
      if (fields.statusId === undefined) return false;
      try {
        await patchProgress(op, wp, { statusId: fields.statusId });
        return true;
      } catch (e2) {
        warnings.push(`#${wp.id}: ${e2 instanceof Error ? e2.message : String(e2)}`);
        return false;
      }
    }
    if (fields.statusId !== undefined && e instanceof OpError && e.status === 422) {
      // The workflow may not allow that status change for the token's
      // role; keep % complete and say so.
      warnings.push(`#${wp.id}: status not changed (${e.message.replace(/^OpenProject: /, "")})`);
      if (fields.percentageDone !== undefined) {
        try {
          await patchProgress(op, wp, { percentageDone: fields.percentageDone });
          return true;
        } catch (e3) {
          if (isReadOnlyError(e3)) writable.value = false;
          else warnings.push(`#${wp.id}: ${e3 instanceof Error ? e3.message : String(e3)}`);
        }
      }
      return false;
    }
    warnings.push(`#${wp.id}: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

/**
 * Whether any stage's progress differs from what the last push sent
 * (or a stage was never pushed), so the throttle must not hold it back.
 */
export function progressChanged(
  stored: Pick<OpStageRow, "stage" | "last_pct">[],
  current: StageProgress[]
): boolean {
  return stored.some((s) => {
    const p = current.find((x) => x.stage === s.stage);
    return p !== undefined && s.last_pct !== p.pct;
  });
}

/** Full sync for one review: pull the schedule, then push progress. */
export async function syncProject(
  supabase: SupabaseClient,
  projectId: string,
  opts: { force?: boolean } = {}
): Promise<SyncResult> {
  const { link, stages } = await loadLink(supabase, projectId);
  if (!link) return { ok: false, pushed: 0, comments: 0, warnings: [], error: "This review is not linked to OpenProject." };

  // Progress from the review's own counts, under the project's current
  // settings (independent screening quotas, appraisal, snowball rule).
  // Worked out before the throttle so a change in progress, from
  // screening or from a settings change such as turning independent
  // screening off again, always reaches OpenProject.
  const { data: project } = await supabase
    .from("projects")
    // "*" so the snowballing rule columns (0035) are optional.
    .select("*")
    .eq("id", projectId)
    .maybeSingle();
  const counts = await gatherCounts(supabase, project ?? { id: projectId });
  const progresses = stages.map((s) => stageProgress(s.stage, counts, s.manual_done));

  if (
    !opts.force &&
    link.last_pushed_at &&
    Date.now() - Date.parse(link.last_pushed_at) < THROTTLE_MS &&
    !progressChanged(stages, progresses)
  ) {
    return { ok: true, skipped: true, pushed: 0, comments: 0, warnings: [] };
  }

  const warnings: string[] = [];
  let op: OpClient;
  try {
    op = await clientFor(supabase, projectId, link.base_url);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase.rpc("openproject_record_push", { p_project: projectId, p_stages: [], p_error: msg, p_progress_writable: null });
    return { ok: false, pushed: 0, comments: 0, warnings, error: msg };
  }

  // ---- Pull: the parent and each stage subtask.
  let parent: OpWorkPackage;
  try {
    parent = await getWorkPackage(op, link.parent_wp_id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase.rpc("openproject_record_push", { p_project: projectId, p_stages: [], p_error: msg, p_progress_writable: null });
    return { ok: false, pushed: 0, comments: 0, warnings, error: msg };
  }
  const fetched = new Map<OpStage, OpWorkPackage>();
  await Promise.all(
    stages.map(async (s) => {
      try {
        fetched.set(s.stage, await getWorkPackage(op, s.wp_id));
      } catch (e) {
        warnings.push(
          e instanceof OpError && e.status === 404
            ? `The ${stageDef(s.stage)?.label.toLowerCase() ?? s.stage} subtask (#${s.wp_id}) was deleted or is hidden from the token's user. Pick another one in Project settings.`
            : `#${s.wp_id}: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    })
  );
  const ps = scheduleOf(parent);
  await supabase.rpc("openproject_record_pull", {
    p_project: projectId,
    p_parent: {
      subject: ps.subject,
      start: ps.start,
      due: ps.due,
      assignee_op_id: ps.assignee_op_id,
      assignee_name: ps.assignee_name,
    },
    p_stages: [...fetched.values()].map(scheduleOf),
  });

  // ---- Push: the progress worked out above.
  const writable = { value: link.progress_writable };
  if (writable.value === null) writable.value = await progressWritable(op, parent);

  let pushed = 0;
  let comments = 0;
  const records: { stage: string; pct: number; status: string; comment_pct: number | null; summary: string }[] = [];
  for (const s of stages) {
    const p = progresses.find((x) => x.stage === s.stage)!;
    const wp = fetched.get(s.stage);
    let commentPct: number | null = null;
    if (wp) {
      if (await pushOne(op, wp, p.pct, s.last_status, link.status_map ?? {}, writable, warnings)) pushed++;
      if (shouldComment(p.pct, s.last_comment_pct)) {
        try {
          await addComment(op, wp.id, progressComment(p));
          commentPct = p.pct;
          comments++;
        } catch (e) {
          warnings.push(`#${wp.id}: comment not posted (${e instanceof Error ? e.message : String(e)})`);
        }
      }
    }
    records.push({ stage: s.stage, pct: p.pct, status: phaseOf(p.pct), comment_pct: commentPct, summary: p.summary });
  }
  // The parent carries the overall SLR progress. Its status is left to
  // the PM: the SLR line often has its own workflow in the wider plan.
  if (stages.length > 0) {
    const overall = overallPct(progresses);
    if (await pushOne(op, parent, overall, null, {}, writable, warnings)) pushed++;
  }

  if (writable.value === false && !warnings.includes(STATUS_BASED_MESSAGE)) {
    warnings.unshift(STATUS_BASED_MESSAGE);
  }
  const error = warnings.length > 0 ? warnings.join("\n") : null;
  await supabase.rpc("openproject_record_push", {
    p_project: projectId,
    p_stages: records,
    p_error: error,
    p_progress_writable: writable.value,
  });
  return { ok: true, pushed, comments, warnings };
}

export type StageChoice =
  | { stage: OpStage; mode: "create" }
  | { stage: OpStage; mode: "match"; wpId: number }
  | { stage: OpStage; mode: "off" };

/**
 * Owner: decide which stages are tracked, creating subtasks under the
 * parent where asked. Turning a stage off only forgets the link; the
 * work package stays in OpenProject.
 */
export async function applyStageChoices(
  supabase: SupabaseClient,
  projectId: string,
  choices: StageChoice[],
  allowedChildren: Set<number>
): Promise<{ created: number; warnings: string[] }> {
  const { link, stages } = await loadLink(supabase, projectId);
  if (!link) throw new Error("Connect OpenProject first.");
  const op = await clientFor(supabase, projectId, link.base_url);
  const warnings: string[] = [];
  let created = 0;
  let typeHref: string | null | undefined;
  // One subtask per stage: a work package already claimed by a stage
  // that stays linked cannot be matched to a second one.
  const claimed = new Map<number, OpStage>();
  for (const s of stages) {
    const c = choices.find((x) => x.stage === s.stage);
    if (!c || c.mode === "create") claimed.set(s.wp_id, s.stage);
  }
  for (const c of choices) if (c.mode === "match" && !claimed.has(c.wpId)) claimed.set(c.wpId, c.stage);

  for (const c of choices) {
    const existing = stages.find((s) => s.stage === c.stage);
    if (c.mode === "off") {
      if (existing) {
        await supabase.from("openproject_stages").delete().eq("project_id", projectId).eq("stage", c.stage);
      }
      continue;
    }
    let wpId: number;
    let subject: string;
    if (c.mode === "match") {
      // Scope guard: only direct children of the linked parent.
      if (!allowedChildren.has(c.wpId)) {
        warnings.push(`#${c.wpId} is not a subtask of #${link.parent_wp_id}; skipped.`);
        continue;
      }
      if (existing?.wp_id === c.wpId) continue;
      if (claimed.get(c.wpId) !== c.stage) {
        warnings.push(`#${c.wpId} is already used for another stage; ${stageDef(c.stage)?.label ?? c.stage} was left as it was.`);
        continue;
      }
      const wp = await getWorkPackage(op, c.wpId);
      wpId = wp.id;
      subject = wp.subject ?? "";
    } else {
      if (existing) continue;
      if (!link.op_project_id) throw new Error("The parent work package's project is unknown; reconnect OpenProject.");
      if (typeHref === undefined) {
        typeHref = (await pickTaskType(op, link.op_project_id).catch(() => null))?.href ?? null;
      }
      const def = stageDef(c.stage)!;
      const wp = await createChild(op, {
        opProjectId: link.op_project_id,
        parentId: link.parent_wp_id,
        subject: def.subject,
        typeHref,
        description:
          "Created by SimpleSLR for this literature review stage. Set the dates and the assignee here as usual; SimpleSLR keeps % complete and the status up to date from the review and posts short progress comments.",
      });
      wpId = wp.id;
      subject = wp.subject ?? def.subject;
      created++;
    }
    const row = { project_id: projectId, stage: c.stage, wp_id: wpId, subject };
    const { error } = existing
      ? await supabase
          .from("openproject_stages")
          .update({ wp_id: wpId, subject, last_pct: null, last_status: null, last_comment_pct: null })
          .eq("project_id", projectId)
          .eq("stage", c.stage)
      : await supabase.from("openproject_stages").insert(row);
    if (error) warnings.push(error.message);
  }
  return { created, warnings };
}

export type { PulledSchedule };
