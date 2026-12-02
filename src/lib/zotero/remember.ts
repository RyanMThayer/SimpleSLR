import type { SupabaseClient } from "@supabase/supabase-js";
import type { ZoteroRef } from "./map";

/** Remember which Zotero items new records came from. */
export async function rememberItems(
  supabase: SupabaseClient,
  projectId: string,
  recordIds: string[],
  refs: Pick<ZoteroRef, "zoteroKey" | "zoteroTags" | "numChildren">[],
  version: number | null
): Promise<void> {
  if (recordIds.length !== refs.length) return;
  const rows = recordIds.map((id, i) => ({
    project_id: projectId,
    record_id: id,
    item_key: refs[i].zoteroKey,
    origin: "imported",
    zotero_tags: refs[i].zoteroTags,
    // No children: nothing more to read until the item changes.
    pulled_version: refs[i].numChildren === 0 ? version : null,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("zotero_items").upsert(rows.slice(i, i + 500), { onConflict: "project_id,record_id" });
    if (error && /zotero_tags|pulled_version/.test(error.message)) {
      // Database without 0033: keep the 0032 mapping at least.
      await supabase.from("zotero_items").upsert(
        rows.slice(i, i + 500).map((r) => ({
          project_id: r.project_id,
          record_id: r.record_id,
          item_key: r.item_key,
          origin: r.origin,
        })),
        { onConflict: "project_id,record_id" }
      );
    }
  }
}

