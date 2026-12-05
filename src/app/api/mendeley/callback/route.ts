import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { encryptToken, verifySigned } from "@/lib/openproject/crypto";
import { appConfig, exchangeCode, mendeleyClient, myProfile } from "@/lib/mendeley/api";

/**
 * GET /api/mendeley/callback: Mendeley sends the owner back here after
 * sign-in. Checks the signed state, swaps the code for tokens, stores
 * them encrypted and links the owner's personal library (they can pick
 * a private group instead in Project settings).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const signed = verifySigned(url.searchParams.get("state") ?? "");
  const [projectId, stateUser, exp] = (signed ?? "").split(".");
  const valid = /^[0-9a-f-]{36}$/i.test(projectId ?? "") && Number(exp) > Date.now();
  const back = (msg: string) =>
    NextResponse.redirect(
      new URL(
        valid ? `/projects/${projectId}/settings?mendeley=${msg}#integrations` : "/dashboard",
        url.origin
      )
    );
  if (!valid) return back("expired");
  const code = url.searchParams.get("code");
  if (!code) return back("cancelled");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.id !== stateUser) return back("expired");
  const cfg = appConfig(url.origin);
  if (!cfg) return back("setup");

  try {
    const t = await exchangeCode(code, cfg);
    if (!t.refresh) return back("failed");
    const profile = await myProfile(mendeleyClient(t.access, null)).catch(() => null);
    const { data: existing } = await supabase
      .from("mendeley_links")
      .select("project_id")
      .eq("project_id", projectId)
      .maybeSingle();
    const row = {
      project_id: projectId,
      account_name: profile?.display_name ?? null,
      last_error: null,
      last_pull_error: null,
    };
    const { error: linkErr } = existing
      ? await supabase.from("mendeley_links").update(row).eq("project_id", projectId)
      : await supabase
          .from("mendeley_links")
          .insert({ ...row, library_type: "user", group_id: null, library_name: "My Library", created_by: user.id });
    if (linkErr) return back(/mendeley_/.test(linkErr.message) ? "migration" : "failed");
    const { error: tokErr } = await supabase.rpc("mendeley_set_tokens", {
      p_project: projectId,
      p_refresh: encryptToken(t.refresh),
      p_access: encryptToken(t.access),
      p_expires: t.expiresAt,
    });
    if (tokErr) return back("failed");
    return back("connected");
  } catch {
    return back("failed");
  }
}
