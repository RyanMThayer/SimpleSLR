import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken } from "@/lib/openproject/crypto";
import { getWorkPackage, opClient } from "@/lib/openproject/api";
import { scheduleOf, type OpLinkRow, type OpMemberRow, type OpStageRow } from "@/lib/openproject/stages";
import { buildCalendar, type IcsEvent } from "@/lib/ics";
import { feedEvents, fromDeadlines, fromOpenProject, type StageDeadlineRow } from "@/lib/schedule";

/**
 * SERVER ONLY. The per-user calendar feed (migration 0039).
 *
 * The link is a secret: 32 random bytes, looked up by SHA-256 hash.
 * The feed route runs with the service role (calendar apps send no
 * session), so everything here filters by the feed owner's current
 * memberships: someone removed from a review stops getting its dates
 * on the next refresh.
 */

export function newFeedToken(): string {
  return randomBytes(32).toString("base64url");
}

export function feedTokenHash(token: string): string {
  return createHash("sha256").update(`simpleslr-calendar:${token}`).digest("hex");
}

export function isFeedToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function feedUrl(origin: string, token: string): string {
  return `${origin}/api/calendar/${token}.ics`;
}

/** OpenProject dates older than this are refreshed before building the feed. */
const STALE_MS = 6 * 60 * 60 * 1000;
const REFRESH_BUDGET_MS = 8_000;

/**
 * Pull the OpenProject-owned fields (dates, assignees) of a linked
 * review whose schedule nobody refreshed lately, the same fields the
 * webhook copies. Best effort: any failure leaves the stored dates.
 */
async function refreshOpenProject(
  admin: SupabaseClient,
  link: OpLinkRow,
  stages: OpStageRow[],
  deadline: number
): Promise<void> {
  const { data: secret } = await admin
    .from("openproject_secrets")
    .select("token_ciphertext")
    .eq("project_id", link.project_id)
    .maybeSingle();
  if (!secret?.token_ciphertext) return;
  const op = opClient(link.base_url, decryptToken(secret.token_ciphertext as string));
  const now = new Date().toISOString();

  const parent = scheduleOf(await getWorkPackage(op, link.parent_wp_id));
  await admin
    .from("openproject_links")
    .update({
      parent_subject: parent.subject,
      parent_start: parent.start,
      parent_due: parent.due,
      parent_assignee_op_id: parent.assignee_op_id,
      parent_assignee_name: parent.assignee_name,
      last_pulled_at: now,
    })
    .eq("project_id", link.project_id);
  Object.assign(link, {
    parent_start: parent.start,
    parent_due: parent.due,
    parent_assignee_op_id: parent.assignee_op_id,
    parent_assignee_name: parent.assignee_name,
  });

  for (const s of stages) {
    if (Date.now() > deadline) return;
    const wp = scheduleOf(await getWorkPackage(op, s.wp_id));
    await admin
      .from("openproject_stages")
      .update({
        subject: wp.subject,
        start_date: wp.start,
        due_date: wp.due,
        assignee_op_id: wp.assignee_op_id,
        assignee_name: wp.assignee_name,
        op_status_name: wp.status_name,
      })
      .eq("project_id", link.project_id)
      .eq("wp_id", s.wp_id);
    Object.assign(s, {
      start_date: wp.start,
      due_date: wp.due,
      assignee_op_id: wp.assignee_op_id,
      assignee_name: wp.assignee_name,
    });
  }
}

/** The whole feed for one user, as iCalendar text. */
export async function buildFeed(admin: SupabaseClient, userId: string, origin: string): Promise<string> {
  const { data: memberships } = await admin.from("project_members").select("project_id").eq("user_id", userId);
  const ids = (memberships ?? []).map((m: { project_id: string }) => m.project_id);
  if (ids.length === 0) return buildCalendar("SimpleSLR deadlines", []);

  const [projects, links, stages, pairs, deadlines] = await Promise.all([
    admin.from("projects").select("id, name").in("id", ids),
    admin.from("openproject_links").select("*").in("project_id", ids),
    admin.from("openproject_stages").select("*").in("project_id", ids),
    admin.from("openproject_members").select("*").in("project_id", ids),
    admin.from("stage_deadlines").select("*").in("project_id", ids),
  ]);
  const linkRows = (links.data as OpLinkRow[] | null) ?? [];
  const stageRows = (stages.data as OpStageRow[] | null) ?? [];
  const pairRows = (pairs.data as OpMemberRow[] | null) ?? [];
  const deadlineRows = (deadlines.data as StageDeadlineRow[] | null) ?? [];

  const deadline = Date.now() + REFRESH_BUDGET_MS;
  for (const link of linkRows) {
    if (Date.now() > deadline) break;
    const fresh = link.last_pulled_at && Date.now() - Date.parse(link.last_pulled_at) < STALE_MS;
    if (fresh) continue;
    await refreshOpenProject(
      admin,
      link,
      stageRows.filter((s) => s.project_id === link.project_id),
      deadline
    ).catch(() => {
      /* OpenProject unreachable: use the dates already stored */
    });
  }

  const events: IcsEvent[] = [];
  for (const p of (projects.data ?? []) as { id: string; name: string }[]) {
    const link = linkRows.find((l) => l.project_id === p.id);
    const schedule = link
      ? fromOpenProject(
          link,
          stageRows.filter((s) => s.project_id === p.id),
          pairRows.filter((x) => x.project_id === p.id)
        )
      : fromDeadlines(deadlineRows.filter((d) => d.project_id === p.id));
    events.push(...feedEvents(p, schedule, userId, origin));
  }
  return buildCalendar("SimpleSLR deadlines", events);
}
