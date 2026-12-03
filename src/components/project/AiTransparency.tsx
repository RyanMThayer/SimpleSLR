"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { PrescreenRun, Project } from "@/lib/types";
import { PRESCREEN_PROMPT_VERSION } from "@/lib/prescreen";
import { PRESCREEN_MODELS, modelLabel } from "@/lib/aiModels";
import {
  aipassPromptList,
  exclusionList,
  prescreenPromptList,
  type PromptText,
} from "@/lib/aiPrompts";

type Suggestion = { status: "pending" | "accepted" | "rejected"; model: string | null };

const panel =
  "mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900";
const h2 = "font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50";
const h3 = "text-sm font-semibold text-zinc-900 dark:text-zinc-100";
const lead = "text-sm text-zinc-600 dark:text-zinc-300";
const cell = "px-3 py-2 text-left";

/**
 * The AI section's evidence: how each AI feature is used, what it
 * sends, the verbatim prompts with this project's criteria, what the
 * AI has done in this project, and a methods paragraph to paste into
 * the manuscript. Read only; visible to every member.
 */
export default function AiTransparency({ project }: { project: Project }) {
  const [reasons, setReasons] = useState<{ label: string }[]>([]);
  const [runs, setRuns] = useState<PrescreenRun[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const [r, p, s] = await Promise.all([
        supabase
          .from("exclusion_reasons")
          .select("label")
          .eq("project_id", project.id)
          .order("position"),
        supabase
          .from("prescreen_runs")
          .select("*")
          .eq("project_id", project.id)
          .order("started_at", { ascending: false }),
        supabase
          .from("concept_suggestions")
          .select("status, model")
          .eq("project_id", project.id),
      ]);
      if (Array.isArray(r.data)) setReasons(r.data);
      if (Array.isArray(p.data)) setRuns(p.data as PrescreenRun[]);
      if (Array.isArray(s.data)) setSuggestions(s.data as Suggestion[]);
    })();
  }, [project.id]);

  const rq = project.research_question ?? null;
  const inc = project.inclusion_criteria ?? null;
  const prescreenPrompts = prescreenPromptList(rq, inc, exclusionList(reasons));
  const aipassPrompts = aipassPromptList(rq, inc);

  const live = runs.filter((r) => r.mode === "live");
  const validate = runs.filter((r) => r.mode === "validate");
  const removed = live.reduce((n, r) => n + r.removed, 0);
  const prescreenModels = [...new Set(runs.flatMap((r) => r.models))];
  const sugg = {
    total: suggestions.length,
    accepted: suggestions.filter((s) => s.status === "accepted").length,
    rejected: suggestions.filter((s) => s.status === "rejected").length,
    pending: suggestions.filter((s) => s.status === "pending").length,
  };
  const passModels = [
    ...new Set(suggestions.map((s) => s.model).filter((m): m is string => !!m)),
  ];

  const disclosure = methodsText({
    live,
    validate,
    removed,
    prescreenModels,
    sugg,
    passModels,
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(disclosure);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the text stays selectable */
    }
  }

  return (
    <>
      <div className={panel}>
        <div>
          <h2 className={h2}>How AI is used in this review</h2>
          <p className={lead}>
            AI only runs when a member starts it, and every suggestion is
            checked by a person or a fixed rule before it counts.
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Feature
            title="AI prescreen"
            where="Screening room, title and abstract stage"
            rows={[
              ["Does", "Removes records that clearly fail your criteria before human screening."],
              ["Sends", "Title, abstract and your research question and criteria. Never full texts or PDFs."],
              [
                "Models",
                `${modelLabel(PRESCREEN_MODELS.anthropic)} (${PRESCREEN_MODELS.anthropic}), plus ${modelLabel(PRESCREEN_MODELS.openai)} (${PRESCREEN_MODELS.openai}) when an OpenAI key is also saved. Fixed, not user-selectable.`,
              ],
              [
                "Safeguards",
                "Five independent votes must all say exclude, cite the same criterion and quote the record. A final check looks for any eligible reading. Anything uncertain goes to people. Removals stay visible and can be restored.",
              ],
            ]}
          />
          <Feature
            title="AI concept pass"
            where="Reading room, full-text stage"
            rows={[
              ["Does", "Suggests passages for your concept matrix."],
              ["Sends", "The extracted text of one PDF your team attached, your research question, inclusion criteria and concept list."],
              ["Models", "Chosen by the member in the reading room. The model is saved with each suggestion."],
              [
                "Safeguards",
                "Suggestions wait until a researcher accepts or rejects each one. Quotes are checked word for word against the PDF text.",
              ],
            ]}
          />
        </div>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          API keys stay in each member&apos;s browser and go straight to
          Anthropic or OpenAI with each request. They are never stored on
          the SimpleSLR server.
        </p>
      </div>

      <div className={panel}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className={h2}>Exact prompts</h2>
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            Prescreen prompt version {PRESCREEN_PROMPT_VERSION}
          </span>
        </div>
        <p className={lead}>
          The word-for-word instructions the models receive, filled in with
          this project&apos;s research question and criteria. Bracketed
          placeholders mark where each record&apos;s own text goes.
        </p>
        <PromptGroup title="AI prescreen" prompts={prescreenPrompts} />
        <PromptGroup title="AI concept pass" prompts={aipassPrompts} />
      </div>

      <div className={panel}>
        <div>
          <h2 className={h2}>AI activity in this project</h2>
          <p className={lead}>
            Every prescreen run and concept suggestion, so you can report
            exactly what the AI did.
          </p>
        </div>
        {runs.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No prescreen runs yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-600 dark:bg-zinc-950 dark:text-zinc-400">
                <tr>
                  <th className={cell}>Date</th>
                  <th className={cell}>Run</th>
                  <th className={cell}>Models</th>
                  <th className={`${cell} text-right`}>Checked</th>
                  <th className={`${cell} text-right`}>Removed</th>
                  <th className={`${cell} text-right`}>Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 text-zinc-800 dark:divide-zinc-800 dark:text-zinc-200">
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className={cell}>{r.started_at.slice(0, 10)}</td>
                    <td className={cell}>
                      {r.mode === "live" ? "Live" : "Validation"}
                      {r.stopped_early ? " (stopped early)" : ""}
                    </td>
                    <td className={cell}>{r.models.map(modelLabel).join(", ")}</td>
                    <td className={`${cell} text-right tabular-nums`}>{r.evaluated}</td>
                    <td className={`${cell} text-right tabular-nums`}>
                      {r.removed}
                      {r.mode === "validate" ? " (would)" : ""}
                    </td>
                    <td className={`${cell} text-right tabular-nums`}>{r.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Concept suggestions" value={sugg.total} />
          <Stat label="Accepted" value={sugg.accepted} />
          <Stat label="Rejected" value={sugg.rejected} />
          <Stat label="Waiting for review" value={sugg.pending} />
        </div>
      </div>

      <div className={panel}>
        <div>
          <h2 className={h2}>Methods disclosure</h2>
          <p className={lead}>
            A paragraph for your methods section, built from the activity
            above. Edit it to fit your manuscript.
          </p>
        </div>
        <p className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 font-serif text-sm leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
          {disclosure}
        </p>
        <div>
          <button
            type="button"
            onClick={copy}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {copied ? "Copied" : "Copy paragraph"}
          </button>
        </div>
      </div>
    </>
  );
}

function Feature({
  title,
  where,
  rows,
}: {
  title: string;
  where: string;
  rows: [string, string][];
}) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <p className={h3}>{title}</p>
      <p className="mb-3 text-xs text-zinc-600 dark:text-zinc-400">{where}</p>
      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="font-medium text-zinc-700 dark:text-zinc-300">{k}</dt>
            <dd className="text-zinc-600 dark:text-zinc-300">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function PromptGroup({ title, prompts }: { title: string; prompts: PromptText[] }) {
  return (
    <div className="flex flex-col gap-2">
      <p className={h3}>{title}</p>
      {prompts.map((p) => (
        <details
          key={p.label}
          className="rounded-lg border border-zinc-200 dark:border-zinc-800"
        >
          <summary className="cursor-pointer px-3 py-2 text-sm text-zinc-700 select-none hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800/50">
            {p.label}
          </summary>
          <pre className="max-h-96 overflow-auto border-t border-zinc-200 bg-zinc-50 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
            {p.text}
          </pre>
        </details>
      ))}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
      <p className="text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
        {value}
      </p>
      <p className="text-xs text-zinc-600 dark:text-zinc-400">{label}</p>
    </div>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function methodsText(d: {
  live: PrescreenRun[];
  validate: PrescreenRun[];
  removed: number;
  prescreenModels: string[];
  sugg: { total: number; accepted: number; rejected: number; pending: number };
  passModels: string[];
}): string {
  const parts: string[] = [];
  if (d.live.length > 0 || d.validate.length > 0) {
    parts.push(
      `Titles and abstracts not yet screened by the team were prescreened with the SimpleSLR AI prescreen (prompt version ${PRESCREEN_PROMPT_VERSION}; models: ${d.prescreenModels.join(", ")}). Each record was judged by five procedurally distinct prompts. A record was removed only when all five votes concluded exclude, cited the same exclusion criterion and quoted verbatim evidence from the record, and a final plausibility check found no eligible reading; all other records went to human screening. Full texts were not sent to the prescreen.`
    );
    if (d.validate.length > 0) {
      const inc = d.validate.reduce((n, r) => n + (r.human_included ?? 0), 0);
      const lost = d.validate.reduce((n, r) => n + (r.human_included_removed ?? 0), 0);
      parts.push(
        `Before live use, the prescreen was validated on records the team had already screened: it would have removed ${lost} of the ${plural(inc, "record")} the team included.`
      );
    }
    if (d.live.length > 0) {
      parts.push(
        `Across ${plural(d.live.length, "live run")}, ${plural(d.removed, "record")} ${d.removed === 1 ? "was" : "were"} removed this way; each remains visible with its full vote record and can be restored.`
      );
    }
  }
  if (d.sugg.total > 0) {
    parts.push(
      `During full-text coding, an AI concept pass (${d.passModels.join(", ") || "model recorded per suggestion"}) suggested passages from the extracted text of included studies. A researcher accepted or rejected each suggestion individually (${d.sugg.accepted} accepted, ${d.sugg.rejected} rejected${d.sugg.pending ? `, ${d.sugg.pending} not yet reviewed` : ""}), and suggested quotes were verified verbatim against the source text before use.`
    );
  }
  if (parts.length === 0) {
    return "No AI tools were used to screen, select or code studies in this review.";
  }
  parts.push("The exact prompts are reported in the supplementary material.");
  return parts.join(" ");
}
