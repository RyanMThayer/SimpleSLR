import { describe, expect, it } from "vitest";
import {
  NOT_REPORTED,
  cellKey,
  conceptDimension,
  crossTab,
  crossTabCsv,
  fieldDimension,
  tabulable,
} from "./crosstab";
import type { Concept, ExtractionField, ExtractionValue, ExtractionValueData } from "./types";

const field = (
  id: string,
  kind: ExtractionField["kind"],
  options: string[] = []
): ExtractionField => ({
  id, project_id: "p", label: id, definition: null, kind, options, position: 0, created_at: "",
});

const finals = (rows: [string, string, ExtractionValueData, boolean?][]) =>
  new Map(
    rows.map(([record_id, field_id, value, nr]) => [
      `${record_id}:${field_id}`,
      {
        id: `${record_id}${field_id}`, project_id: "p", record_id, field_id,
        extractor_id: null, value, not_reported: nr ?? false, updated_by: null, updated_at: "",
      } as ExtractionValue,
    ])
  );

describe("crossTab", () => {
  const meth = field("meth", "single", ["Quantitative", "Qualitative", "Mixed"]);
  const epi = field("epi", "single", ["Positivist", "Interpretive", "Critical"]);
  const f = finals([
    ["a", "meth", "Quantitative"], ["a", "epi", "Positivist"],
    ["b", "meth", "Quantitative"], ["b", "epi", "Positivist"],
    ["c", "meth", "Qualitative"], ["c", "epi", "Interpretive"],
    ["d", "meth", "Qualitative"], ["d", "epi", null, true],
    ["e", "meth", "Mixed"],
  ]);

  it("counts studies per combination and keeps category order", () => {
    const t = crossTab(fieldDimension(meth, f), fieldDimension(epi, f), ["a", "b", "c", "d", "e"]);
    expect(t.rows).toEqual(["Quantitative", "Qualitative"]);
    expect(t.cols).toEqual(["Positivist", "Interpretive", NOT_REPORTED]);
    expect(t.cells.get(cellKey("Quantitative", "Positivist"))).toEqual(["a", "b"]);
    expect(t.cells.get(cellKey("Qualitative", NOT_REPORTED))).toEqual(["d"]);
    expect(t.studies).toBe(4);
    // e has no epistemology recorded.
    expect(t.missing).toBe(1);
    expect(t.rowTotals.get("Qualitative")).toBe(2);
  });

  it("counts a study once per concept it holds", () => {
    const concepts: Concept[] = ["Trust", "Usability"].map((label, i) => ({
      id: `k${i}`, project_id: "p", label, description: null, position: i, created_by: null, created_at: "",
    }));
    const dim = conceptDimension(concepts, [
      { record_id: "a", concept_id: "k0" },
      { record_id: "a", concept_id: "k0" },
      { record_id: "a", concept_id: "k1" },
      { record_id: "c", concept_id: "k1" },
    ]);
    const t = crossTab(fieldDimension(meth, f), dim, ["a", "c"]);
    expect(t.cells.get(cellKey("Quantitative", "Trust"))).toEqual(["a"]);
    expect(t.cells.get(cellKey("Quantitative", "Usability"))).toEqual(["a"]);
    expect(t.colTotals.get("Usability")).toBe(2);
    expect(t.studies).toBe(2);
  });

  it("handles yes/no and several-choice fields and keeps off-list values", () => {
    const yn = field("yn", "yes_no");
    const multi = field("m", "multi", ["Citizens", "Businesses"]);
    const g = finals([
      ["a", "yn", true], ["a", "m", ["Citizens", "Businesses"]],
      ["b", "yn", false], ["b", "m", ["Public employees"]],
    ]);
    const t = crossTab(fieldDimension(yn, g), fieldDimension(multi, g), ["a", "b"]);
    expect(t.cols).toEqual(["Citizens", "Businesses", "Public employees"]);
    expect(t.cells.get(cellKey("No", "Public employees"))).toEqual(["b"]);
    expect(tabulable(field("x", "text"))).toBe(false);
  });

  it("exports counts with totals", () => {
    const t = crossTab(fieldDimension(meth, f), fieldDimension(epi, f), ["a", "b", "c"]);
    const csv = crossTabCsv(t, "meth", "epi");
    expect(csv.split(/\r?\n/)[1]).toBe("Quantitative,2,0,2");
    expect(csv).toContain("Studies,2,1,3");
  });
});
