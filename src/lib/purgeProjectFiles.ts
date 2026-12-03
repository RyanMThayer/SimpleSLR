import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Removes every uploaded full text PDF of a project from storage
 * (`fulltexts/<projectId>/...`). SERVER ONLY: pass the service role
 * client, because the project row (and with it the member policies on
 * the bucket) may already be gone. Pages through the folder, so large
 * reviews are cleaned up completely. Best effort: errors are swallowed,
 * since an orphaned file in a deleted project's folder is unreachable.
 */
export async function purgeProjectFiles(
  admin: SupabaseClient,
  projectId: string
): Promise<void> {
  const bucket = admin.storage.from("fulltexts");
  // Removing shifts the listing, so always read the first page again
  // until the folder is empty (with a cap as a safety net).
  for (let round = 0; round < 100; round++) {
    try {
      const { data: objects, error } = await bucket.list(projectId, {
        limit: 1000,
      });
      if (error || !objects || objects.length === 0) return;
      const { error: rmErr } = await bucket.remove(
        objects.map((o) => `${projectId}/${o.name}`)
      );
      if (rmErr) return;
    } catch {
      return;
    }
  }
}
