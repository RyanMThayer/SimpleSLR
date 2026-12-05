"use client";

import { useMemo, useState } from "react";
import { Cite } from "@/components/MethodSources";
import { btnSecondary } from "@/lib/ui";
import {
  cellKey,
  conceptDimension,
  crossTab,
  crossTabCsv,
  fieldDimension,
  tabulable,
  type Dimension,
} from "@/lib/crosstab";
import type { Concept, ExtractionField, ExtractionValue } from "@/lib/types";

const selectCls =
  "rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";

/**
 * Report section: included studies counted by two dimensions at once,
 * the categorical extraction fields and the concepts of the concept
 * matrix, in the manner of a matrix coding query (Bandara et al.,
 * 2015). Presentational: the Report loads the data.
 */
export default function CrossTabSection({
  className,
  projectId,
  fields,
  finals,
  concepts,
  membership,
  studies,
  onDownload,
}: {
  className: string;
  projectId: string;
  fields: ExtractionField[];
  /** Final extraction values keyed "recordId:fieldId". */
  finals: Map<string, ExtractionValue>;
  concepts: Concept[];
  membership: { record_id: string; concept_id: string }[];
  /** Included studies with final values, and their APA-style labels. */
  studies: { id: string; label: string }[];
  onDownload: (filename: string, csv: string) => void;
}) {
  const dims = useMemo(() => {
    const out: Dimension[] = fields
      .filter(tabulable)
      .map((f) => fieldDimension(f, finals));
    if (concepts.length > 0) out.push(conceptDimension(concepts, membership));
    return out;
  }, [fields, finals, concepts, membership]);

  const [rowKey, setRowKey] = useState<string | null>(null);
  const [colKey, setColKey] = useState<string | null>(null);
  const rowDim = dims.find((d) => d.key === rowKey) ?? dims[0];
  const colDim =
    dims.find((d) => d.key === colKey && d.key !== rowDim?.key) ??
    dims.find((d) => d.key !== rowDim?.key);

  const labelOf = useMemo(
    () => new Map(studies.map((s) => [s.id, s.label])),
    [studies]
  );
  const table = useMemo(
    () =>
      rowDim && colDim
        ? crossTab(rowDim, colDim, studies.map((s) => s.id))
        : null,
    [rowDim, colDim, studies]
  );

  if (!rowDim || !colDim || !table) return null;

  const th = "px-2 py-1.5 font-medium text-zinc-500 dark:text-zinc-400";
  return (
    <section className={className}>
      <h2 className="mb-1 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
        Cross-tabulation
      </h2>
      <p className="mb-3 text-sm text-zinc-600 print:hidden dark:text-zinc-400">
        Included studies counted by two dimensions at once, as in the
        matrix coding query of{" "}
        <Cite ids={["bandara2015"]} narrative location="p. 185" projectId={projectId} />
        . Choice fields of the extraction form and the concepts of the
        concept matrix can be crossed; a study with several choices or
        concepts counts in each. Hover a count to see its studies.
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-zinc-700 print:hidden dark:text-zinc-300">
        <label className="flex items-center gap-2">
          Rows
          <select
            value={rowDim.key}
            onChange={(e) => setRowKey(e.target.value)}
            className={selectCls}
          >
            {dims.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          Columns
          <select
            value={colDim.key}
            onChange={(e) => setColKey(e.target.value)}
            className={selectCls}
          >
            {dims
              .filter((d) => d.key !== rowDim.key)
              .map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
          </select>
        </label>
        <button
          onClick={() =>
            onDownload(
              `crosstab-${rowDim.label}-by-${colDim.label}`
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-") + ".csv",
              crossTabCsv(table, rowDim.label, colDim.label)
            )
          }
          disabled={table.studies === 0}
          className={btnSecondary}
        >
          Download (CSV)
        </button>
      </div>
      {table.studies === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          No included study has values for both {rowDim.label} and{" "}
          {colDim.label} yet.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm tabular-nums">
              <thead>
                <tr className="border-b border-zinc-300 text-left dark:border-zinc-700">
                  <th className={`py-1.5 pr-3 ${th.replace("px-2 ", "")}`}>
                    {rowDim.label} \ {colDim.label}
                  </th>
                  {table.cols.map((c) => (
                    <th key={c} className={`${th} text-right`}>
                      {c}
                    </th>
                  ))}
                  <th className={`${th} text-right`}>Studies</th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => (
                  <tr key={r} className="border-b border-zinc-100 dark:border-zinc-800">
                    <td className="py-1.5 pr-3 text-zinc-800 dark:text-zinc-200">{r}</td>
                    {table.cols.map((c) => {
                      const ids = table.cells.get(cellKey(r, c)) ?? [];
                      return (
                        <td
                          key={c}
                          title={
                            ids.length > 0
                              ? ids.map((id) => labelOf.get(id) ?? "").join("\n")
                              : undefined
                          }
                          className={`px-2 py-1.5 text-right ${
                            ids.length > 0
                              ? "text-zinc-800 dark:text-zinc-200"
                              : "text-zinc-400 dark:text-zinc-600"
                          }`}
                        >
                          {ids.length}
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5 text-right font-medium text-zinc-800 dark:text-zinc-200">
                      {table.rowTotals.get(r)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-zinc-200 font-medium dark:border-zinc-700">
                  <td className="py-1.5 pr-3 text-zinc-900 dark:text-zinc-50">Studies</td>
                  {table.cols.map((c) => (
                    <td key={c} className="px-2 py-1.5 text-right text-zinc-900 dark:text-zinc-50">
                      {table.colTotals.get(c)}
                    </td>
                  ))}
                  <td className="px-2 py-1.5 text-right text-zinc-900 dark:text-zinc-50">
                    {table.studies}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
            {table.studies} of {studies.length}{" "}
            {studies.length === 1 ? "study" : "studies"} have a value on
            both dimensions
            {table.missing > 0
              ? `; ${table.missing} without one are left out`
              : ""}
            . Totals count studies, so they can be lower than the sum
            of a row when a study holds several categories.
          </p>
        </>
      )}
    </section>
  );
}
