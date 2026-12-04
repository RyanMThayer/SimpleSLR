"use client";

import { useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { announceProtocolChange } from "@/lib/protocolSync";
import { reasonKeyMap, validReasonKey } from "@/lib/reasonKeys";
import { useAiRevert } from "@/components/project/protocol/AiRevertDialog";
import type { ExclusionReason } from "@/lib/types";

type EditConfirm = { reasonId: string; newLabel: string; affected: number };

const inputCls =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
const keyInputCls =
  "h-8 w-12 shrink-0 rounded-lg border border-zinc-300 bg-white py-0 text-center text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
const keyChip =
  "flex h-6 min-w-6 shrink-0 items-center justify-center rounded bg-zinc-100 px-1 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300";
const linkBtn =
  "text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300";
const KEY_TITLE =
  "Hotkey: any free digit or letter except I/E/N/U/M; blank uses the next free digit";

/**
 * Add, rename, re-key and delete the exclusion reasons, which are the
 * review's exclusion criteria (E1, E2, ...). The same editor opens
 * under "manage" in the screening room and in Settings > Review
 * protocol. Renaming or deleting a reason that decisions already use
 * asks whether those records go back to the queue.
 */
export default function ExclusionReasonsEditor({
  projectId,
  reasons,
  inclusionKeys,
  onChanged,
  onRecordsRestored,
}: {
  projectId: string;
  reasons: ExclusionReason[];
  /** Hotkeys the inclusion codes already use. */
  inclusionKeys: string[];
  /** Called after any change; the parent reloads the reasons. */
  onChanged: () => void;
  /** Called after records removed by the AI prescreen were restored. */
  onRecordsRestored?: () => void;
}) {
  const from = useId();
  const [newReason, setNewReason] = useState("");
  const [newReasonKey, setNewReasonKey] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState("");
  const [editingKey, setEditingKey] = useState("");
  const [editConfirm, setEditConfirm] = useState<EditConfirm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const aiRevert = useAiRevert(projectId, onRecordsRestored);
  const rKeys = reasonKeyMap(reasons);

  function changed(criteria: boolean) {
    onChanged();
    announceProtocolChange(projectId, "reasons", from);
    if (criteria) aiRevert.offer();
  }

  async function reasonImpact(reasonId: string): Promise<number> {
    const { count } = await createClient()
      .from("screening_decisions")
      .select("id", { count: "exact", head: true })
      .eq("reason_id", reasonId);
    return count ?? 0;
  }

  async function addReason(e: React.FormEvent) {
    e.preventDefault();
    if (!newReason.trim()) return;
    setError(null);
    const supabase = createClient();
    const base = {
      project_id: projectId,
      label: newReason.trim(),
      position: (reasons[reasons.length - 1]?.position ?? 0) + 1,
    };
    const hotkey =
      validReasonKey(newReasonKey, null, reasons, inclusionKeys) ?? "";
    // Retry without the column for projects that predate migration 0014.
    let res = await supabase
      .from("exclusion_reasons")
      .insert({ ...base, hotkey })
      .select("*")
      .single();
    if (res.error && res.error.message.includes("hotkey")) {
      res = await supabase
        .from("exclusion_reasons")
        .insert(base)
        .select("*")
        .single();
    }
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setNewReason("");
    setNewReasonKey("");
    changed(false);
  }

  async function deleteReason(r: ExclusionReason) {
    setError(null);
    const affected = await reasonImpact(r.id);
    const ok = window.confirm(
      affected > 0
        ? `Delete "${r.label}"? ${affected} decision(s) across the team used this reason; those records return to the screening queue. This cannot be undone.`
        : `Delete "${r.label}"? No records currently use it.`
    );
    if (!ok) return;
    const { error: rpcErr } = await createClient().rpc(
      "delete_reason_and_reset",
      { p_reason: r.id }
    );
    if (rpcErr) {
      setError(
        rpcErr.message.includes("Could not find the function")
          ? "This action needs migration 0003_screening.sql; run it in the Supabase SQL Editor first."
          : rpcErr.message
      );
      return;
    }
    changed(true);
  }

  async function requestEditSave(r: ExclusionReason) {
    const newLabel = editingLabel.trim();
    if (!newLabel) return;
    setError(null);
    // Hotkey changes are cosmetic and save directly, whatever happens
    // with the label.
    const newKey =
      validReasonKey(editingKey, r.id, reasons, inclusionKeys) ??
      (r.hotkey || "");
    let keyChanged = false;
    if (newKey !== (r.hotkey || "")) {
      const { error: kErr } = await createClient()
        .from("exclusion_reasons")
        .update({ hotkey: newKey })
        .eq("id", r.id);
      if (kErr) {
        setError(
          kErr.message.includes("hotkey")
            ? "Custom reason hotkeys need migration 0014_reason_hotkeys.sql; run it in the Supabase SQL Editor first."
            : kErr.message
        );
        return;
      }
      keyChanged = true;
    }
    if (newLabel === r.label) {
      setEditingId(null);
      if (keyChanged) changed(false);
      return;
    }
    const affected = await reasonImpact(r.id);
    if (affected === 0) {
      const { error: upErr } = await createClient()
        .from("exclusion_reasons")
        .update({ label: newLabel })
        .eq("id", r.id);
      if (upErr) {
        setError(upErr.message);
        return;
      }
      setEditingId(null);
      changed(true);
      return;
    }
    if (keyChanged) onChanged();
    setEditConfirm({ reasonId: r.id, newLabel, affected });
  }

  async function confirmEdit(reset: boolean) {
    if (!editConfirm) return;
    const { error: rpcErr } = await createClient().rpc("update_reason", {
      p_reason: editConfirm.reasonId,
      p_label: editConfirm.newLabel,
      p_reset: reset,
    });
    setEditConfirm(null);
    if (rpcErr) {
      setError(
        rpcErr.message.includes("Could not find the function")
          ? "This action needs migration 0003_screening.sql; run it in the Supabase SQL Editor first."
          : rpcErr.message
      );
      return;
    }
    setEditingId(null);
    changed(true);
  }

  return (
    <div className="flex flex-col gap-1">
      {reasons.length === 0 && (
        <p className="mb-1 text-sm italic text-zinc-500 dark:text-zinc-400">
          No exclusion reasons yet. Each one becomes an exclusion criterion
          and a one-key exclude button in the screening room.
        </p>
      )}
      {reasons.map((r, i) => (
        <div key={r.id} className="flex items-center gap-2">
          {editingId === r.id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                requestEditSave(r);
              }}
              className="flex flex-1 items-center gap-2"
            >
              <input
                className={keyInputCls}
                value={editingKey}
                onChange={(e) => setEditingKey(e.target.value)}
                maxLength={1}
                title={KEY_TITLE}
                aria-label="Hotkey"
              />
              <input
                className={`${inputCls} h-8 min-w-0 flex-1 py-0`}
                value={editingLabel}
                onChange={(e) => setEditingLabel(e.target.value)}
                aria-label="Exclusion reason"
                autoFocus
              />
              <button type="submit" className="text-xs underline underline-offset-2">
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className={linkBtn}
              >
                Cancel
              </button>
            </form>
          ) : (
            <>
              <span
                className="w-7 shrink-0 font-mono text-xs text-zinc-500 dark:text-zinc-400"
                title={`Exclusion criterion E${i + 1}`}
              >
                E{i + 1}
              </span>
              <span
                className={keyChip}
                title={
                  rKeys.get(r.id)
                    ? `Screening room hotkey: ${rKeys.get(r.id)?.toUpperCase()}`
                    : "No free key; give it one via edit"
                }
              >
                {(rKeys.get(r.id) || "·").toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 text-sm text-zinc-800 dark:text-zinc-200">
                {r.label}
              </span>
              <span className="flex shrink-0 gap-2">
                <button
                  onClick={() => {
                    setEditingId(r.id);
                    setEditingLabel(r.label);
                    setEditingKey(r.hotkey || "");
                  }}
                  className={linkBtn}
                >
                  edit
                </button>
                <button
                  onClick={() => deleteReason(r)}
                  className={`${linkBtn} hover:text-red-600 dark:hover:text-red-400`}
                >
                  delete
                </button>
              </span>
            </>
          )}
        </div>
      ))}

      <form onSubmit={addReason} className="mt-1 flex gap-2">
        <input
          className={keyInputCls}
          placeholder="key"
          value={newReasonKey}
          onChange={(e) => setNewReasonKey(e.target.value)}
          maxLength={1}
          title={KEY_TITLE}
          aria-label="Hotkey for the new reason"
        />
        <input
          className={`${inputCls} h-8 min-w-0 flex-1 py-0`}
          placeholder="New exclusion reason"
          value={newReason}
          onChange={(e) => setNewReason(e.target.value)}
        />
        <button
          type="submit"
          className="rounded-md border border-zinc-300 px-3 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Add
        </button>
      </form>

      {reasons.some((r) => !rKeys.get(r.id)) && (
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Reasons marked · have no key left: the free digits ran out. Give
          them any free letter (or digit) via edit.
        </p>
      )}
      {error && (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
      )}

      {editConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="This reason has already been used"
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900"
          >
            <h3 className="mb-2 font-semibold text-zinc-900 dark:text-zinc-50">
              This reason has already been used
            </h3>
            <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
              {editConfirm.affected} decision(s) across the team carry this
              reason. If the edit is a small fix (typo, wording), keep them. If
              the criterion itself changed, the affected records should return
              to the screening queue and be judged again.
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => confirmEdit(false)}
                className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-zinc-50 hover:bg-teal-800 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
              >
                Small fix: keep the {editConfirm.affected} decision(s)
              </button>
              <button
                onClick={() => confirmEdit(true)}
                className="rounded-md border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
              >
                Real change: return those records to the queue
              </button>
              <button
                onClick={() => setEditConfirm(null)}
                className="text-sm text-zinc-500 underline underline-offset-2 dark:text-zinc-400"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {aiRevert.dialog}
    </div>
  );
}
