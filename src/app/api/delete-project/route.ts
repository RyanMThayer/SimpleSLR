import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { purgeProjectFiles } from "@/lib/purgeProjectFiles";

/**
 * Deletes one review (GDPR Art. 17, and what the privacy policy and
 * terms promise owners). The delete runs with the caller's own
 * session, so the projects_delete RLS policy decides: only an owner
 * can do it. The database cascades remove records, decisions, notes,
 * invites, the audit trail and integration links; this route then
 * removes the review's uploaded PDFs from storage.
 */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as {
    projectId?: string;
    confirm?: string;
  } | null;
  const projectId = body?.projectId;
  if (!projectId || typeof projectId !== "string") {
    return NextResponse.json({ error: "Missing review." }, { status: 400 });
  }
  if (body?.confirm !== "DELETE") {
    return NextResponse.json({ error: "Type DELETE to confirm." }, { status: 400 });
  }

  // The PDFs can only be removed with the service role key once the
  // project row is gone, so refuse up front rather than leave them.
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Deleting reviews is not configured on this deployment (SUPABASE_SERVICE_ROLE_KEY is missing). Write to support@simpleslr.de and we will delete it for you.",
      },
      { status: 503 }
    );
  }

  const { data: membership } = await supabase
    .from("project_members")
    .select("role")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membership?.role !== "owner") {
    return NextResponse.json(
      { error: "Only an owner of this review can delete it." },
      { status: 403 }
    );
  }

  const { data: gone, error } = await supabase
    .from("projects")
    .delete()
    .eq("id", projectId)
    .select("id");
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!gone || gone.length === 0) {
    return NextResponse.json(
      { error: "The review could not be deleted." },
      { status: 500 }
    );
  }

  await purgeProjectFiles(admin, projectId);
  return NextResponse.json({ ok: true });
}
