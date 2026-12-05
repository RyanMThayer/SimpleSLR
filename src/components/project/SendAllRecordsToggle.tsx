"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { STAGE_COLLECTIONS } from "@/lib/zotero/map";

/**
 * Owner switch for what Send to Zotero / Mendeley covers: off sends
 * only studies past title and abstract; on also fills
 * "1 Records screened" with every screened record. Others see the
 * current choice as text.
 */
export default function SendAllRecordsToggle({
  projectId,
  isOwner,
}: {
  projectId: string;
  isOwner: boolean;
}) {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    createClient()
      .from("projects")
      .select("*")
      .eq("id", projectId)
      .maybeSingle()
      .then(({ data }) => {
        if (!live || !data) return;
        // Before migration 0043 the column is absent: unavailable.
        const v = (data as { refs_send_all?: boolean }).refs_send_all;
        setOn(typeof v === "boolean" ? v : null);
      });
    return () => {
      live = false;
    };
  }, [projectId]);

  if (on === null) return null;

  async function toggle(next: boolean) {
    setOn(next);
    setError(null);
    const { error: e } = await createClient().from("projects").update({ refs_send_all: next }).eq("id", projectId);
    if (e) {
      setOn(!next);
      setError(e.message);
    }
  }

  const text = `Also send records excluded at title and abstract (to "${STAGE_COLLECTIONS.screened}")`;
  if (!isOwner) {
    return on ? <p className="text-xs text-zinc-600 dark:text-zinc-400">{text.replace("Also send", "Sends")}.</p> : null;
  }
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
        <input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} />
        {text}
      </label>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
