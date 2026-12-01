import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getWorkPackage, listChildren, listProjectPeople, listStatuses, opClient, progressWritable } from "@/lib/openproject/api";
import { encryptToken, secretKeyConfigured, tokenHint, webhookSecret } from "@/lib/openproject/crypto";
import {
  STAGE_KEYS,
  emailMatches,
  guessStatusMap,
  idFromHref,
  normalizeBaseUrl,
  parseWpId,
  scheduleOf,
  type OpStage,
  type StatusPhase,
} from "@/lib/openproject/stages";
import { STATUS_BASED_MESSAGE, applyStageChoices, clientFor, loadLink, syncProject, type StageChoice } from "@/lib/openproject/sync";

/**
 * OpenProject integration API. One route, several actions:
 *   info, sync                      any project member
 *   connect, options, stages,
 *   automatch, disconnect           project owners
 * Every OpenProject call happens here on the server; the browser never
 * holds the API token.
 */

type Body = {
  action?: string;
  projectId?: string;
  baseUrl?: string;
  token?: string;
  parent?: string;
  force?: boolean;
  choices?: { stage?: string; mode?: string; wpId?: number }[];
  statusMap?: Partial<Record<StatusPhase, number | null>>;
};

const MISSING_TABLES =
  "The OpenProject integration needs database migration 0031_openproject.sql. Run it in the Supabase SQL Editor first.";

function errMsg(e: unknown): string {
  if (e instanceof Error) {
    if (/openproject_\w+.*(does not exist|schema cache)|function public\.openproject/i.test(e.message)) return MISSING_TABLES;
    return e.message;
  }
  return String(e);
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = ((await req.json().catch(() => null)) ?? {}) as Body;
  const projectId = body.projectId;
  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const { data: me } = await supabase
    .from("project_members")
    .select("role")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!me) return NextResponse.json({ error: "Not a member of this review." }, { status: 403 });
  const owner = me.role === "owner";
  const ownerOnly = () =>
    NextResponse.json({ error: "Only a project owner can change the OpenProject connection." });

  const configured = secretKeyConfigured();
  if (!configured && body.action !== "info") {
    return NextResponse.json({
      error:
        "OpenProject is not set up on this deployment yet: add OPENPROJECT_SECRET_KEY (a long random string) to the Vercel environment variables and redeploy.",
    });
  }

  try {
    switch (body.action) {
      case "info": {
        const origin = new URL(req.url).origin;
        return NextResponse.json({
          configured,
          webhookReady: configured && createAdminClient() !== null,
          ...(owner && configured
            ? {
                webhook: {
                  url: `${origin}/api/openproject/webhook?project=${projectId}`,
                  secret: webhookSecret(projectId),
                },
              }
            : {}),
        });
      }

      case "sync": {
        const res = await syncProject(supabase, projectId, { force: body.force === true });
        return NextResponse.json(res);
      }

      case "connect": {
        if (!owner) return ownerOnly();
        const baseUrl = normalizeBaseUrl(body.baseUrl ?? "");
        if (!baseUrl) {
          return NextResponse.json({ error: "Enter your OpenProject address, for example https://yourteam.openproject.com." });
        }
        const parentId = parseWpId(body.parent ?? "");
        if (!parentId) {
          return NextResponse.json({ error: "Enter the SLR work package's ID (the number in its URL)." });
        }
        const { link } = await loadLink(supabase, projectId);
        const newToken = body.token?.trim();
        let op;
        if (newToken) {
          op = opClient(baseUrl, newToken);
        } else if (link && link.base_url === baseUrl) {
          // The stored token is only ever sent to the address it was
          // saved for; a new address needs the token pasted again.
          op = await clientFor(supabase, projectId, baseUrl);
        } else {
          return NextResponse.json({
            error: link
              ? "The OpenProject address changed, so paste the API token again."
              : "Paste the API token of the OpenProject sync user.",
          });
        }

        const parent = await getWorkPackage(op, parentId);
        const opProjectId = idFromHref(parent._links?.project?.href);
        const writable = await progressWritable(op, parent);
        const sched = scheduleOf(parent);
        const sameTarget = link && link.base_url === baseUrl && link.parent_wp_id === parentId;
        const row = {
          project_id: projectId,
          base_url: baseUrl,
          parent_wp_id: parentId,
          op_project_id: opProjectId,
          op_project_name: parent._links?.project?.title ?? null,
          parent_subject: sched.subject,
          parent_start: sched.start,
          parent_due: sched.due,
          parent_assignee_op_id: sched.assignee_op_id,
          parent_assignee_name: sched.assignee_name,
          progress_writable: writable,
          last_pulled_at: new Date().toISOString(),
          last_error: null,
          ...(newToken ? { token_hint: tokenHint(newToken) } : {}),
          ...(link ? {} : { created_by: user.id }),
        };
        const { error: upErr } = link
          ? await supabase.from("openproject_links").update(row).eq("project_id", projectId)
          : await supabase.from("openproject_links").insert(row);
        if (upErr) throw new Error(upErr.message);
        if (newToken) {
          const { error: tErr } = await supabase.rpc("openproject_set_token", {
            p_project: projectId,
            p_ciphertext: encryptToken(newToken),
          });
          if (tErr) throw new Error(tErr.message);
        }
        if (link && !sameTarget) {
          // A different SLR task: the old stage links and people no
          // longer apply.
          await supabase.from("openproject_stages").delete().eq("project_id", projectId);
          if (link.base_url !== baseUrl) {
            await supabase.from("openproject_members").delete().eq("project_id", projectId);
          }
        }
        return NextResponse.json({
          ok: true,
          parent: { id: parentId, subject: sched.subject, project: row.op_project_name, due: sched.due },
          warning: writable === false ? STATUS_BASED_MESSAGE : null,
        });
      }

      case "options": {
        if (!owner) return ownerOnly();
        const { link } = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ error: "Connect OpenProject first." });
        const op = await clientFor(supabase, projectId, link.base_url);
        const [children, statuses, people] = await Promise.all([
          listChildren(op, link.parent_wp_id),
          listStatuses(op).catch(() => []),
          link.op_project_id ? listProjectPeople(op, link.op_project_id).catch(() => []) : Promise.resolve([]),
        ]);
        return NextResponse.json({
          children,
          statuses,
          guessedStatusMap: guessStatusMap(statuses),
          people: people.map((p) => ({ id: p.id, name: p.name, hasEmail: p.email !== null })),
        });
      }

      case "stages": {
        if (!owner) return ownerOnly();
        const { link } = await loadLink(supabase, projectId);
        if (!link) return NextResponse.json({ error: "Connect OpenProject first." });
        const choices: StageChoice[] = [];
        for (const c of body.choices ?? []) {
          if (!c.stage || !STAGE_KEYS.includes(c.stage as OpStage)) continue;
          const stage = c.stage as OpStage;
          if (c.mode === "create") choices.push({ stage, mode: "create" });
          else if (c.mode === "off") choices.push({ stage, mode: "off" });
          else if (c.mode === "match" && Number.isSafeInteger(c.wpId)) choices.push({ stage, mode: "match", wpId: c.wpId! });
        }
        // Appraisal is only tracked while the review uses it.
        const { data: proj } = await supabase.from("projects").select("appraisal_enabled").eq("id", projectId).maybeSingle();
        const filtered = choices.map((c) =>
          c.stage === "appraisal" && proj?.appraisal_enabled !== true ? ({ stage: c.stage, mode: "off" } as StageChoice) : c
        );
        const op = await clientFor(supabase, projectId, link.base_url);
        const children = new Set((await listChildren(op, link.parent_wp_id)).map((c) => c.id));
        const res = await applyStageChoices(supabase, projectId, filtered, children);
        if (body.statusMap) {
          const map: Partial<Record<StatusPhase, number>> = {};
          for (const k of ["not_started", "in_progress", "done"] as StatusPhase[]) {
            const v = body.statusMap[k];
            if (typeof v === "number" && Number.isSafeInteger(v)) map[k] = v;
          }
          await supabase.from("openproject_links").update({ status_map: map }).eq("project_id", projectId);
        }
        const sync = await syncProject(supabase, projectId, { force: true });
        return NextResponse.json({ ok: true, created: res.created, warnings: [...res.warnings, ...sync.warnings], syncError: sync.error });
      }

      case "automatch": {
        if (!owner) return ownerOnly();
        const { link } = await loadLink(supabase, projectId);
        if (!link?.op_project_id) return NextResponse.json({ error: "Connect OpenProject first." });
        const op = await clientFor(supabase, projectId, link.base_url);
        const people = await listProjectPeople(op, link.op_project_id);
        const [{ data: mem }, { data: paired }] = await Promise.all([
          supabase.from("project_members").select("user_id, profiles(email)").eq("project_id", projectId),
          supabase.from("openproject_members").select("user_id, op_user_id").eq("project_id", projectId),
        ]);
        const members = ((mem ?? []) as unknown as { user_id: string; profiles: { email: string | null } | null }[]).map((m) => ({
          user_id: m.user_id,
          email: m.profiles?.email ?? null,
        }));
        const pairedRows = (paired ?? []) as { user_id: string; op_user_id: number }[];
        const takenOp = new Set(pairedRows.map((p) => p.op_user_id));
        const matches = emailMatches(
          members,
          people.filter((p) => !takenOp.has(p.id)),
          new Set(pairedRows.map((p) => p.user_id))
        );
        if (matches.length > 0) {
          const { error } = await supabase.from("openproject_members").insert(
            matches.map((m) => ({ project_id: projectId, ...m, matched_by: "email" }))
          );
          if (error) throw new Error(error.message);
        }
        const withEmail = people.filter((p) => p.email).length;
        return NextResponse.json({
          ok: true,
          matched: matches.length,
          note:
            people.length > 0 && withEmail === 0
              ? "OpenProject did not share anyone's email address with the sync user, so nobody could be matched automatically. Pair people by hand below, or give the sync user's role permission to view users' email addresses."
              : null,
        });
      }

      case "disconnect": {
        if (!owner) return ownerOnly();
        const { error } = await supabase.rpc("openproject_disconnect", { p_project: projectId });
        if (error) throw new Error(error.message);
        return NextResponse.json({ ok: true });
      }

      default:
        return NextResponse.json({ error: "unknown action" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: errMsg(e) });
  }
}
