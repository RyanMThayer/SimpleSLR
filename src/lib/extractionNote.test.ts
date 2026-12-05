import { describe, expect, it } from "vitest";
import { noteExtraction } from "./extractionNote";
import { noteHtml } from "./zotero/map";
import { notesOf } from "./mendeley/map";
import type { ExtractionField, ExtractionStatus, ExtractionValue, ExtractionValueData } from "./types";

const field = (id: string, label: string): ExtractionField => ({
  id,
  project_id: "p",
  label,
  definition: null,
  kind: "text",
  options: [],
  position: 0,
  created_at: "",
});
const val = (field_id: string, value: ExtractionValueData, not_reported = false): ExtractionValue => ({
  id: field_id,
  project_id: "p",
  record_id: "r1",
  field_id,
  extractor_id: null,
  value,
  not_reported,
  updated_by: null,
  updated_at: "",
});
const resolved: ExtractionStatus = {
  id: "s",
  project_id: "p",
  record_id: "r1",
  user_id: "u1",
  step: "resolved",
  created_at: "",
};

const fields = [field("m", "Research methodologies"), field("t", "Theories"), field("e", "Epistemologies")];
const values = [val("m", "Mixed"), val("e", null, true), val("t", ["TAM", "DOI"])];

describe("noteExtraction", () => {
  it("lists final values in form order and leaves out blanks", () => {
    expect(noteExtraction({ mode: "single", fields, values, statuses: [], recordId: "r1" })).toEqual([
      { field: "Research methodologies", value: "Mixed" },
      { field: "Theories", value: "TAM; DOI" },
      { field: "Epistemologies", value: "Not reported" },
    ]);
    expect(
      noteExtraction({ mode: "single", fields, values: [val("m", "  ")], statuses: [], recordId: "r1" })
    ).toEqual([]);
  });

  it("writes nothing until independent extraction is resolved", () => {
    expect(noteExtraction({ mode: "independent", fields, values, statuses: [], recordId: "r1" })).toEqual([]);
    expect(
      noteExtraction({ mode: "independent", fields, values, statuses: [resolved], recordId: "r1" })
    ).toHaveLength(3);
  });
});

describe("the SimpleSLR note", () => {
  it("adds extracted data and keeps the old heading without it", () => {
    const html = noteHtml({
      extraction: [{ field: "Theories", value: "TAM & DOI" }],
      codes: [],
      excerpts: [],
    })!;
    expect(html).toContain("<h1>SimpleSLR: extracted data, concept codes and excerpts</h1>");
    expect(html).toContain("<p><b>Theories:</b> TAM &amp; DOI</p>");
    const old = noteHtml({ codes: [{ concept: "Trust", unit: null, note: "n" }], excerpts: [] })!;
    expect(old).toContain("<h1>SimpleSLR: concept codes and excerpts</h1>");
    expect(noteHtml({ extraction: [], codes: [], excerpts: [] })).toBeNull();
  });

  it("is never read back from Mendeley as someone's note", () => {
    const html = noteHtml({ extraction: [{ field: "Theories", value: "TAM" }], codes: [], excerpts: [] })!;
    expect(notesOf([{ id: "x", type: "note", text: html }], null)).toEqual([]);
  });
});
