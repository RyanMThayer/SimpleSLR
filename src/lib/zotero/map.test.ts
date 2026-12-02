import { describe, expect, it } from "vitest";
import {
  authorsToCreators,
  collectionPaths,
  creatorsToAuthors,
  doiOf,
  itemToRef,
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
