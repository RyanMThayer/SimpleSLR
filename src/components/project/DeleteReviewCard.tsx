"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Owner-only "Delete this review" control at the foot of the General
 * settings. Removes the whole review for everyone, including uploaded
 * PDFs (see /api/delete-project), then returns to the dashboard.
 */
export default function DeleteReviewCard({
  projectId,
  projectName,
}: {
  projectId: string;
  projectName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (busy || confirm !== "DELETE") return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/delete-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, confirm }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? "The review could not be deleted.");
        setBusy(false);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("The review could not be deleted.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-10 border-t border-zinc-200 pt-4 dark:border-zinc-800">
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
          setConfirm("");
          setError(null);
        }}
        className="text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
      >
        Delete this review
      </button>
      {open && (
        <div className="mt-3 flex max-w-xl flex-col gap-3 rounded-xl border border-red-200 bg-white p-4 text-sm dark:border-red-900 dark:bg-zinc-900">
          <p className="text-zinc-700 dark:text-zinc-300">
            This permanently deletes &quot;{projectName}&quot; for everyone
            on the team: all records, screening decisions, notes, concept
            codes, the audit trail and uploaded PDFs. Links to OpenProject
            and Zotero are removed, but nothing is deleted there. Export
            anything you want to keep from the Report and Synthesize pages
            first. This cannot be undone.
          </p>
          <div className="flex gap-1.5">
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder='Type "DELETE" to confirm'
              aria-label='Type "DELETE" to confirm'
              className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-red-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            />
            <button
              type="button"
              onClick={remove}
              disabled={busy || confirm !== "DELETE"}
              className="rounded-full border border-red-300 px-4 text-sm text-red-700 transition-colors hover:bg-red-50 disabled:opacity-40 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
            >
              {busy ? "Deleting..." : "Delete review"}
            </button>
          </div>
          {error && (
            <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          )}
        </div>
      )}
    </div>
  );
}
