import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { purgeProjectFiles } from "@/lib/purgeProjectFiles";

/**
 * Account deletion (GDPR Art. 17). The SQL function does the data
 * work (delete solo reviews, leave team reviews, anonymize the
 * profile into a tombstone, refuse while the caller is a team's only
 * owner); this route then removes the uploaded PDFs of the deleted
 * reviews and the caller's feedback screenshots from storage, and
 * deletes the auth user so sign in ends.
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
    confirm?: string;
  } | null;
  if (body?.confirm !== "DELETE") {
    return NextResponse.json({ error: "Type DELETE to confirm." });
  }

  // Without the service role key the auth user cannot be removed, so
  // refuse up front rather than half deleting.
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({
      error:
        "Account deletion is not configured on this deployment (SUPABASE_SERVICE_ROLE_KEY is missing). Write to support@simpleslr.de and we will delete your account manually.",
    });
  }

  // Screenshots of the caller's feedback live in storage; the SQL
  // function deletes the rows, so read their paths first.
  const { data: shots } = await admin
    .from("feedback")
    .select("screenshot_path")
    .eq("user_id", user.id)
    .not("screenshot_path", "is", null);

  const { data: deleted, error } = await supabase.rpc("delete_own_account");
  if (error) {
    return NextResponse.json({
      error:
        error.message.includes("Could not find the function") ||
        error.message.includes("does not exist")
          ? "Account deletion needs migration 0023_account_deletion.sql; run it in the Supabase SQL Editor first."
          : error.message,
    });
  }

  // Remove the uploaded PDFs of fully deleted reviews. Best effort:
  // an orphaned file in a deleted project's folder is unreachable
  // (the RLS policies key on project membership), so a failure here
  // must not block the deletion itself.
  for (const projectId of (deleted ?? []) as string[]) {
    await purgeProjectFiles(admin, projectId);
  }

  const shotPaths = (shots ?? [])
    .map((s) => s.screenshot_path as string | null)
    .filter((p): p is string => Boolean(p));
  if (shotPaths.length > 0) {
    try {
      await admin.storage.from("feedback").remove(shotPaths);
    } catch {
      // Best effort only, like the PDFs above.
    }
  }

  const { error: authErr } = await admin.auth.admin.deleteUser(user.id);
  if (authErr) {
    return NextResponse.json({
      error: `Your data was removed, but the sign in account could not be deleted (${authErr.message}). Write to support@simpleslr.de and we will finish it.`,
    });
  }

  await supabase.auth.signOut();
  return NextResponse.json({ ok: true });
}
