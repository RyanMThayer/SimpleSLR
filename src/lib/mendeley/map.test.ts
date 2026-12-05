import { describe, expect, it } from "vitest";
import { authorsOf, authorsToMendeley, documentToRef, folderPaths, nextLink, notesOf, pdfOf, recordToDocument } from "./map";

describe("documentToRef", () => {
  it("maps a Mendeley document to a reference", () => {
    const ref = documentToRef({
      id: "d1",
      title: " Digital twins in e-participation ",
      authors: [{ first_name: "John", last_name: "Smith" }, { last_name: "Mustermann", first_name: "Max" }],
      year: 2024,
      source: "Government Information Quarterly",
      abstract: "Abstract.",
      identifiers: { doi: "10.1016/j.giq.2024.101" },
      websites: ["https://example.org/a"],
      tags: ["egov", " "],
      file_attached: false,
    });
    expect(ref).toEqual({
      title: "Digital twins in e-participation",
      authors: "Smith, John; Mustermann, Max",
      year: 2024,
      venue: "Government Information Quarterly",
      abstract: "Abstract.",
      doi: "10.1016/j.giq.2024.101",
      url: "https://example.org/a",
      mendeleyId: "d1",
      mendeleyTags: ["egov"],
      fileAttached: false,
    });
  });
  it("skips documents without a title", () => {
    expect(documentToRef({ id: "x" })).toBeNull();
  });
  it("falls back to editors", () => {
    expect(authorsOf({ editors: [{ last_name: "Smith", first_name: "John" }] })).toBe("Smith, John");
  });
});

describe("recordToDocument", () => {
  it("builds a journal document with tags and group", () => {
    const doc = recordToDocument(
      { title: "T", authors: "Smith, John; Max Mustermann", year: 2020, venue: "V", abstract: null, doi: "10.1/x", url: null },
      ["SimpleSLR", "SLR: included"],
      "g1"
    );
    expect(doc).toEqual({
      type: "journal",
      title: "T",
      authors: [
        { last_name: "Smith", first_name: "John" },
        { last_name: "Mustermann", first_name: "Max" },
      ],
      tags: ["SimpleSLR", "SLR: included"],
      source: "V",
      year: 2020,
      identifiers: { doi: "10.1/x" },
      group_id: "g1",
    });
  });
  it("handles empty authors", () => {
    expect(authorsToMendeley(null)).toEqual([]);
  });
});

describe("helpers", () => {
  it("builds folder paths", () => {
    expect(
      folderPaths([
        { id: "b", name: "Scopus", parent_id: "a" },
        { id: "a", name: "Review" },
      ])
    ).toEqual([
      { id: "a", path: "Review" },
      { id: "b", path: "Review / Scopus" },
    ]);
  });
  it("reads the next page from a Link header", () => {
    expect(nextLink('<https://api.mendeley.com/documents?marker=abc>; rel="next", <https://x>; rel="last"')).toBe(
      "https://api.mendeley.com/documents?marker=abc"
    );
    expect(nextLink(null)).toBeNull();
  });
  it("keeps other people's notes but not SimpleSLR's own or highlights", () => {
    expect(
      notesOf(
        [
          { id: "n1", type: "note", text: "<p>Key paper for RQ2</p>" },
          { id: "own", type: "note", text: "x" },
          { id: "h1", type: "highlight", text: "" },
          { id: "n2", type: "note", text: "<h1>SimpleSLR: concept codes and excerpts</h1>" },
        ],
        "own"
      )
    ).toEqual([{ key: "n1", text: "Key paper for RQ2" }]);
  });
  it("finds the PDF file", () => {
    expect(pdfOf([{ id: "f1", mime_type: "text/plain" }, { id: "f2", file_name: "paper.PDF" }])).toBe("f2");
  });
});
