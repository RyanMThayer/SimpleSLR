import type { SupabaseClient } from "@supabase/supabase-js";
import type { MendeleyRef } from "./map";

/** Remember which Mendeley documents new records came from. Browser-safe. */
export async function rememberDocuments(
  supabase: SupabaseClient,
  projectId: string,
  recordIds: string[],
  refs: Pick<MendeleyRef, "mendeleyId" | "mendeleyTags">[]
): Promise<void> {
  if (recordIds.length !== refs.length) return;
  const rows = recordIds.map((id, i) => ({
    project_id: projectId,
    record_id: id,
    document_id: refs[i].mendeleyId,
    origin: "imported",
    mendeley_tags: refs[i].mendeleyTags,
    // Files and notes are read by the next background pull.
    pulled_at: null,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    await supabase.from("mendeley_items").upsert(rows.slice(i, i + 500), { onConflict: "project_id,record_id" });
  }
}
