"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import MemoList from "@/components/project/MemoList";
import type { ConceptMemo, Profile } from "@/lib/types";

/**
 * Memos on the paper open in the reading room (migration 0045).
 * Bandara et al. (2015, p. 201): never read without making notes; a
 * memo may be linked to a specific paper. Collapsed to a count until
 * opened, so the rail stays short. Hidden until the migration is run.
 */
export default function PaperMemos({
  projectId,
  userId,
  recordId,
}: {
  projectId: string;
  userId: string;
  recordId: string;
}) {
  const [memos, setMemos] = useState<ConceptMemo[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let gone = false;
    (async () => {
      const supabase = createClient();
      const [memoRes, memberRes] = await Promise.all([
        supabase
          .from("concept_memos")
          .select("*")
          .eq("project_id", projectId)
          .eq("record_id", recordId)
          .order("created_at"),
        supabase
          .from("project_members")
          .select("user_id, profiles(id, email, display_name)")
          .eq("project_id", projectId),
      ]);
      if (gone) return;
      setMemos(memoRes.error ? null : ((memoRes.data ?? []) as ConceptMemo[]));
      setNames(
        new Map(
          ((memberRes.data ?? []) as { user_id: string; profiles: Profile | Profile[] | null }[]).map(
            (m) => {
              const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
              return [m.user_id, p?.display_name || p?.email || "Team member"];
            }
          )
        )
      );
    })();
    return () => {
      gone = true;
    };
  }, [projectId, recordId]);

  if (memos === null) return null;

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Memos on this paper ({memos.length})
        </span>
        <span className="text-xs text-zinc-500 dark:text-zinc-400">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="mt-2">
          <MemoList
            projectId={projectId}
            userId={userId}
            memos={memos}
            onChange={(next) => setMemos(next)}
            link={{ record_id: recordId }}
            defaultKind="concept"
            nameOf={(uid) => (uid && names.get(uid)) || "Former member"}
            compact
          />
        </div>
      )}
    </div>
  );
}
