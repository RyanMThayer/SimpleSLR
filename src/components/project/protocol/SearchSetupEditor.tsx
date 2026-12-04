"use client";

import { useCallback, useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { parseSearchString, type ParseResult } from "@/lib/parseSearchString";
import { hydrateConfig } from "@/lib/searchQuery";
import { announceProtocolChange, useProtocolRefresh } from "@/lib/protocolSync";
import { card } from "@/lib/ui";
import type { SearchConfig } from "@/lib/types";

const inputCls =
  "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
const primaryBtn =
  "rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300";
const ghostBtn =
  "rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

/**
 * The search string builder and the search limits. The same editor
 * sits on the Discovery page and in Settings > Review protocol. The
 * parent holds the config (Discovery turns it into per-database
 * queries as you type); the editor saves it and reloads it when the
 * other view saves.
 */
export default function SearchSetupEditor({
  projectId,
  config,
  onConfigChange,
  readOnly = false,
}: {
  projectId: string;
  config: SearchConfig;
  onConfigChange: (next: SearchConfig) => void;
  readOnly?: boolean;
}) {
  const from = useId();
  const [dirty, setDirty] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [termInputs, setTermInputs] = useState<Record<number, string>>({});
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(
    null
  );

  const reload = useCallback(async () => {
    if (dirty) return;
    const { data } = await createClient()
      .from("projects")
      .select("search_config")
      .eq("id", projectId)
      .maybeSingle();
    if (data) onConfigChange(hydrateConfig(data.search_config));
  }, [dirty, projectId, onConfigChange]);
  useProtocolRefresh(projectId, ["search"], reload, from);

  function updateConfig(next: SearchConfig) {
    if (readOnly) return;
    onConfigChange(next);
    setDirty(true);
    setNotice(null);
  }

  function addTerm(groupIdx: number) {
    const term = (termInputs[groupIdx] ?? "").trim();
    if (!term) return;
    const groups = config.groups.map((g, i) =>
      i === groupIdx ? { terms: [...g.terms, term] } : g
    );
    updateConfig({ ...config, groups });
    setTermInputs({ ...termInputs, [groupIdx]: "" });
  }

  function removeTerm(groupIdx: number, termIdx: number) {
    const groups = config.groups.map((g, i) =>
      i === groupIdx ? { terms: g.terms.filter((_, j) => j !== termIdx) } : g
    );
    updateConfig({ ...config, groups });
  }

  function addGroup() {
    updateConfig({ ...config, groups: [...config.groups, { terms: [] }] });
  }

  function removeGroup(groupIdx: number) {
    const groups = config.groups.filter((_, i) => i !== groupIdx);
    updateConfig({ ...config, groups: groups.length ? groups : [{ terms: [] }] });
  }

  function runParse() {
    setParsed(parseSearchString(pasteText));
  }

  function applyParsed(mode: "replace" | "append") {
    if (!parsed || !parsed.ok) return;
    const groups =
      mode === "replace"
        ? parsed.groups
        : [
            ...config.groups.filter((g) => g.terms.length > 0),
            ...parsed.groups,
          ];
    updateConfig({ ...config, groups });
    setPasteOpen(false);
    setPasteText("");
    setParsed(null);
    setNotice({
      text: 'Search string applied to the builder. Review the groups, then click "Save search setup".',
    });
  }

  async function saveConfig() {
    setSavingConfig(true);
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("projects")
      .update({ search_config: config })
      .eq("id", projectId);
    setSavingConfig(false);
    if (upErr) {
      setNotice({ text: upErr.message, error: true });
      return;
    }
    setDirty(false);
    setNotice({ text: "Search setup saved for the whole team." });
    announceProtocolChange(projectId, "search", from);
  }

  return (
    <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
      {/* ---------------- Search string builder ---------------- */}
      <section className={`${card} mb-6`}>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            Search string
          </h2>
          <button
            onClick={() => {
              setPasteOpen(!pasteOpen);
              setParsed(null);
            }}
            className={`${ghostBtn} px-3 py-1 text-xs`}
          >
            {pasteOpen ? "Close paste box" : "Paste an existing string"}
          </button>
        </div>
        {notice && (
          <p
            className={`mb-4 rounded-lg border px-4 py-3 text-sm ${
              notice.error
                ? "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
                : "border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950 dark:text-teal-200"
            }`}
          >
            {notice.text}
          </p>
        )}
        <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          Concept groups are combined with AND; terms inside a group with OR.
          Phrases get quotes automatically; type * yourself for truncation
          (an asterisk matches any word ending).
        </p>

        {pasteOpen && (
          <div className="mb-4 rounded-lg border border-dashed border-zinc-300 p-4 dark:border-zinc-700">
            <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-400">
              Paste a boolean search string from a document or another
              database. Handles AND/OR/NOT in any case, parentheses, quoted
              phrases (including Word&apos;s curly quotes), and database
              wrappers like TITLE-ABS-KEY( ) or TS=( ). It becomes editable
              concept groups below.
            </p>
            <textarea
              className={`${inputCls} min-h-24 w-full font-mono text-xs`}
              placeholder={'("term one" OR "term two") AND (other* OR another)'}
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                setParsed(null);
              }}
            />
            <div className="mt-2 flex items-center gap-3">
              <button
                onClick={runParse}
                disabled={!pasteText.trim()}
                className={primaryBtn}
              >
                Parse
              </button>
            </div>

            {parsed && !parsed.ok && (
              <p className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
                {parsed.error}
              </p>
            )}

            {parsed && parsed.ok && (
              <div className="mt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  Preview: {parsed.groups.length} group(s)
                </p>
                <div className="mb-2 flex flex-col gap-2">
                  {parsed.groups.map((g, i) => (
                    <div
                      key={i}
                      className={`flex flex-wrap items-center gap-1 rounded-lg border p-2 ${
                        g.not
                          ? "border-red-300 dark:border-red-900"
                          : "border-zinc-200 dark:border-zinc-700"
                      }`}
                    >
                      <span className="mr-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                        {g.not ? "NOT" : `G${i + 1}`}
                      </span>
                      {g.terms.map((t, ti) => (
                        <span
                          key={ti}
                          className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
                {parsed.warnings.length > 0 && (
                  <ul className="mb-3 flex flex-col gap-1">
                    {parsed.warnings.map((w, i) => (
                      <li
                        key={i}
                        className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                      >
                        {w}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex gap-2">
                  <button onClick={() => applyParsed("replace")} className={primaryBtn}>
                    Replace current groups
                  </button>
                  <button onClick={() => applyParsed("append")} className={ghostBtn}>
                    Add below current groups
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {config.groups.map((group, gi) => (
          <div key={gi}>
            {gi > 0 && (
              <p className="my-2 text-center text-xs font-bold tracking-widest text-zinc-500 dark:text-zinc-400">
                {group.not ? "AND NOT" : "AND"}
              </p>
            )}
            <div
              className={`rounded-lg border p-3 ${
                group.not
                  ? "border-red-300 dark:border-red-900"
                  : "border-zinc-200 dark:border-zinc-700"
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  {group.not ? `Excluded terms (NOT)` : `Concept ${gi + 1}`}
                </span>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1 text-xs text-zinc-600 dark:text-zinc-400">
                    <input
                      type="checkbox"
                      checked={Boolean(group.not)}
                      onChange={(e) => {
                        const groups = config.groups.map((g, i) =>
                          i === gi ? { ...g, not: e.target.checked } : g
                        );
                        updateConfig({ ...config, groups });
                      }}
                    />
                    NOT (exclude these)
                  </label>
                  {config.groups.length > 1 && (
                    <button
                      onClick={() => removeGroup(gi)}
                      className="text-xs text-zinc-500 dark:text-zinc-400 underline underline-offset-2 hover:text-red-600"
                    >
                      remove group
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {group.terms.map((t, ti) => (
                  <span
                    key={ti}
                    className="flex items-center gap-1 rounded-full bg-zinc-100 px-3 py-1 text-sm text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {t}
                    <button
                      onClick={() => removeTerm(gi, ti)}
                      className="text-zinc-500 dark:text-zinc-400 hover:text-red-600"
                      aria-label={`Remove ${t}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addTerm(gi);
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    className={`${inputCls} h-8 w-56 py-0`}
                    placeholder={
                      group.terms.length === 0
                        ? "First term"
                        : "OR another term..."
                    }
                    value={termInputs[gi] ?? ""}
                    onChange={(e) =>
                      setTermInputs({ ...termInputs, [gi]: e.target.value })
                    }
                  />
                  <button type="submit" className={`${ghostBtn} px-3 py-1`}>
                    Add
                  </button>
                </form>
              </div>
            </div>
          </div>
        ))}

        <div className="mt-3 flex flex-wrap items-center gap-4">
          <button onClick={addGroup} className={ghostBtn}>
            + Concept group (AND)
          </button>
          <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-700 dark:text-zinc-300">
            <span className="font-medium">Search in:</span>
            {(["title", "abstract", "keywords"] as const).map((f) => (
              <label
                key={f}
                className={`flex items-center gap-1 ${config.fields.fullRecord ? "opacity-40" : ""}`}
              >
                <input
                  type="checkbox"
                  disabled={config.fields.fullRecord}
                  checked={config.fields[f]}
                  onChange={(e) =>
                    updateConfig({
                      ...config,
                      fields: { ...config.fields, [f]: e.target.checked },
                    })
                  }
                />
                {f}
              </label>
            ))}
            <label
              className="flex items-center gap-1 border-l border-zinc-200 pl-3 dark:border-zinc-700"
              title="Searches every field the database indexes (Scopus ALL, WoS ALL=, IEEE All Metadata). Broader but noisier than title/abstract/keywords."
            >
              <input
                type="checkbox"
                checked={config.fields.fullRecord}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    fields: { ...config.fields, fullRecord: e.target.checked },
                  })
                }
              />
              entire record (overrides the three)
            </label>
          </div>
        </div>
      </section>

      {/* ---------------- Search limits ---------------- */}
      <section className={`${card} mb-6`}>
        <h2 className="mb-1 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          Search limits
        </h2>
        <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          Eligibility criteria applied while gathering sources. Set them here
          once, apply them in each database&apos;s own filter UI, and report
          them in your methods section.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Languages
            <input
              className={inputCls}
              placeholder="e.g. English, German"
              value={config.limits.languages}
              onChange={(e) =>
                updateConfig({
                  ...config,
                  limits: { ...config.limits, languages: e.target.value },
                })
              }
            />
          </label>
          <div className="flex gap-3">
            <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Year from
              <input
                type="number"
                className={inputCls}
                placeholder="any"
                value={config.limits.yearFrom ?? ""}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    limits: {
                      ...config.limits,
                      yearFrom: e.target.value ? parseInt(e.target.value, 10) : null,
                    },
                  })
                }
              />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Year to
              <input
                type="number"
                className={inputCls}
                placeholder="present"
                value={config.limits.yearTo ?? ""}
                onChange={(e) =>
                  updateConfig({
                    ...config,
                    limits: {
                      ...config.limits,
                      yearTo: e.target.value ? parseInt(e.target.value, 10) : null,
                    },
                  })
                }
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300 sm:col-span-2">
            Publication types
            <input
              className={inputCls}
              placeholder="e.g. journal articles, conference papers, book chapters"
              value={config.limits.pubTypes}
              onChange={(e) =>
                updateConfig({
                  ...config,
                  limits: { ...config.limits, pubTypes: e.target.value },
                })
              }
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300 sm:col-span-2">
            Notes on the search strategy
            <textarea
              className={`${inputCls} min-h-16`}
              placeholder="Anything future you (or your methods section) should know"
              value={config.limits.notes}
              onChange={(e) =>
                updateConfig({
                  ...config,
                  limits: { ...config.limits, notes: e.target.value },
                })
              }
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            onClick={saveConfig}
            disabled={savingConfig || !dirty || readOnly}
            className={primaryBtn}
          >
            {savingConfig ? "Saving..." : dirty ? "Save search setup" : "Saved"}
          </button>
          {readOnly && (
            <span className="text-xs text-zinc-600 dark:text-zinc-400">
              Project owners edit the search setup.
            </span>
          )}
        </div>
      </section>
    </fieldset>
  );
}
