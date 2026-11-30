"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CLEARANCE_HELP,
  CLEARANCE_LABEL,
  licenseLabel,
  type AiClearance,
} from "@/lib/openAccess";

export type WarnPaper = {
  id: string;
  title: string;
  doi: string | null;
  clearance: AiClearance;
  oa_status: string | null;
  oa_license: string | null;
  oa_url: string | null;
};

type Decision = "proceed" | "skip";

/** Log one choice per paper. Returns an error message or null. */
export async function logFulltextDecisions(
  projectId: string,
  papers: WarnPaper[],
  decisions: Record<string, Decision>
): Promise<string | null> {
  const rows = papers
    .filter((p) => decisions[p.id])
    .map((p) => ({
      project_id: projectId,
      record_id: p.id,
      decision: decisions[p.id],
      clearance: p.clearance,
      oa_status: p.oa_status,
      oa_license: p.oa_license,
    }));
  if (rows.length === 0) return null;
  const supabase = createClient();
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase
      .from("ai_fulltext_acks")
      .insert(rows.slice(i, i + 200));
    if (error) {
      return /ai_fulltext_acks|does not exist|schema cache/i.test(error.message)
        ? "Run supabase/migrations/0028_open_access.sql in the Supabase SQL Editor first."
        : error.message;
    }
  }
  return null;
}

/**
 * Warning before full text of papers that are not openly licensed goes
 * to an AI provider. Lists each paper with its open access status and
 * a proceed / skip choice, logs every choice, then reports which ids
 * the reviewer chose to send.
 */
export default function FulltextAiWarning({
  open,
  projectId,
  papers,
  onDone,
  onCancel,
}: {
  open: boolean;
  projectId: string;
  papers: WarnPaper[];
  /** Called after the choices are logged, with the ids to proceed with. */
  onDone: (proceedIds: string[]) => void;
  onCancel: () => void;
}) {
  const [choice, setChoice] = useState<Record<string, Decision>>({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const idsKey = papers.map((p) => p.id).join(",");
  useEffect(() => {
    if (!open) return;
    // Nothing is chosen for the reviewer; each paper starts on skip.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChoice(
      Object.fromEntries(idsKey.split(",").map((id) => [id, "skip" as Decision]))
    );
    setErr(null);
  }, [open, idsKey]);

  if (!open) return null;
  const single = papers.length === 1;

  async function save(override?: Decision) {
    setSaving(true);
    setErr(null);
    const final = override
      ? Object.fromEntries(papers.map((p) => [p.id, override]))
      : choice;
    const e = await logFulltextDecisions(projectId, papers, final);
    setSaving(false);
    if (e) {
      setErr(e);
      return;
    }
    onDone(papers.filter((p) => final[p.id] === "proceed").map((p) => p.id));
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ft-ai-warn-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-left shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="border-b border-zinc-200 p-5 dark:border-zinc-800">
          <h2
            id="ft-ai-warn-title"
            className="font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50"
          >
            {single
              ? "This paper may not be cleared for AI"
              : `${papers.length} papers may not be cleared for AI`}
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
            The AI pass sends the paper&apos;s full text to your AI provider.
            For papers that are not openly licensed, that may be against the
            terms of the publisher, journal or library you got the PDF from.
            Choose for each paper whether to send it; your choice is logged
            for the team.
          </p>
        </div>

        <ul className="flex-1 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800">
          {papers.map((p) => {
            const lic = licenseLabel(p.oa_license);
            return (
              <li key={p.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
                    {p.title}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <span
                      className={`mr-1.5 rounded-full px-2 py-0.5 font-medium ${
                        p.clearance === "closed" || p.clearance === "unknown"
                          ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                      }`}
                    >
                      {CLEARANCE_LABEL[p.clearance]}
                    </span>
                    {p.oa_status && p.oa_status !== "not_found" && `OpenAlex: ${p.oa_status}`}
                    {lic && ` · ${lic}`}
                    {p.doi && ` · ${p.doi}`}
                  </p>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
                    {CLEARANCE_HELP[p.clearance]}
                    {p.oa_url && p.clearance !== "closed" && (
                      <>
                        {" "}
                        <a
                          href={p.oa_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-2 hover:text-teal-700 dark:hover:text-teal-300"
                        >
                          Open copy
                        </a>
                      </>
                    )}
                  </p>
                </div>
                {!single && (
                  <div
                    role="radiogroup"
                    aria-label={`Send ${p.title} to AI?`}
                    className="flex shrink-0 overflow-hidden rounded-md border border-zinc-300 text-xs dark:border-zinc-700"
                  >
                    {(["skip", "proceed"] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        role="radio"
                        aria-checked={choice[p.id] === d}
                        onClick={() => setChoice((c) => ({ ...c, [p.id]: d }))}
                        className={`px-2.5 py-1 font-medium transition-colors ${
                          choice[p.id] === d
                            ? d === "proceed"
                              ? "bg-amber-600 text-white"
                              : "bg-zinc-700 text-white dark:bg-zinc-200 dark:text-zinc-900"
                            : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        }`}
                      >
                        {d === "skip" ? "Skip" : "Proceed"}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <div className="flex flex-col gap-2 border-t border-zinc-200 p-4 dark:border-zinc-800">
          {err && (
            <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
              {err}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="mr-auto text-sm text-zinc-500 underline underline-offset-2 dark:text-zinc-400"
            >
              Cancel
            </button>
            {single ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => save("skip")}
                  className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Skip this paper
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => save("proceed")}
                  className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  I understand, send it
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => save("skip")}
                  className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Skip all
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => save()}
                  className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
                >
                  Save choices
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
