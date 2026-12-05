"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isManagedTag } from "@/lib/zotero/map";
import { ZOTERO_PULLED_EVENT } from "@/components/project/ZoteroAutoSync";

type Row = { tags: string[]; notes: { key: string; text: string }[]; source: "Zotero" | "Mendeley" };

/**
 * The tags and notes a record's Zotero item or Mendeley document
 * carries, read only. Notes are stored as plain text and shown as text,
 * never as HTML. SimpleSLR's own "SLR" tags and note are left out: they
 * mirror what is here already.
 */
export default function ZoteroPanel({ projectId, recordId }: { projectId: string; recordId: string }) {
  const [row, setRow] = useState<Row | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const supabase = createClient();
      // Databases without 0033 / 0040, or records from neither: nothing.
      const [z, m] = await Promise.all([
        supabase.from("zotero_items").select("zotero_tags, zotero_notes").eq("project_id", projectId).eq("record_id", recordId).maybeSingle(),
        supabase.from("mendeley_items").select("mendeley_tags, mendeley_notes").eq("project_id", projectId).eq("record_id", recordId).maybeSingle(),
      ]);
      if (!alive) return;
      const zd = z.error ? null : (z.data as { zotero_tags: string[] | null; zotero_notes: Row["notes"] | null } | null);
      const md = m.error ? null : (m.data as { mendeley_tags: string[] | null; mendeley_notes: Row["notes"] | null } | null);
      if (zd) setRow({ tags: zd.zotero_tags ?? [], notes: zd.zotero_notes ?? [], source: "Zotero" });
      else if (md) setRow({ tags: md.mendeley_tags ?? [], notes: md.mendeley_notes ?? [], source: "Mendeley" });
      else setRow(null);
    };
    load();
    window.addEventListener(ZOTERO_PULLED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(ZOTERO_PULLED_EVENT, load);
    };
  }, [projectId, recordId]);

  const tags = (row?.tags ?? []).filter((t) => !isManagedTag(t) && t !== "SimpleSLR");
  const notes = row?.notes ?? [];
  if (tags.length === 0 && notes.length === 0) return null;

  return (
    <div className="mt-3 flex flex-col gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950">
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">From {row?.source}</p>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <span
              key={t}
              className="rounded-full border border-zinc-300 bg-white px-2 py-0.5 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            >
              {t}
            </span>
          ))}
        </div>
      )}
      {notes.map((n, i) => (
        <details key={n.key} open={i === 0 && notes.length === 1}>
          <summary className="cursor-pointer text-xs text-zinc-600 dark:text-zinc-400">
            Note: {n.text.split("\n")[0].slice(0, 80)}
          </summary>
          <p className="mt-1 whitespace-pre-line text-xs leading-5 text-zinc-700 dark:text-zinc-300">{n.text}</p>
        </details>
      ))}
    </div>
  );
}
