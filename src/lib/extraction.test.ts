import { describe, expect, it } from "vitest";
import { refById } from "./references";
import {
  STARTER_FORM,
  cohenCategorical,
  extractionAgreement,
  extractionProcessText,
  fleissCategorical,
  formatValue,
  missingPresetFields,
  studyExtraction,
  studyLabel,
  valueKey,
} from "./extraction";
import type {
  ExtractionField,
  ExtractionStatus,
  ExtractionValue,
  ExtractionValueData,
} from "./types";

const field = (id: string, kind: ExtractionField["kind"]): ExtractionField => ({
  id,
  project_id: "p",
  label: id,
  definition: null,
  kind,
  options: [],
  position: 0,
  created_at: "",
});

let n = 0;
const val = (
  record_id: string,
  field_id: string,
  extractor_id: string | null,
  value: ExtractionValueData,
  not_reported = false
): ExtractionValue => ({
  id: `v${n++}`,
  project_id: "p",
  record_id,
  field_id,
  extractor_id,
  value,
  not_reported,
  updated_by: null,
  updated_at: "",
});

const done = (
  record_id: string,
  user_id: string,
  step: ExtractionStatus["step"] = "extracted"
): ExtractionStatus => ({
  id: `s${n++}`,
  project_id: "p",
  record_id,
  user_id,
  step,
  created_at: "",
});

describe("value helpers", () => {
  it("formats each kind", () => {
    expect(formatValue({ value: ["A", "B"], not_reported: false })).toBe("A; B");
    expect(formatValue({ value: true, not_reported: false })).toBe("Yes");
    expect(formatValue({ value: 12, not_reported: false })).toBe("12");
    expect(formatValue({ value: null, not_reported: true })).toBe("Not reported");
    expect(formatValue(undefined)).toBe("");
  });

  it("ignores case, spacing and choice order when comparing", () => {
    expect(valueKey({ value: " Germany ", not_reported: false })).toBe(
      valueKey({ value: "germany", not_reported: false })
    );
    expect(valueKey({ value: ["B", "a"], not_reported: false })).toBe(
      valueKey({ value: ["A", "b"], not_reported: false })
    );
    expect(valueKey({ value: null, not_reported: true })).not.toBe(
      valueKey({ value: "", not_reported: false })
    );
  });

  it("labels studies APA style", () => {
    expect(studyLabel("Smith, John; Jones, Ann; Lee, K", 2020, "T")).toBe(
      "Smith et al. (2020)"
    );
    expect(studyLabel("Smith, John", null, "T")).toBe("Smith (n.d.)");
  });

  it("skips starter fields already on the form, by name", () => {
    const left = missingPresetFields([
      { label: " research METHODS " },
      { label: "Country" },
    ]);
    expect(left.length).toBe(STARTER_FORM.length - 1);
    expect(left.some((f) => f.label === "Research methods")).toBe(false);
    expect(missingPresetFields(STARTER_FORM)).toEqual([]);
  });

  it("reproduces Bandara et al. (2015, Figure 2) whole, plus the K&C notes", () => {
    expect(STARTER_FORM.length).toBe(15);
    expect(STARTER_FORM.filter((f) => f.source.id === "bandara2015").length).toBe(14);
    expect(STARTER_FORM[14].label).toBe("Notes");
    const byLabel = new Map(STARTER_FORM.map((f) => [f.label, f]));
    expect(byLabel.get("Research methodologies")?.options).toEqual([
      "Quantitative", "Qualitative", "Mixed", "Design science", "Conceptual",
    ]);
    expect(byLabel.get("Epistemologies")?.options).toEqual([
      "Post-positivist", "Positivist", "Interpretive", "Critical",
    ]);
    // Only the two dimensions the paper gives categories for are choices.
    expect(STARTER_FORM.filter((f) => f.kind !== "long_text").length).toBe(2);
    for (const f of STARTER_FORM) {
      expect(f.definition?.length).toBeGreaterThan(0);
      if (f.kind === "single" || f.kind === "multi") {
        expect(f.options?.length).toBeGreaterThan(1);
      }
      expect(refById(f.source.id).id).toBe(f.source.id);
    }
  });
});

describe("kappa over categories", () => {
  it("matches a textbook Cohen example", () => {
    // 50 subjects: 20 A/A, 5 A/B, 10 B/A, 15 B/B -> po 0.7, pe 0.5, k 0.4
    const pairs: [string, string][] = [
      ...Array(20).fill(["A", "A"]),
      ...Array(5).fill(["A", "B"]),
      ...Array(10).fill(["B", "A"]),
      ...Array(15).fill(["B", "B"]),
    ];
    expect(cohenCategorical(pairs)).toBeCloseTo(0.4, 5);
  });

  it("is null without variation", () => {
    expect(cohenCategorical([["A", "A"], ["A", "A"]])).toBeNull();
    expect(fleissCategorical([["A", "A", "A"], ["A", "A", "A"]])).toBeNull();
  });

  it("gives 1 for perfect Fleiss agreement over three categories", () => {
    expect(
      fleissCategorical([
        ["A", "A", "A"],
        ["B", "B", "B"],
        ["C", "C", "C"],
      ])
    ).toBeCloseTo(1, 5);
  });
});

describe("extractionAgreement", () => {
  const fields = [field("method", "single"), field("country", "text")];

  it("uses only finished reviewers' own values", () => {
    const values = [
      val("r1", "method", "u1", "Survey"),
      val("r1", "method", "u2", "Survey"),
      val("r1", "country", "u1", "Germany"),
      val("r1", "country", "u2", "germany"),
      val("r2", "method", "u1", "Case study"),
      val("r2", "method", "u2", "Survey"),
      val("r2", "country", "u1", "Austria"),
      val("r2", "country", "u2", "Germany"),
      // Final values never count.
      val("r2", "method", null, "Survey"),
      // u3 did not finish r1.
      val("r1", "method", "u3", "Experiment"),
    ];
    const statuses = [
      done("r1", "u1"),
      done("r1", "u2"),
      done("r2", "u1"),
      done("r2", "u2"),
    ];
    const a = extractionAgreement({ fields, values, statuses })!;
    expect(a.studies).toBe(2);
    expect(a.raters).toBe(2);
    expect(a.overall).toBeCloseTo(0.5, 5);
    const method = a.fields.find((f) => f.fieldId === "method")!;
    expect(method.studies).toBe(2);
    expect(method.agreement).toBeCloseTo(0.5, 5);
    expect(method.kappa?.statistic).toBe("cohen");
    // Text fields report agreement only.
    expect(a.fields.find((f) => f.fieldId === "country")!.kappa).toBeNull();
  });

  it("is null when no study has two finished extractors", () => {
    expect(
      extractionAgreement({
        fields,
        values: [val("r1", "method", "u1", "Survey")],
        statuses: [done("r1", "u1")],
      })
    ).toBeNull();
  });
});

describe("studyExtraction", () => {
  const fields = [field("a", "text")];

  it("hides independent studies until resolved", () => {
    const values = [val("r1", "a", "u1", "x"), val("r1", "a", null, "x")];
    expect(
      studyExtraction({ mode: "independent", fields, values, statuses: [done("r1", "u1")], recordId: "r1" }).state
    ).toBe("in_progress");
    expect(
      studyExtraction({
        mode: "independent",
        fields,
        values,
        statuses: [done("r1", "u1"), done("r1", "u2", "resolved")],
        recordId: "r1",
      }).state
    ).toBe("final");
  });

  it("shows shared values as soon as they exist", () => {
    expect(
      studyExtraction({ mode: "single", fields, values: [val("r1", "a", null, "x")], statuses: [], recordId: "r1" }).state
    ).toBe("final");
    expect(
      studyExtraction({ mode: "checker", fields, values: [], statuses: [], recordId: "r1" }).state
    ).toBe("empty");
  });
});

describe("extractionProcessText", () => {
  it("describes the mode and the pilot", () => {
    const text = extractionProcessText({
      mode: "independent",
      fields: 7,
      extracted: 10,
      included: 12,
      checked: 0,
      pilotStudies: 3,
      corrections: 0,
      resolutions: 4,
      agreement: null,
    });
    expect(text).toContain("independently");
    expect(text).toContain("piloted on 3 studies");
  });
});
