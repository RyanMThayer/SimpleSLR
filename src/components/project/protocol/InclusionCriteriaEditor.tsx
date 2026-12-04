"use client";

import { useCallback, useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { announceProtocolChange, useProtocolRefresh } from "@/lib/protocolSync";
import { useAiRevert } from "@/components/project/protocol/AiRevertDialog";

const inputCls =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";

/**
 * The inclusion criteria text. The same editor sits in the screening
 * room's Criteria card and in Settings > Review protocol; both write
 * projects.inclusion_criteria and reload each other after a save.
 */
export default function InclusionCriteriaEditor({
  projectId,
  initial,
  canEdit,
  onSaved,
  onRecordsRestored,
  emptyText = "No inclusion criteria written down yet.",
}: {
  projectId: string;
  initial: string | null;
  canEdit: boolean;
  /** The saved text, after this editor or another view saved it. */
  onSaved?: (text: string) => void;
  /** Called after records removed by the AI prescreen were restored. */
  onRecordsRestored?: () => void;
  emptyText?: string;
}) {
  const from = useId();
  const [saved, setSaved] = useState(initial ?? "");
  const [text, setText] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const aiRevert = useAiRevert(projectId, onRecordsRestored);

  const reload = useCallback(async () => {
    if (editing) return;
    const { data } = await createClient()
      .from("projects")
      .select("inclusion_criteria")
      .eq("id", projectId)
      .maybeSingle();
    if (!data) return;
    const next = data.inclusion_criteria ?? "";
    setSaved(next);
    setText(next);
    onSaved?.(next);
  }, [editing, projectId, onSaved]);
  useProtocolRefresh(projectId, ["criteria"], reload, from);

  async function save() {
    setSaving(true);
    setError(null);
    const next = text.trim();
    const { error: upErr } = await createClient()
      .from("projects")
      .update({ inclusion_criteria: next || null })
      .eq("id", projectId);
    setSaving(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setSaved(next);
    setText(next);
    setEditing(false);
    onSaved?.(next);
    announceProtocolChange(projectId, "criteria", from);
    aiRevert.offer();
  }

  return (
    <div className="flex flex-col gap-2 text-sm">
      {editing ? (
        <>
          <textarea
            className={`${inputCls} min-h-24`}
            aria-label="Inclusion criteria"
            placeholder={
              "One criterion per line, e.g.\nI1: Empirical study of a public sector information system\nI2: Published in English, 2010 or later"
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex gap-3">
            <button
              onClick={save}
              disabled={saving}
              className="text-xs font-medium text-emerald-600 underline underline-offset-2"
            >
              {saving ? "Saving..." : "Save"}
            </button>
            <button
              onClick={() => {
                setEditing(false);
                setText(saved);
                setError(null);
              }}
              className="text-xs text-zinc-500 underline underline-offset-2 dark:text-zinc-400"
            >
              Cancel
            </button>
          </div>
          {error && (
            <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
          )}
        </>
      ) : (
        <>
          {saved ? (
            <p className="whitespace-pre-line text-zinc-700 dark:text-zinc-300">
              {saved}
            </p>
          ) : (
            <p className="italic text-zinc-500 dark:text-zinc-400">
              {emptyText}
            </p>
          )}
          {canEdit && (
            <button
              onClick={() => setEditing(true)}
              className="self-start text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300"
            >
              Edit
            </button>
          )}
        </>
      )}
      {aiRevert.dialog}
    </div>
  );
}
