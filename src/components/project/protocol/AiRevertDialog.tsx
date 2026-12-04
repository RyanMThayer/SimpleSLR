"use client";

import { useCallback, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Editing criteria invalidates the AI prescreen's stored votes (the
 * criteria hash no longer matches, so a rerun re-judges), but the
 * records it already removed STAY removed until someone restores
 * them. So after any criteria change, offer that restore explicitly,
 * mirroring the keep-or-requeue question human decisions get.
 *
 * `offer()` checks for removed records and opens the dialog when there
 * are any; render `dialog` once in the component that calls it.
 */
export function useAiRevert(projectId: string, onRestored?: () => void) {
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const offer = useCallback(async () => {
    const { count: n } = await createClient()
      .from("records")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("status", "prescreen_excluded");
    if ((n ?? 0) > 0) setCount(n ?? 0);
  }, [projectId]);

  async function restore() {
    const { error: upErr } = await createClient()
      .from("records")
      .update({ status: "active" })
      .eq("project_id", projectId)
      .eq("status", "prescreen_excluded");
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setCount(null);
    onRestored?.();
  }

  const dialog =
    count === null ? null : (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="The AI prescreen used the previous criteria"
          className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900"
        >
          <h3 className="mb-2 font-semibold text-zinc-900 dark:text-zinc-50">
            The AI prescreen used the previous criteria
          </h3>
          <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
            {count} record(s) are currently removed by the AI prescreen based
            on the criteria before this change. Its stored votes no longer
            apply; a rerun judges against the new wording, but removed
            records stay removed until restored. Restoring puts them back
            into screening for re-evaluation.
          </p>
          {error && (
            <p className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>
          )}
          <div className="flex flex-col gap-2">
            <button
              onClick={restore}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-zinc-50 hover:bg-teal-800 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
            >
              Criteria changed: restore the {count} record(s)
            </button>
            <button
              onClick={() => {
                setCount(null);
                setError(null);
              }}
              className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Small fix: keep them removed
            </button>
          </div>
        </div>
      </div>
    );

  return { offer, dialog };
}
