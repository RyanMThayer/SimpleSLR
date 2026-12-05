import { buildCsv } from "./export";
import type {
  Concept,
  ExtractionField,
  ExtractionValue,
} from "./types";

/**
 * Cross-tabulation of included studies on the Report, in the manner
 * of a matrix coding query (Bandara et al., 2015, p. 185, Appendix C):
 * how many studies fall in each combination of two dimensions, for
 * example research methodology by epistemology, or a categorical
 * extraction field by the concepts coded in the concept matrix.
 * Descriptive only. A study counts once per category it holds, so a
 * study with several choices or concepts appears in several cells.
 */

export const NOT_REPORTED = "Not reported";

export type Dimension = {
  /** "field:<id>" or "concepts". */
  key: string;
  label: string;
  categories: string[];
  /** Categories a study holds on this dimension (empty = no answer). */
  of: (recordId: string) => string[];
};

/** Extraction fields that can be cross-tabulated: the choice kinds. */
export function tabulable(f: ExtractionField): boolean {
  return f.kind === "single" || f.kind === "multi" || f.kind === "yes_no";
}

/**
 * A categorical extraction field as a dimension, over final values
 * only (the team's, or the consensus after independent extraction).
 * Values outside the field's current options keep their own category
 * so nothing recorded silently disappears.
 */
export function fieldDimension(
  field: ExtractionField,
  finals: Map<string, ExtractionValue>
): Dimension {
  const base =
    field.kind === "yes_no" ? ["Yes", "No"] : [...field.options];
  const of = (recordId: string): string[] => {
    const row = finals.get(`${recordId}:${field.id}`);
    if (!row) return [];
    if (row.not_reported) return [NOT_REPORTED];
    const v = row.value;
    if (typeof v === "boolean") return [v ? "Yes" : "No"];
    if (Array.isArray(v)) return v.filter((x) => x.trim() !== "");
    if (typeof v === "string" && v.trim()) return [v.trim()];
    if (typeof v === "number") return [String(v)];
    return [];
  };
  const extra = new Set<string>();
  for (const row of finals.values()) {
    if (row.field_id !== field.id) continue;
    for (const c of of(row.record_id)) {
      if (!base.includes(c) && c !== NOT_REPORTED) extra.add(c);
    }
  }
  return {
    key: `field:${field.id}`,
    label: field.label,
    categories: [...base, ...[...extra].sort(), NOT_REPORTED],
    of,
  };
}

/**
 * The concept matrix as a dimension: a study holds a concept when it
 * is ticked in the matrix or has a coded excerpt for it, as in the
 * reading room.
 */
export function conceptDimension(
  concepts: Concept[],
  membership: { record_id: string; concept_id: string }[]
): Dimension {
  const byRecord = new Map<string, Set<string>>();
  for (const m of membership) {
    const set = byRecord.get(m.record_id) ?? new Set<string>();
    set.add(m.concept_id);
    byRecord.set(m.record_id, set);
  }
  const ordered = [...concepts].sort((a, b) => a.position - b.position);
  return {
    key: "concepts",
    label: "Concepts",
    categories: ordered.map((c) => c.label),
    of: (recordId) => {
      const set = byRecord.get(recordId);
      if (!set) return [];
      return ordered.filter((c) => set.has(c.id)).map((c) => c.label);
    },
  };
}

export type CrossTab = {
  rows: string[];
  cols: string[];
  /** Studies per cell, keyed "row\u0000col". */
  cells: Map<string, string[]>;
  rowTotals: Map<string, number>;
  colTotals: Map<string, number>;
  /** Studies that hold a category on both dimensions. */
  studies: number;
  /** Studies left out because one dimension has no answer. */
  missing: number;
};

export const cellKey = (r: string, c: string) => `${r}\u0000${c}`;

export function crossTab(
  rowDim: Dimension,
  colDim: Dimension,
  recordIds: string[]
): CrossTab {
  const cells = new Map<string, string[]>();
  const rowStudies = new Map<string, Set<string>>();
  const colStudies = new Map<string, Set<string>>();
  let studies = 0;
  let missing = 0;
  for (const id of recordIds) {
    const rs = [...new Set(rowDim.of(id))];
    const cs = [...new Set(colDim.of(id))];
    if (rs.length === 0 || cs.length === 0) {
      missing++;
      continue;
    }
    studies++;
    for (const r of rs) {
      for (const c of cs) {
        const k = cellKey(r, c);
        cells.set(k, [...(cells.get(k) ?? []), id]);
      }
      const set = rowStudies.get(r) ?? new Set<string>();
      set.add(id);
      rowStudies.set(r, set);
    }
    for (const c of cs) {
      const set = colStudies.get(c) ?? new Set<string>();
      set.add(id);
      colStudies.set(c, set);
    }
  }
  // Keep the dimension's category order; drop empty categories so the
  // table stays readable.
  const rows = rowDim.categories.filter((r) => rowStudies.has(r));
  const cols = colDim.categories.filter((c) => colStudies.has(c));
  return {
    rows,
    cols,
    cells,
    rowTotals: new Map(rows.map((r) => [r, rowStudies.get(r)!.size])),
    colTotals: new Map(cols.map((c) => [c, colStudies.get(c)!.size])),
    studies,
    missing,
  };
}

export function crossTabCsv(
  t: CrossTab,
  rowLabel: string,
  colLabel: string
): string {
  return buildCsv(
    [`${rowLabel} \\ ${colLabel}`, ...t.cols, "Studies"],
    [
      ...t.rows.map((r) => [
        r,
        ...t.cols.map((c) => t.cells.get(cellKey(r, c))?.length ?? 0),
        t.rowTotals.get(r) ?? 0,
      ]),
      ["Studies", ...t.cols.map((c) => t.colTotals.get(c) ?? 0), t.studies],
    ]
  );
}
