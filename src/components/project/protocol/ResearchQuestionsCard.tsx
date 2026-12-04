"use client";

import { Fragment, useCallback, useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { announceProtocolChange, useProtocolRefresh } from "@/lib/protocolSync";

/**
 * Research questions are stored one per line, usually typed as
 * "RQ1: ..."; the chip renders separately from the text, so a typed
 * label is lifted out and lines without one get numbered in order.
 */
function splitRq(line: string, i: number): { label: string; text: string } {
  const m = line.match(/^\s*(RQ\s*\d+)\s*[:.\-]\s*(.+)$/i);
  if (m) {
    return { label: m[1].replace(/\s+/g, "").toUpperCase(), text: m[2] };
  }
  return { label: `RQ${i + 1}`, text: line.trim() };
}

const rqInput =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";

/**
 * The research objective and questions. The same card sits on the
 * project page and in Settings > Review protocol; both read and write
 * the same two columns and reload each other after a save.
 */
export default function ResearchQuestionsCard({
  projectId,
  initialObjective,
  initialQuestions,
  canEdit,
  className = "",
}: {
  projectId: string;
  initialObjective: string | null;
  initialQuestions: string | null;
  canEdit: boolean;
  className?: string;
}) {
  const from = useId();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState({
    objective: initialObjective ?? "",
    questions: initialQuestions ?? "",
  });
  const [objective, setObjective] = useState(saved.objective);
  const [questions, setQuestions] = useState(saved.questions);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (editing) return;
    const { data } = await createClient()
      .from("projects")
      .select("research_objective, research_question")
      .eq("id", projectId)
      .maybeSingle();
    if (!data) return;
    const next = {
      objective: data.research_objective ?? "",
      questions: data.research_question ?? "",
    };
    setSaved(next);
    setObjective(next.objective);
    setQuestions(next.questions);
  }, [editing, projectId]);
  useProtocolRefresh(projectId, ["research"], reload, from);

  async function save() {
    setSaving(true);
    setError(null);
    const { error: upErr } = await createClient()
      .from("projects")
      .update({
        research_objective: objective.trim() || null,
        research_question: questions.trim() || null,
      })
      .eq("id", projectId);
    setSaving(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setSaved({ objective: objective.trim(), questions: questions.trim() });
    setObjective(objective.trim());
    setQuestions(questions.trim());
    setEditing(false);
    announceProtocolChange(projectId, "research", from);
  }

  return (
    <section
      className={`overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 ${className}`}
    >
      <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-100/70 px-5 py-2 dark:border-zinc-800 dark:bg-zinc-800/40">
        <h2 className="text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
          Research objective and questions
        </h2>
        {!editing ? (
          canEdit ? (
            <button
              onClick={() => setEditing(true)}
              className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              Edit
            </button>
          ) : (
            <span
              className="text-xs text-zinc-400 dark:text-zinc-500"
              title="Project owners edit the research objective and questions"
            >
              owner only
            </span>
          )
        ) : (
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
                setError(null);
                setObjective(saved.objective);
                setQuestions(saved.questions);
              }}
              className="text-xs text-zinc-500 underline underline-offset-2 dark:text-zinc-400"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
      {editing ? (
        <div className="flex flex-col gap-3 px-5 py-4">
          <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Research objective
            <textarea
              className={`${rqInput} min-h-16`}
              placeholder="What this review sets out to establish"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Research questions (one per line)
            <textarea
              className={`${rqInput} min-h-24`}
              placeholder={"RQ1: ...\nRQ2: ..."}
              value={questions}
              onChange={(e) => setQuestions(e.target.value)}
            />
          </label>
          {error && (
            <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 px-5 py-4">
          {objective ? (
            <p className="font-serif text-[15.5px] leading-relaxed text-zinc-800 dark:text-zinc-200">
              {objective}
            </p>
          ) : (
            <p className="text-sm italic text-zinc-500 dark:text-zinc-400">
              No research objective yet. It anchors the search string and the
              criteria, so add it early.
            </p>
          )}
          {questions ? (
            <div className="grid grid-cols-[44px_1fr] gap-y-1.5">
              {questions
                .split("\n")
                .filter((l) => l.trim())
                .map((l, i) => {
                  const { label, text } = splitRq(l, i);
                  return (
                    <Fragment key={i}>
                      <b className="pt-0.5 font-mono text-[11.5px] font-medium text-teal-700 dark:text-teal-400">
                        {label}
                      </b>
                      <span className="font-serif text-[14.5px] leading-normal text-zinc-700 dark:text-zinc-300">
                        {text}
                      </span>
                    </Fragment>
                  );
                })}
            </div>
          ) : (
            <p className="text-sm italic text-zinc-500 dark:text-zinc-400">
              No research questions yet.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
