"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { MEMO_KINDS, memoKindLabel } from "@/lib/concepts";
import { noAutofill } from "@/lib/ui";
import type { ConceptMemo, MemoKind } from "@/lib/types";

const inputCls =
  "w-full rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";
const ghostBtn =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";
const linkBtn =
  "text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200";

/** "Dec 5, 2026, 02:03 PM" in the reader's own time zone. */
export function memoDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Dated memos (migration 0045) for one scope: a concept, a paper, or
 * the whole project (the project diary and every memo). Bandara et al.
 * (2015, p. 201): date-stamp every memo; a memo may be linked to a
 * paper or be standalone. Newest first. Everyone in the project reads
 * every memo; each person edits and deletes only their own.
 */
export default function MemoList({
  projectId,
  userId,
  memos,
  onChange,
  link,
  defaultKind,
  nameOf,
  describeLink,
  compact = false,
  emptyText,
}: {
  projectId: string;
  userId: string;
  /** The memos to show, already filtered to this scope. */
  memos: ConceptMemo[];
  /** Called with the full new list for this scope after a change. */
  onChange: (next: ConceptMemo[], changed: ConceptMemo, removed?: boolean) => void;
  /** Links set on new memos written here. */
  link: { concept_id?: string | null; record_id?: string | null };
  defaultKind: MemoKind;
  nameOf: (uid: string | null) => string;
  /** Shown after the date when the memo is linked elsewhere, e.g. the
   * concept or paper it belongs to. */
  describeLink?: (m: ConceptMemo) => string | null;
  compact?: boolean;
  emptyText?: string;
}) {
  const [kind, setKind] = useState<MemoKind>(defaultKind);
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string; kind: MemoKind } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sorted = [...memos].sort((a, b) => b.created_at.localeCompare(a.created_at));

  async function add() {
    const text = body.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    const { data, error: e } = await createClient()
      .from("concept_memos")
      .insert({
        project_id: projectId,
        concept_id: link.concept_id ?? null,
        record_id: link.record_id ?? null,
        kind,
        body: text,
        author_id: userId,
      })
      .select()
      .single();
    setBusy(false);
    if (e) {
      setError(
        /concept_memos|does not exist|schema cache/i.test(e.message)
          ? "Memos need supabase/migrations/0045_concept_codebook.sql. Run it in the Supabase SQL Editor."
          : e.message
      );
      return;
    }
    const row = data as ConceptMemo;
    setBody("");
    onChange([...memos, row], row);
  }

  async function save() {
    if (!editing) return;
    const text = editing.body.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    const { data, error: e } = await createClient()
      .from("concept_memos")
      .update({ body: text, kind: editing.kind })
      .eq("id", editing.id)
      .select()
      .single();
    setBusy(false);
    if (e) {
      setError(e.message);
      return;
    }
    const row = data as ConceptMemo;
    setEditing(null);
    onChange(
      memos.map((m) => (m.id === row.id ? row : m)),
      row
    );
  }

  async function remove(m: ConceptMemo) {
    if (!window.confirm("Delete this memo? This cannot be undone.")) return;
    const { error: e } = await createClient().from("concept_memos").delete().eq("id", m.id);
    if (e) {
      setError(e.message);
      return;
    }
    onChange(
      memos.filter((x) => x.id !== m.id),
      m,
      true
    );
  }

  const kindSelect = (value: MemoKind, set: (k: MemoKind) => void) => (
    <select
      aria-label="Memo use"
      value={value}
      onChange={(e) => set(e.target.value as MemoKind)}
      title={MEMO_KINDS.find((k) => k.id === value)?.hint}
      className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
    >
      {MEMO_KINDS.map((k) => (
        <option key={k.id} value={k.id} title={k.hint}>
          {k.label}
        </option>
      ))}
    </select>
  );

  return (
    <div className="flex flex-col gap-2">
      {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
      {sorted.length === 0 && emptyText && (
        <p className="text-xs text-zinc-600 dark:text-zinc-400">{emptyText}</p>
      )}
      {sorted.length > 0 && (
        <ul className="flex flex-col gap-2">
          {sorted.map((m) => {
            const where = describeLink?.(m);
            const mine = m.author_id === userId;
            return (
              <li
                key={m.id}
                className="rounded-lg border border-zinc-100 px-3 py-2 dark:border-zinc-800"
              >
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  <time dateTime={m.created_at}>{memoDate(m.created_at)}</time>
                  {" · "}
                  {nameOf(m.author_id)}
                  {" · "}
                  {memoKindLabel(m.kind)}
                  {where && <> · {where}</>}
                  {m.updated_at.slice(0, 16) !== m.created_at.slice(0, 16) && (
                    <> · edited {memoDate(m.updated_at)}</>
                  )}
                </p>
                {editing?.id === m.id ? (
                  <div className="mt-1 flex flex-col gap-1.5">
                    <textarea
                      {...noAutofill}
                      name="slr-memo-edit"
                      value={editing.body}
                      onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                      rows={compact ? 3 : 4}
                      className={inputCls}
                      autoFocus
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {kindSelect(editing.kind, (k) => setEditing({ ...editing, kind: k }))}
                      <button onClick={save} disabled={busy || !editing.body.trim()} className={ghostBtn}>
                        Save
                      </button>
                      <button onClick={() => setEditing(null)} className={ghostBtn}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="mt-0.5 whitespace-pre-line text-sm leading-6 text-zinc-800 dark:text-zinc-200">
                      {m.body}
                    </p>
                    {mine && (
                      <p className="mt-1 flex gap-3">
                        <button
                          onClick={() => setEditing({ id: m.id, body: m.body, kind: m.kind })}
                          className={linkBtn}
                        >
                          Edit
                        </button>
                        <button onClick={() => remove(m)} className={linkBtn}>
                          Delete
                        </button>
                      </p>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-col gap-1.5">
        <textarea
          {...noAutofill}
          name="slr-memo-new"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a memo. It is saved with today's date and your name."
          rows={compact ? 2 : 3}
          className={inputCls}
        />
        <div className="flex flex-wrap items-center gap-2">
          {kindSelect(kind, setKind)}
          <button onClick={add} disabled={busy || !body.trim()} className={ghostBtn}>
            Add memo
          </button>
        </div>
      </div>
    </div>
  );
}
