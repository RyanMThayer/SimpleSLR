import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { secretKeyConfigured, verifyWebhookSignature, webhookSecret } from "@/lib/openproject/crypto";
import { scheduleOf, type OpWorkPackage } from "@/lib/openproject/stages";

/**
 * OpenProject webhook receiver: one URL per review
 * (/api/openproject/webhook?project=<review id>), signed with that
 * review's secret (X-OP-Signature: sha1=<HMAC>).
 *
 * It only ever copies OpenProject-owned fields (dates, assignee,
 * subject, status name) of the linked parent or its linked stage
 * subtasks; every other work package in the OpenProject project is
 * ignored. Needs SUPABASE_SERVICE_ROLE_KEY, since no user is signed in;
 * without it, schedules still refresh whenever someone opens the review.
 */
export async function POST(req: Request) {
  const projectId = new URL(req.url).searchParams.get("project") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(projectId) || !secretKeyConfigured()) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-op-signature"), webhookSecret(projectId))) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  let payload: { action?: string; work_package?: OpWorkPackage } | null = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const wp = payload?.work_package;
  if (!payload?.action?.startsWith("work_package:") || !wp || !Number.isSafeInteger(wp.id)) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const admin = createAdminClient();
  if (!admin) {
    // Accept, so OpenProject does not retry; the next page view pulls.
    return NextResponse.json({ ok: true, ignored: true, note: "SUPABASE_SERVICE_ROLE_KEY missing" });
  }

  const s = scheduleOf(wp);
  const now = new Date().toISOString();
  const [{ data: parentRows }, { data: stageRows }] = await Promise.all([
    admin
      .from("openproject_links")
      .update({
        parent_subject: s.subject,
        parent_start: s.start,
        parent_due: s.due,
        parent_assignee_op_id: s.assignee_op_id,
        parent_assignee_name: s.assignee_name,
        last_pulled_at: now,
      })
      .eq("project_id", projectId)
      .eq("parent_wp_id", wp.id)
      .select("project_id"),
    admin
      .from("openproject_stages")
      .update({
        subject: s.subject,
        start_date: s.start,
        due_date: s.due,
        assignee_op_id: s.assignee_op_id,
        assignee_name: s.assignee_name,
        op_status_name: s.status_name,
      })
      .eq("project_id", projectId)
      .eq("wp_id", wp.id)
      .select("stage"),
  ]);
  const matched = (parentRows?.length ?? 0) + (stageRows?.length ?? 0);
  return NextResponse.json({ ok: true, matched });
}
