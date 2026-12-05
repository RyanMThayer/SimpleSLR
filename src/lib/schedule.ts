/**
 * A review's schedule from either source, in one shape: OpenProject for
 * linked reviews (its dates and assignees win), otherwise the simple
 * stage due dates set in Project settings (migration 0039). Pure, so
 * the Schedule card, the settings editor and the calendar feed agree.
 */

import { STAGES, stageDef, type OpLinkRow, type OpMemberRow, type OpStage, type OpStageRow } from "./openproject/stages";
import type { IcsEvent } from "./ics";

/** 'review' is the overall deadline; the rest are the review's stages. */
export type ScheduleStage = OpStage | "review";

export type StageDeadlineRow = {
  project_id: string;
  stage: ScheduleStage;
  due_date: string;
  assignee: string | null;
};

export type ScheduleItem = {
  stage: ScheduleStage;
  start: string | null;
  due: string | null;
  /** SimpleSLR user the stage is assigned to, when known. */
  assigneeUserId: string | null;
  /** Name from OpenProject when the person is not mapped to a member. */
  assigneeName: string | null;
  /** Progress, when known (OpenProject-linked reviews keep it). */
  pct: number | null;
};

export type ReviewSchedule = {
  source: "openproject" | "simpleslr";
  items: ScheduleItem[];
};

/** Stages in pipeline order, with the overall deadline first. */
export const SCHEDULE_STAGES: ScheduleStage[] = ["review", ...STAGES.map((s) => s.key)];

export function scheduleLabel(stage: ScheduleStage): string {
  return stage === "review" ? "Review deadline" : (stageDef(stage)?.label ?? stage);
}

export function fromOpenProject(link: OpLinkRow, stages: OpStageRow[], pairs: OpMemberRow[]): ReviewSchedule {
  const userOf = (opId: number | null) => (opId === null ? null : (pairs.find((p) => p.op_user_id === opId)?.user_id ?? null));
  const items: ScheduleItem[] = [
    {
      stage: "review",
      start: link.parent_start,
      due: link.parent_due,
      assigneeUserId: userOf(link.parent_assignee_op_id),
      assigneeName: link.parent_assignee_name,
      pct: null,
    },
  ];
  const order = SCHEDULE_STAGES;
  for (const s of [...stages].sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage))) {
    items.push({
      stage: s.stage,
      start: s.start_date,
      due: s.due_date,
      assigneeUserId: userOf(s.assignee_op_id),
      assigneeName: s.assignee_name,
      pct: s.last_pct,
    });
  }
  return { source: "openproject", items };
}

export function fromDeadlines(rows: StageDeadlineRow[]): ReviewSchedule {
  const order = SCHEDULE_STAGES;
  return {
    source: "simpleslr",
    items: [...rows]
      .sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage))
      .map((r) => ({
        stage: r.stage,
        start: null,
        due: r.due_date,
        assigneeUserId: r.assignee,
        assigneeName: null,
        pct: null,
      })),
  };
}

/**
 * Calendar events for one person and one review: the review deadline,
 * and each stage due date assigned to them or to nobody. Stages
 * assigned to someone else stay out of their calendar. Only the review
 * title, the stage and the progress go in: no names, papers or emails.
 */
export function feedEvents(
  review: { id: string; name: string },
  schedule: ReviewSchedule,
  userId: string,
  siteUrl: string
): IcsEvent[] {
  const out: IcsEvent[] = [];
  const url = `${siteUrl}/projects/${review.id}`;
  for (const it of schedule.items) {
    if (!it.due) continue;
    if (it.stage !== "review" && it.assigneeUserId !== null && it.assigneeUserId !== userId) continue;
    // A stage assigned in OpenProject to someone not mapped to a member
    // is someone else's.
    if (it.stage !== "review" && it.assigneeUserId === null && it.assigneeName) continue;
    const label = it.stage === "review" ? "Review deadline" : `${scheduleLabel(it.stage)} due`;
    const bits = [];
    if (it.stage !== "review") bits.push(it.assigneeUserId === userId ? "Assigned to you." : "Not assigned to anyone.");
    if (it.pct !== null) bits.push(`${it.pct}% complete when last synced.`);
    bits.push(`Open the review: ${url}`);
    out.push({
      uid: `${review.id}-${it.stage}@simpleslr.de`,
      date: it.due,
      summary: `${label}: ${review.name}`,
      description: bits.join("\n"),
      url,
    });
  }
  return out;
}
