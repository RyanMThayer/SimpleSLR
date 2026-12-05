import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { secretKeyConfigured, signValue } from "@/lib/openproject/crypto";
import { appConfig, authorizeUrl } from "@/lib/mendeley/api";

/**
 * GET /api/mendeley/connect?project=<id>: a project owner starts
 * "Connect Mendeley". Sends them to Mendeley's sign-in with a signed
 * state (review, user, expiry) that the callback checks.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const projectId = url.searchParams.get("project") ?? "";
  const back = (msg?: string) =>
    NextResponse.redirect(
      new URL(
        /^[0-9a-f-]{36}$/i.test(projectId)
          ? `/projects/${projectId}/settings${msg ? `?mendeley=${encodeURIComponent(msg)}` : ""}#integrations`
          : "/dashboard",
        url.origin
      )
    );
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return back();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", url.origin));
  const { data: me } = await supabase
    .from("project_members")
    .select("role")
    .eq("project_id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (me?.role !== "owner") return back("owner");
  // A review links to Zotero or Mendeley, not both.
  const { data: zotero } = await supabase.from("zotero_links").select("project_id").eq("project_id", projectId).maybeSingle();
  if (zotero) return back("zotero");

  const cfg = appConfig(url.origin);
  if (!cfg || !secretKeyConfigured()) return back("setup");

  const exp = Date.now() + 15 * 60 * 1000;
  const state = signValue(`${projectId}.${user.id}.${exp}`);
  return NextResponse.redirect(authorizeUrl(cfg, state));
}
