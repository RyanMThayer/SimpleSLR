import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { cacheOpenAccess, MIGRATION_0028_MESSAGE } from "@/lib/openAccessServer";

/**
 * Look up and cache open access status (OpenAlex, by DOI) for a
 * project's records. Body: { projectId, refresh?: boolean }.
 * Checks at most BATCH records per call and reports how many are left,
 * so the client loops without hitting the function time limit. When
 * OpenAlex still rate limits after retries, the rest stay unchecked and
 * the response reports them as deferred, so the client stops for now.
 */
export const maxDuration = 60;
const BATCH = 200;

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const projectId: unknown = body?.projectId;
  const refresh = body?.refresh === true;
  // With refresh, the client passes the time it started, so records
  // already refreshed in this run are not fetched again.
  const since: unknown = body?.since;
  const sinceIso =
    typeof since === "string" && !Number.isNaN(Date.parse(since))
      ? new Date(since).toISOString()
      : null;
  if (
    typeof projectId !== "string" ||
    (since != null && !sinceIso) ||
    (refresh && !sinceIso)
  ) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  // Active records only (RLS: members only). Unchecked first.
  let q = supabase
    .from("records")
    .select("id, doi", { count: "exact" })
    .eq("project_id", projectId)
    .eq("status", "active");
  if (refresh && sinceIso) {
    q = q.or(`oa_checked_at.is.null,oa_checked_at.lt.${sinceIso}`);
  } else if (!refresh) {
    q = q.is("oa_checked_at", null);
  }
  const { data, error, count } = await q.order("id").limit(BATCH);
  if (error) {
    return NextResponse.json(
      {
        error: /oa_checked_at|column|schema cache/i.test(error.message)
          ? MIGRATION_0028_MESSAGE
          : error.message,
      },
      { status: 400 }
    );
  }
  const recs = (data ?? []) as { id: string; doi: string | null }[];
  let deferred = 0;
  try {
    ({ deferred } = await cacheOpenAccess(supabase, recs));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Open access lookup failed." },
      { status: 502 }
    );
  }
  return NextResponse.json({
    checked: recs.length - deferred,
    deferred,
    remaining: Math.max(0, (count ?? recs.length) - recs.length + deferred),
  });
}
