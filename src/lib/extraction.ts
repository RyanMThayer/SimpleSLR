import { landisKoch } from "./kappa";
import { shortLabel } from "./snowballGraph";
import type {
  ExtractionField,
  ExtractionFieldKind,
  ExtractionMode,
  ExtractionStatus,
  ExtractionValue,
  ExtractionValueData,
} from "./types";

/**
 * Structured data extraction (migration 0044). The procedure follows
 * Kitchenham and Charters (2007, section 6.4): a form designed around
 * the review questions and piloted on a sample of studies, extraction
 * by one researcher, by an extractor and a checker, or independently
 * by two or more researchers whose disagreements are resolved by
 * consensus. The Report turns the final values into a
 * characteristics-of-included-studies table (PRISMA 2020 items 10b
 * and 17). Value rows with extractor_id null are the team's final
 * values in every mode.
 */

export const KIND_LABELS: Record<ExtractionFieldKind, string> = {
  text: "Short text",
  long_text: "Long text",
  single: "One choice",
  multi: "Several choices",
  number: "Number",
  yes_no: "Yes or no",
};

export const MODE_LABELS: Record<ExtractionMode, string> = {
  single: "One extractor",
  checker: "Extractor and checker",
  independent: "Independent dual extraction",
};

/** Kinds whose answers are categories, so agreement can be kappa. */
export function isCategorical(kind: ExtractionFieldKind): boolean {
  return kind === "single" || kind === "yes_no";
}

export function kindHasOptions(kind: ExtractionFieldKind): boolean {
  return kind === "single" || kind === "multi";
}

export type ExtractionPresetField = {
  label: string;
  definition: string | null;
  kind: ExtractionFieldKind;
  options?: string[];
  /** The source this field follows, as a reference id and passage. */
  source: { id: string; where: string };
};

/**
 * Starter form. It reproduces one published list whole, with nothing
 * added: the 14 dimensions of the pre-coding scheme Bandara et al.
 * (2015, Figure 2, p. 167) present as appropriate for most IS
 * literature reviews, in their order, plus the space for additional
 * notes Kitchenham and Charters (2007, section 6.4.2) list among the
 * standard information of every form (the other standard items,
 * reviewer, date and bibliographic details, SimpleSLR records
 * itself). Definitions follow the authors' description of each
 * dimension (pp. 168-169). Research methodology and epistemology are
 * single choice with the categories listed on p. 168; everything else
 * is free text, as the paper gives no categories for it. Domain
 * fields such as country or government level are added by the team
 * from its review questions (Kitchenham and Charters 2007, 6.4.1).
 */
const BANDARA = { id: "bandara2015", where: "Figure 2, pp. 167-169" };

const BANDARA_DIMENSIONS: Omit<ExtractionPresetField, "source">[] = [
  {
    label: "Definitions",
    definition: "How the study defines the topic under investigation.",
    kind: "long_text",
  },
  {
    label: "Key characteristics",
    definition:
      "Characteristics the study gives the topic that position it and set it apart from similar topics. Add sub-categories where needed.",
    kind: "long_text",
  },
  {
    label: "Objectives",
    definition:
      "The objectives of the phenomenon studied, from a research or a practical view: why it is pursued.",
    kind: "long_text",
  },
  {
    label: "Historical analysis",
    definition: "What the study shows about the roots of the topic and past trends.",
    kind: "long_text",
  },
  {
    label: "Antecedents",
    definition: "Antecedents or requirements of the phenomenon reported in the study.",
    kind: "long_text",
  },
  {
    label: "Success factors",
    definition: "Success factors reported in the study.",
    kind: "long_text",
  },
  {
    label: "Challenges",
    definition: "Challenges related to the topic reported in the study.",
    kind: "long_text",
  },
  {
    label: "Consequences",
    definition: "Consequences of the phenomenon reported in the study, such as those of an implementation.",
    kind: "long_text",
  },
  {
    label: "Research methodologies",
    definition:
      "The strategy of inquiry used to answer the research question.",
    kind: "single",
    options: ["Quantitative", "Qualitative", "Mixed", "Design science", "Conceptual"],
  },
  {
    label: "Research methods",
    definition:
      "The research methods used, for example survey, experiment, case study or ethnography.",
    kind: "long_text",
  },
  {
    label: "Epistemologies",
    definition: "The epistemological perspective of the study: its authors' beliefs about knowledge.",
    kind: "single",
    options: ["Post-positivist", "Positivist", "Interpretive", "Critical"],
  },
  {
    label: "Theories",
    definition: "The theories the study applies.",
    kind: "long_text",
  },
  {
    label: "Contexts of studies",
    definition:
      "The concrete context of the study, such as its setting, industry sector and timeframe. Which aspects to record depends on the review's goals.",
    kind: "long_text",
  },
  {
    label: "Future work",
    definition:
      "Directions for future research the study states, usually in its last section.",
    kind: "long_text",
  },
];

export const STARTER_FORM: ExtractionPresetField[] = [
  ...BANDARA_DIMENSIONS.map((f) => ({ ...f, source: BANDARA })),
  {
    label: "Notes",
    definition: "Space for additional notes on the study.",
    kind: "long_text",
    source: { id: "kitchenham2007", where: "section 6.4.2" },
  },
];

export const STARTER_FORM_REFS = ["bandara2015", "kitchenham2007"];

/** The starter field with this name, if any (case and spacing ignored). */
export function presetFieldFor(label: string): ExtractionPresetField | undefined {
  const k = normLabel(label);
  return STARTER_FORM.find((p) => normLabel(p.label) === k);
}

export function normLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Starter fields not yet on the form, matched by name. */
export function missingPresetFields(
  existing: { label: string }[]
): ExtractionPresetField[] {
  const have = new Set(existing.map((f) => normLabel(f.label)));
  return STARTER_FORM.filter((p) => !have.has(normLabel(p.label)));
}

/** True when a value holds nothing (and is not marked not reported). */
export function isBlank(v: ExtractionValueData | undefined): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

/** A row counts as answered when it has a value or says not reported. */
export function isAnswered(row: Pick<ExtractionValue, "value" | "not_reported"> | undefined): boolean {
  if (!row) return false;
  return row.not_reported || !isBlank(row.value);
}

/** Display and CSV text for a value. */
export function formatValue(
  row: Pick<ExtractionValue, "value" | "not_reported"> | undefined
): string {
  if (!row) return "";
  if (row.not_reported) return "Not reported";
  const v = row.value;
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.join("; ");
  return String(v).trim();
}

/** Comparison key: case, spacing and choice order do not count. */
export function valueKey(
  row: Pick<ExtractionValue, "value" | "not_reported"> | undefined
): string {
  if (!row) return "";
  if (row.not_reported) return "\u0000nr";
  const v = row.value;
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) {
    return v
      .map((x) => x.trim().toLowerCase())
      .sort()
      .join("\u0001");
  }
  return String(v).trim().replace(/\s+/g, " ").toLowerCase();
}

// ------------------------------------------------------------------
// Agreement between independent extractors
// ------------------------------------------------------------------

/** Cohen's kappa for two fixed raters over any set of categories. */
export function cohenCategorical(pairs: [string, string][]): number | null {
  const n = pairs.length;
  if (n === 0) return null;
  const a = new Map<string, number>();
  const b = new Map<string, number>();
  let agree = 0;
  for (const [x, y] of pairs) {
    if (x === y) agree++;
    a.set(x, (a.get(x) ?? 0) + 1);
    b.set(y, (b.get(y) ?? 0) + 1);
  }
  const po = agree / n;
  let pe = 0;
  for (const [k, ca] of a) pe += (ca / n) * ((b.get(k) ?? 0) / n);
  if (1 - pe === 0) return null;
  return (po - pe) / (1 - pe);
}

/**
 * Fleiss' kappa over subjects that each carry the same number of
 * ratings, any set of categories.
 */
export function fleissCategorical(rows: string[][]): number | null {
  const N = rows.length;
  if (N === 0) return null;
  const n = rows[0].length;
  if (n < 2 || rows.some((r) => r.length !== n)) return null;
  const totals = new Map<string, number>();
  let sumPi = 0;
  for (const r of rows) {
    const counts = new Map<string, number>();
    for (const c of r) counts.set(c, (counts.get(c) ?? 0) + 1);
    let sq = 0;
    for (const [c, k] of counts) {
      sq += k * k;
      totals.set(c, (totals.get(c) ?? 0) + k);
    }
    sumPi += (sq - n) / (n * (n - 1));
  }
  const pBar = sumPi / N;
  let peBar = 0;
  for (const t of totals.values()) peBar += (t / (N * n)) ** 2;
  if (1 - peBar === 0) return null;
  return (pBar - peBar) / (1 - peBar);
}

export type FieldAgreement = {
  fieldId: string;
  /** Studies where at least two finished extractors answered. */
  studies: number;
  /** Share of those studies where every extractor gave the same answer. */
  agreement: number;
  /** Cohen's (two raters) or Fleiss' kappa, categorical fields only. */
  kappa: { statistic: "cohen" | "fleiss"; value: number | null } | null;
};

export type ExtractionAgreement = {
  /** Studies extracted by at least two reviewers. */
  studies: number;
  raters: number;
  /** Agreement over every compared field value. */
  overall: number | null;
  fields: FieldAgreement[];
};

/**
 * Agreement between independent extractors, computed from their own
 * value rows before consensus (the final values never enter it).
 * Only reviewers who marked a study extracted count for that study.
 */
export function extractionAgreement(input: {
  fields: ExtractionField[];
  values: ExtractionValue[];
  statuses: ExtractionStatus[];
  recordIds?: Set<string>;
}): ExtractionAgreement | null {
  const done = new Map<string, Set<string>>();
  for (const s of input.statuses) {
    if (s.step !== "extracted") continue;
    if (input.recordIds && !input.recordIds.has(s.record_id)) continue;
    const set = done.get(s.record_id) ?? new Set<string>();
    set.add(s.user_id);
    done.set(s.record_id, set);
  }
  const multi = [...done.entries()].filter(([, u]) => u.size >= 2);
  if (multi.length === 0) return null;

  const own = new Map<string, ExtractionValue>();
  for (const v of input.values) {
    if (v.extractor_id === null) continue;
    own.set(`${v.record_id}:${v.field_id}:${v.extractor_id}`, v);
  }

  const raters = new Set(multi.flatMap(([, u]) => [...u]));
  let compared = 0;
  let matched = 0;
  const fields: FieldAgreement[] = input.fields.map((f) => {
    const subjects: { rater: string; key: string }[][] = [];
    for (const [recordId, users] of multi) {
      const answers = [...users]
        .map((u) => ({ rater: u, row: own.get(`${recordId}:${f.id}:${u}`) }))
        .filter((a) => isAnswered(a.row))
        .map((a) => ({ rater: a.rater, key: valueKey(a.row) }));
      if (answers.length >= 2) subjects.push(answers);
    }
    const agreeing = subjects.filter((s) =>
      s.every((a) => a.key === s[0].key)
    ).length;
    compared += subjects.length;
    matched += agreeing;

    let kappa: FieldAgreement["kappa"] = null;
    if (isCategorical(f.kind) && subjects.length >= 2) {
      const fieldRaters = new Set(subjects.flatMap((s) => s.map((a) => a.rater)));
      if (fieldRaters.size === 2) {
        const [r1, r2] = [...fieldRaters].sort();
        const pairs = subjects.map(
          (s) =>
            [
              s.find((a) => a.rater === r1)!.key,
              s.find((a) => a.rater === r2)!.key,
            ] as [string, string]
        );
        kappa = { statistic: "cohen", value: cohenCategorical(pairs) };
      } else {
        // Same rule as screening: Fleiss over the modal rating count.
        const countOf = new Map<number, number>();
        for (const s of subjects) countOf.set(s.length, (countOf.get(s.length) ?? 0) + 1);
        const modal = [...countOf.entries()].sort(
          (a, b) => b[1] - a[1] || b[0] - a[0]
        )[0][0];
        const rows = subjects
          .filter((s) => s.length === modal)
          .map((s) => s.map((a) => a.key));
        if (rows.length >= 2) {
          kappa = { statistic: "fleiss", value: fleissCategorical(rows) };
        }
      }
    }
    return {
      fieldId: f.id,
      studies: subjects.length,
      agreement: subjects.length > 0 ? agreeing / subjects.length : 0,
      kappa,
    };
  });

  return {
    studies: multi.length,
    raters: raters.size,
    overall: compared > 0 ? matched / compared : null,
    fields,
  };
}

/** "0.72 (substantial)" or "not computable". */
export function kappaText(k: FieldAgreement["kappa"]): string {
  if (!k) return "";
  if (k.value === null) return "not computable (no variation)";
  return `${k.value.toFixed(2)} (${landisKoch(k.value)})`;
}

export function percent(x: number): string {
  return `${Math.round(x * 100)}%`;
}

// ------------------------------------------------------------------
// Per-study state and the characteristics table
// ------------------------------------------------------------------

export type StudyExtraction = {
  /**
   * final: the values the Report shows. in_progress: independent
   * extraction not yet resolved, so nothing is shown. empty: nothing
   * recorded.
   */
  state: "final" | "in_progress" | "empty";
  /** Final value rows by field, in field order (undefined = blank). */
  cells: (ExtractionValue | undefined)[];
  extractedBy: string[];
  checkedBy: string[];
  resolvedBy: string[];
};

export function studyExtraction(input: {
  mode: ExtractionMode;
  fields: ExtractionField[];
  values: ExtractionValue[];
  statuses: ExtractionStatus[];
  recordId: string;
}): StudyExtraction {
  const { mode, fields, recordId } = input;
  const finals = new Map<string, ExtractionValue>();
  for (const v of input.values) {
    if (v.record_id === recordId && v.extractor_id === null) {
      finals.set(v.field_id, v);
    }
  }
  const steps = input.statuses.filter((s) => s.record_id === recordId);
  const by = (step: string) =>
    steps.filter((s) => s.step === step).map((s) => s.user_id);
  const extractedBy = by("extracted");
  const checkedBy = by("checked");
  const resolvedBy = by("resolved");
  const cells = fields.map((f) => finals.get(f.id));
  const anyFinal = cells.some((c) => isAnswered(c));
  let state: StudyExtraction["state"];
  if (mode === "independent") {
    if (resolvedBy.length > 0 && anyFinal) state = "final";
    else if (extractedBy.length > 0 || anyFinal) state = "in_progress";
    else {
      const anyOwn = input.values.some(
        (v) => v.record_id === recordId && v.extractor_id !== null
      );
      state = anyOwn ? "in_progress" : "empty";
    }
  } else {
    state = anyFinal ? "final" : "empty";
  }
  return { state, cells, extractedBy, checkedBy, resolvedBy };
}

/**
 * APA-style short label for a study in the characteristics table:
 * "Smith (2020)", "Smith and Jones (2020)", "Smith et al. (2020)".
 */
export function studyLabel(
  authors: string | null,
  year: number | null,
  title: string
): string {
  return `${shortLabel(authors, null, title)} (${year ?? "n.d."})`;
}

// ------------------------------------------------------------------
// Methods text for the Report (PRISMA 2020 items 9 and 10b)
// ------------------------------------------------------------------

export type ExtractionSummary = {
  mode: ExtractionMode;
  fields: number;
  /** Included studies with final values. */
  extracted: number;
  included: number;
  /** Studies a second person checked (checker mode). */
  checked: number;
  pilotStudies: number | null;
  corrections: number;
  resolutions: number;
  agreement: ExtractionAgreement | null;
};

/** One-sentence description of the extraction process (item 9). */
export function extractionProcessText(s: ExtractionSummary): string {
  const parts: string[] = [];
  if (s.mode === "single") {
    parts.push("one reviewer extracted the data from each report");
  } else if (s.mode === "checker") {
    parts.push(
      `one reviewer extracted the data from each report and a second reviewer checked it (${s.checked} of ${s.extracted} studies checked so far, ${s.corrections} ${s.corrections === 1 ? "value" : "values"} corrected)`
    );
  } else {
    parts.push(
      `two or more reviewers extracted the data from each report independently, and disagreements were resolved by consensus (${s.resolutions} ${s.resolutions === 1 ? "value" : "values"} settled)`
    );
  }
  if (s.pilotStudies && s.pilotStudies > 0) {
    parts.push(
      `the form was piloted on ${s.pilotStudies} ${s.pilotStudies === 1 ? "study" : "studies"} before extraction of the remaining studies`
    );
  }
  return parts.join("; ");
}
