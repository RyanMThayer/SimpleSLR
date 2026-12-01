import type { SupabaseClient } from "@supabase/supabase-js";
import {
  bareDoi,
  lookupOpenAccess,
  notFoundFields,
  type OaFields,
} from "@/lib/openAccess";

/**
 * Server side: look up and cache open access status for records that
 * have not been checked (or all of them with refresh). Writes go
 * through the caller's Supabase client, so RLS limits them to the
 * member's own projects. Records without a usable DOI are marked
 * checked with status null, which reads as "unknown".
 *
 * Returns record id -> fresh fields for every record it wrote.
 */
export async function cacheOpenAccess(
  supabase: SupabaseClient,
  recs: { id: string; doi: string | null }[]
): Promise<Map<string, OaFields>> {
  const written = new Map<string, OaFields>();
  if (recs.length === 0) return written;
  const found = await lookupOpenAccess(
    recs.map((r) => r.doi).filter((d): d is string => !!d)
  );
  const now = new Date();
  const updates = recs.map((r) => {
    const d = bareDoi(r.doi);
    const fields: OaFields = d
      ? found.get(d) ?? notFoundFields(now)
      : { ...notFoundFields(now), oa_status: null };
    written.set(r.id, fields);
    return { id: r.id, fields };
  });
  for (let i = 0; i < updates.length; i += 20) {
    const results = await Promise.all(
      updates
        .slice(i, i + 20)
        .map((u) => supabase.from("records").update(u.fields).eq("id", u.id))
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      throw new Error(
        /oa_|column|schema cache/i.test(failed.error.message)
          ? MIGRATION_0028_MESSAGE
          : failed.error.message
      );
    }
  }
  return written;
}

export const MIGRATION_0028_MESSAGE =
  "Open access checks need the database update in supabase/migrations/0028_open_access.sql. Run it in the Supabase SQL Editor, then try again.";
