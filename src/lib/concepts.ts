import { buildCsv } from "./export";
import type {
  AuditEvent,
  Concept,
  ConceptExcerpt,
  ConceptTag,
  MemoKind,
  RecordRow,
  SearchGroup,
} from "./types";

/**
 * Helpers for the Webster and Watson concept matrix. Pure functions,
 * unit tested outside the app.
 */

/**
 * Clean a passage pasted from a PDF viewer: rejoin words hyphenated
 * across line breaks, turn remaining line breaks into spaces, collapse
 * runs of whitespace.
 */
export function cleanQuote(raw: string): string {
  return raw
    .replace(/-\s*\r?\n\s*/g, "")
    .replace(/\s*\r?\n\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Starting concept labels from the Discovery search's concept groups
 * (NOT groups excluded). These are proto concepts only; the real set
 * emerges and is revised while reading.
 */
export function seedLabels(groups: SearchGroup[]): string[] {
  const out: string[] = [];
  for (const g of groups) {
    if (g.not) continue;
    const terms = (g.terms ?? []).map((t) => t.trim()).filter(Boolean);
    if (terms.length === 0) continue;
    const label = terms.slice(0, 3).join(" / ");
    out.push(label.length > 60 ? `${label.slice(0, 57)}...` : label);
  }
  return out;
}

/**
 * The concept matrix as CSV: papers as rows, concepts as columns.
 * A cell holds the unit of analysis when one was recorded, otherwise
 * an x for plain membership.
 */
export function buildMatrixCsv(
  records: RecordRow[],
  concepts: Concept[],
  tags: ConceptTag[]
): string {
  const byKey = new Map<string, ConceptTag>();
  for (const t of tags) byKey.set(`${t.record_id}:${t.concept_id}`, t);
  const header = [
    "Title",
    "Authors",
    "Year",
    ...concepts.map((c) => c.label),
  ];
  const rows = records.map((r) => [
    r.title,
    r.authors,
    r.year,
    ...concepts.map((c) => {
      const t = byKey.get(`${r.id}:${c.id}`);
      if (!t) return "";
      return t.unit?.trim() ? t.unit.trim() : "x";
    }),
  ]);
  return buildCsv(header, rows);
}

/** All evidence passages as CSV, for the writing phase. */
export function buildExcerptsCsv(
  records: RecordRow[],
  concepts: Concept[],
  excerpts: ConceptExcerpt[],
  /** Excerpt id to its AI origin (e.g. "AI suggested (Claude Opus
   * 5.5), accepted by Ana"); excerpts not in the map were coded by a
   * person. When omitted, the Origin column is left out. */
  aiOrigin?: Map<string, string>
): string {
  const recById = new Map(records.map((r) => [r.id, r]));
  const conById = new Map(concepts.map((c) => [c.id, c]));
  const rows = excerpts
    .filter((e) => recById.has(e.record_id) && conById.has(e.concept_id))
    .map((e) => {
      const r = recById.get(e.record_id)!;
      return [
        conById.get(e.concept_id)!.label,
        r.title,
        r.authors,
        r.year,
        e.page,
        e.quote,
        ...(aiOrigin ? [aiOrigin.get(e.id) ?? "researcher"] : []),
      ];
    })
    .sort((a, b) =>
      String(a[0]).localeCompare(String(b[0])) ||
      String(a[1]).localeCompare(String(b[1]))
    );
  return buildCsv(
    [
      "Concept",
      "Title",
      "Authors",
      "Year",
      "Page",
      "Quote",
      ...(aiOrigin ? ["Origin"] : []),
    ],
    rows
  );
}

// ------------------------------------------------------------------
// Concept hierarchy, codebook and memos (migration 0045), after
// Bandara et al. (2015): parent and child categories (p. 170), a
// coding manual of names, definitions or rules, and examples (p. 177),
// and dated memos for the uses in Appendix C (p. 201).
// ------------------------------------------------------------------

/** A concept in tree order, with its depth (0 = top level). */
export type ConceptNode = { concept: Concept; depth: number };

/**
 * Concepts in tree order: each parent followed by its children, both
 * ordered by position, then creation. A concept whose parent is
 * missing is treated as top level.
 */
export function treeOrder(concepts: Concept[]): ConceptNode[] {
  const ids = new Set(concepts.map((c) => c.id));
  const kids = new Map<string | null, Concept[]>();
  for (const c of concepts) {
    const p = c.parent_id && ids.has(c.parent_id) ? c.parent_id : null;
    const list = kids.get(p) ?? [];
    list.push(c);
    kids.set(p, list);
  }
  const cmp = (a: Concept, b: Concept) =>
    a.position - b.position || a.created_at.localeCompare(b.created_at);
  const out: ConceptNode[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const c of [...(kids.get(parent) ?? [])].sort(cmp)) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push({ concept: c, depth });
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  // A cycle the database should have prevented: list what is left.
  for (const c of [...concepts].sort(cmp)) {
    if (!seen.has(c.id)) out.push({ concept: c, depth: 0 });
  }
  return out;
}

/** Ids of a concept and every concept below it. */
export function descendantIds(concepts: Concept[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of concepts) {
      if (c.parent_id && out.has(c.parent_id) && !out.has(c.id)) {
        out.add(c.id);
        grew = true;
      }
    }
  }
  return out;
}

/** "Parent > Child" path of a concept's labels. */
export function conceptPath(concepts: Concept[], id: string): string {
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const parts: string[] = [];
  let cur = byId.get(id);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    parts.unshift(cur.label);
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
  }
  return parts.join(" > ");
}

/** The memo uses listed by Bandara et al. (2015, p. 201). */
export const MEMO_KINDS: { id: MemoKind; label: string; hint: string }[] = [
  {
    id: "diary",
    label: "Project diary",
    hint: "How the analysis is run day to day, such as which concepts were created and which papers were added.",
  },
  {
    id: "definition",
    label: "Definition",
    hint: "A concept's definition and how it changes over time, or how definitions compare.",
  },
  {
    id: "concept",
    label: "Concept development",
    hint: "How you came to understand a concept, where it was first found, and your interpretation of it.",
  },
  {
    id: "theory",
    label: "Theory development",
    hint: "How the literature fits with theories you have read about.",
  },
];

export function memoKindLabel(kind: MemoKind): string {
  return MEMO_KINDS.find((k) => k.id === kind)?.label ?? kind;
}

function exampleCitation(r: RecordRow | undefined, page: number | null): string {
  if (!r) return page !== null ? `p. ${page}` : "";
  const bits = [r.title, r.year !== null ? String(r.year) : null, page !== null ? `p. ${page}` : null];
  return bits.filter(Boolean).join(", ");
}

/**
 * The codebook as CSV: one row per concept in tree order, with the
 * coding manual's category name, definition, rules for assigning it
 * and examples (quotes marked as codebook examples), plus its parent
 * and how many papers carry it.
 */
export function buildCodebookCsv(
  concepts: Concept[],
  excerpts: ConceptExcerpt[],
  records: RecordRow[],
  tags: ConceptTag[]
): string {
  const recById = new Map(records.map((r) => [r.id, r]));
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const papers = new Map<string, number>();
  for (const t of tags) papers.set(t.concept_id, (papers.get(t.concept_id) ?? 0) + 1);
  const rows = treeOrder(concepts).map(({ concept: c, depth }) => {
    const examples = excerpts
      .filter((e) => e.concept_id === c.id && e.is_example)
      .map((e) => {
        const where = exampleCitation(recById.get(e.record_id), e.page);
        return `"${e.quote}"${where ? ` (${where})` : ""}`;
      })
      .join("\n");
    return [
      c.label,
      c.parent_id ? byId.get(c.parent_id)?.label ?? "" : "",
      depth + 1,
      c.description ?? "",
      c.coding_rules ?? "",
      examples,
      papers.get(c.id) ?? 0,
    ];
  });
  return buildCsv(
    ["Concept", "Parent concept", "Level", "Definition", "Rules for assigning", "Examples", "Papers"],
    rows
  );
}

export type ConceptLogRow = {
  time: string;
  event: string;
  concept: string;
  change: string;
  by: string;
};

const FIELD_NAMES: [string, string][] = [
  ["label", "name"],
  ["description", "definition"],
  ["coding_rules", "rules"],
  ["parent_id", "parent"],
];

/**
 * The history of the codebook from the audit trail: concepts created,
 * renamed, redefined, moved, merged and deleted, oldest first.
 * Concept changes made before migration 0045 were not recorded.
 */
export function buildConceptLog(
  audit: AuditEvent[],
  nameOf: (uid: string | null | undefined) => string
): ConceptLogRow[] {
  const events = audit
    .filter((e) => e.entity === "concept")
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  // Labels as they stood, so a parent or merge target that was later
  // renamed or deleted still reads sensibly.
  const label = new Map<string, string>();
  const val = (v: unknown) => (typeof v === "string" ? v : "");
  const show = (field: string, v: unknown) => {
    if (field === "parent_id") return val(v) ? label.get(val(v)) ?? "a deleted concept" : "top level";
    return val(v) ? `"${val(v)}"` : "empty";
  };
  const rows: ConceptLogRow[] = [];
  for (const e of events) {
    const o = e.old_value ?? {};
    const n = e.new_value ?? {};
    const id = val(n.id) || val(o.id);
    const time = e.created_at.replace(/\.\d+/, "").replace(/\+00:00$/, "Z");
    const by = nameOf(e.actor);
    if (e.action === "insert") {
      label.set(id, val(n.label));
      const extra = FIELD_NAMES.filter(([f]) => f !== "label" && val(n[f])).map(
        ([f, name]) => `${name}: ${show(f, n[f])}`
      );
      rows.push({ time, event: "created", concept: val(n.label), change: extra.join("; "), by });
    } else if (e.action === "update") {
      const changes = FIELD_NAMES.filter(([f]) => val(o[f]) !== val(n[f])).map(
        ([f, name]) => `${name} changed from ${show(f, o[f])} to ${show(f, n[f])}`
      );
      label.set(id, val(n.label));
      rows.push({ time, event: "changed", concept: val(o.label), change: changes.join("; "), by });
    } else {
      const into = val(n.merged_into);
      rows.push({
        time,
        event: into ? "merged" : "deleted",
        concept: val(o.label),
        change: into ? `merged into ${label.get(into) ?? "another concept"}` : "",
        by,
      });
    }
  }
  return rows;
}

export function buildConceptLogCsv(rows: ConceptLogRow[]): string {
  return buildCsv(
    ["Time", "Event", "Concept", "Change", "By"],
    rows.map((r) => [r.time, r.event, r.concept, r.change, r.by])
  );
}
