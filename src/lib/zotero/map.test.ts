import { describe, expect, it } from "vitest";
import {
  authorsToCreators,
  collectionPaths,
  creatorsToAuthors,
  doiOf,
  htmlToText,
  isManagedTag,
  itemToRef,
  libraryUrl,
  managedTags,
  mergeCollections,
  mergeTags,
  noteHtml,
  stageCollectionsOf,
  stateHash,
  summarizeChildren,
  recordToItem,
  yearOf,
} from "./map";

describe("itemToRef", () => {
  it("maps a journal article", () => {
    const ref = itemToRef({
      key: "ABCD1234",
      version: 3,
      meta: { parsedDate: "2021-04-01" },
      data: {
        itemType: "journalArticle",
        title: "  Digital government maturity  ",
        creators: [
          { creatorType: "author", lastName: "Janssen", firstName: "Marijn" },
          { creatorType: "author", name: "OECD" },
          { creatorType: "editor", lastName: "Ed", firstName: "Itor" },
        ],
        publicationTitle: "Government Information Quarterly",
        abstractNote: "We study ...",
        DOI: "10.1016/j.giq.2021.101",
        url: "https://example.org/x",
      },
    });
    expect(ref).toEqual({
      title: "Digital government maturity",
      authors: "Janssen, Marijn; OECD",
      year: 2021,
      venue: "Government Information Quarterly",
      abstract: "We study ...",
      doi: "10.1016/j.giq.2021.101",
      url: "https://example.org/x",
      zoteroKey: "ABCD1234",
      zoteroTags: [],
      numChildren: 1,
    });
  });

  it("skips notes, attachments and untitled items", () => {
    expect(itemToRef({ key: "A", version: 1, data: { itemType: "note", title: "x" } })).toBeNull();
    expect(itemToRef({ key: "B", version: 1, data: { itemType: "attachment", title: "x.pdf" } })).toBeNull();
    expect(itemToRef({ key: "C", version: 1, data: { itemType: "book", title: " " } })).toBeNull();
  });

  it("uses proceedings and book venues and editors when there are no authors", () => {
    const ref = itemToRef({
      key: "E",
      version: 1,
      data: {
        itemType: "book",
        title: "Handbook",
        creators: [{ creatorType: "editor", lastName: "Scholl", firstName: "Hans J." }],
        publisher: "Springer",
        date: "March 2019",
      },
    });
    expect(ref?.authors).toBe("Scholl, Hans J.");
    expect(ref?.venue).toBe("Springer");
    expect(ref?.year).toBe(2019);
    const conf = itemToRef({
      key: "F",
      version: 1,
      data: { itemType: "conferencePaper", title: "T", proceedingsTitle: "dg.o 2024", publisher: "ACM" },
    });
    expect(conf?.venue).toBe("dg.o 2024");
  });
});

describe("helpers", () => {
  it("reads a DOI from Extra", () => {
    expect(doiOf({ extra: "Type: report\nDOI: 10.1234/abc\n" })).toBe("10.1234/abc");
    expect(doiOf({})).toBeNull();
  });

  it("finds a year in free text dates", () => {
    expect(yearOf({ data: { date: "Spring 2018" } })).toBe(2018);
    expect(yearOf({ data: { date: "n.d." } })).toBeNull();
  });

  it("round-trips authors", () => {
    const creators = authorsToCreators("Janssen, Marijn; OECD; van Dijk, J. A. G. M.");
    expect(creators).toEqual([
      { creatorType: "author", lastName: "Janssen", firstName: "Marijn" },
      { creatorType: "author", name: "OECD" },
      { creatorType: "author", lastName: "van Dijk", firstName: "J. A. G. M." },
    ]);
    expect(creatorsToAuthors(creators)).toBe("Janssen, Marijn; OECD; van Dijk, J. A. G. M.");
    expect(authorsToCreators(null)).toEqual([]);
  });

  it("builds a new item with only the fields that are set", () => {
    const item = recordToItem(
      { title: "T", authors: "A, B", year: 2020, venue: null, abstract: null, doi: "10.1/x", url: null },
      "COLL1234"
    );
    expect(item).toEqual({
      itemType: "journalArticle",
      title: "T",
      creators: [{ creatorType: "author", lastName: "A", firstName: "B" }],
      collections: ["COLL1234"],
      tags: [{ tag: "SimpleSLR" }],
      date: "2020",
      DOI: "10.1/x",
    });
  });

  it("names nested collections by path", () => {
    const paths = collectionPaths([
      { key: "C2", data: { key: "C2", name: "Scopus", parentCollection: "C1" }, meta: { numItems: 12 } },
      { key: "C1", data: { key: "C1", name: "Thesis", parentCollection: false } },
    ]);
    expect(paths).toEqual([
      { key: "C1", path: "Thesis", numItems: null },
      { key: "C2", path: "Thesis / Scopus", numItems: 12 },
    ]);
  });
});

describe("decision tags and collections", () => {
  it("tags an exclusion with its reason and concepts", () => {
    const st = { outcome: "excluded_ft" as const, reason: "Not eGovernment", concepts: ["Trust", "Trust"] };
    expect(managedTags(st)).toEqual([
      "SLR concept: Trust",
      "SLR reason: Not eGovernment",
      "SLR: excluded at full text",
    ]);
    // Exclusions are tags, not collections.
    expect(stageCollectionsOf(st)).toEqual([]);
    expect(managedTags({ outcome: "undecided", reason: null, concepts: [] })).toEqual([]);
    expect(stageCollectionsOf({ outcome: "conflict", reason: null, concepts: [] })).toEqual([]);
  });

  it("keeps everything that passed title and abstract in its own collection", () => {
    const waiting = { outcome: "awaiting_ft" as const, reason: null, concepts: [], passedTa: true };
    expect(stageCollectionsOf(waiting)).toEqual(["passed_ta"]);
    expect(managedTags(waiting)).toEqual(["SLR: awaiting full text", "SLR: passed title and abstract"]);
    expect(stageCollectionsOf({ ...waiting, outcome: "included" })).toEqual(["passed_ta", "included"]);
    expect(stageCollectionsOf({ ...waiting, outcome: "excluded_ft" })).toEqual(["passed_ta"]);
  });

  it("follows the PRISMA flow cumulatively when every record is sent", () => {
    const excluded = { outcome: "excluded_ta" as const, reason: "Off topic", concepts: [] };
    expect(stageCollectionsOf(excluded)).toEqual([]);
    expect(stageCollectionsOf(excluded, true)).toEqual(["screened"]);
    expect(stageCollectionsOf({ outcome: "included", reason: null, concepts: [], passedTa: true }, true)).toEqual([
      "screened",
      "passed_ta",
      "included",
    ]);
  });

  it("only ever replaces SimpleSLR's own tags", () => {
    expect(isManagedTag("SLR: included")).toBe(true);
    expect(isManagedTag("SLR reason: x")).toBe(true);
    expect(isManagedTag("SLR concept: x")).toBe(true);
    expect(isManagedTag("SLR-review")).toBe(false);
    expect(isManagedTag("eGov")).toBe(false);
    expect(mergeTags(["eGov", "SLR: excluded at title and abstract"], ["SLR: included"])).toEqual([
      { tag: "eGov" },
      { tag: "SLR: included" },
    ]);
  });

  it("moves an item between stage collections and keeps the others", () => {
    expect(mergeCollections(["MINE", "INC"], ["INC", "EXTA", "EXFT"], ["EXFT"])).toEqual(["MINE", "EXFT"]);
    expect(mergeCollections(["MINE", "INC"], ["INC", "EXTA", "EXFT"], [])).toEqual(["MINE"]);
  });

  it("writes an escaped note and fingerprints the state", () => {
    const html = noteHtml({
      codes: [{ concept: "Trust", unit: "citizen", note: "<b>key</b>" }],
      excerpts: [{ concept: "Trust", quote: "Trust & use", page: 4 }],
    });
    expect(html).toContain("<h2>Trust</h2>");
    expect(html).toContain("&lt;b&gt;key&lt;/b&gt;");
    expect(html).toContain("Trust &amp; use (p. 4)");
    expect(noteHtml({ codes: [], excerpts: [] })).toBeNull();
    expect(stateHash(["a"], ["C"], null)).toBe(stateHash(["a"], ["C"], null));
    expect(stateHash(["a"], ["C"], null)).not.toBe(stateHash(["a"], ["D"], null));
  });
});

describe("children", () => {
  it("finds the stored PDF and readable notes, skipping our own", () => {
    const sum = summarizeChildren(
      [
        { key: "L1", version: 1, data: { itemType: "attachment", linkMode: "linked_file", contentType: "application/pdf" } },
        { key: "P1", version: 1, data: { itemType: "attachment", linkMode: "imported_file", contentType: "application/pdf" } },
        { key: "N1", version: 1, data: { itemType: "note", note: "<p>Good <b>method</b>&nbsp;section</p><p>2nd</p>" } },
        { key: "OWN", version: 1, data: { itemType: "note", note: "<p>ours</p>" } },
      ],
      "OWN"
    );
    expect(sum.pdfKey).toBe("P1");
    expect(sum.notes).toEqual([{ key: "N1", text: "Good method section\n2nd" }]);
  });

  it("turns note HTML into text without keeping markup", () => {
    expect(htmlToText('<ul><li>a</li><li>b</li></ul><script>x</script>&lt;i&gt;')).toBe("• a\n• b\nx<i>");
  });
});

describe("libraryUrl", () => {
  it("opens a group collection at its zotero.org address", () => {
    expect(libraryUrl("group", "6771391", "E5FM5MHG", "RL AI in EA")).toBe(
      "https://www.zotero.org/groups/6771391/rl_ai_in_ea/collections/E5FM5MHG/collection"
    );
    expect(libraryUrl("group", "6771391", null, "RL AI in EA")).toBe(
      "https://www.zotero.org/groups/6771391/rl_ai_in_ea/library"
    );
  });

  it("opens a personal library collection", () => {
    expect(libraryUrl("user", "1", "ABC")).toBe("https://www.zotero.org/mylibrary/collections/ABC");
  });
});
