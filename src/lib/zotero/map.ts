import type { ParsedRef } from "@/lib/types";

/**
 * Pure conversions between Zotero Web API items and SimpleSLR records.
 * No network here, so it runs in tests and in the browser alike.
 */

export const INCLUDED_COLLECTION_NAME = "SimpleSLR – Included";
export const ZOTERO_TAG = "SimpleSLR";

export type ZoteroCreator = {
  creatorType?: string;
  firstName?: string;
  lastName?: string;
  name?: string;
};

export type ZoteroItemData = {
  key?: string;
  version?: number;
  itemType?: string;
  title?: string;
  creators?: ZoteroCreator[];
  date?: string;
  abstractNote?: string;
  DOI?: string;
  url?: string;
  extra?: string;
  collections?: string[];
  [field: string]: unknown;
};

export type ZoteroItem = {
  key: string;
  version: number;
  meta?: { parsedDate?: string };
  data: ZoteroItemData;
};

export type ZoteroCollection = {
  key: string;
  data: { key: string; name: string; parentCollection: string | false };
  meta?: { numItems?: number };
};

/** A parsed reference that remembers the Zotero item it came from. */
export type ZoteroRef = ParsedRef & { zoteroKey: string };

/** Item types that are not references (child notes, files, annotations). */
const NOT_REFERENCES = new Set(["note", "attachment", "annotation"]);

/** Fields that name where a work was published, best first. */
const VENUE_FIELDS = [
  "publicationTitle",
  "proceedingsTitle",
  "bookTitle",
  "conferenceName",
  "websiteTitle",
  "blogTitle",
  "forumTitle",
  "university",
  "institution",
  "repository",
  "publisher",
];

function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

/** "Last, First; Last, First", the format the RIS and BibTeX parsers use. */
export function creatorsToAuthors(creators: ZoteroCreator[] | undefined): string | null {
  if (!creators?.length) return null;
  const authors = creators.filter((c) => !c.creatorType || c.creatorType === "author");
  // Edited volumes have editors only; better than no names at all.
  const people = authors.length > 0 ? authors : creators;
  const names = people
    .map((c) => {
      const single = str(c.name);
      if (single) return single;
      const last = str(c.lastName);
      const first = str(c.firstName);
      if (last && first) return `${last}, ${first}`;
      return last ?? first;
    })
    .filter((n): n is string => Boolean(n));
  return names.length ? names.join("; ") : null;
}

export function yearOf(item: Pick<ZoteroItem, "meta" | "data">): number | null {
  const sources = [item.meta?.parsedDate, item.data.date];
  for (const s of sources) {
    const m = typeof s === "string" ? s.match(/\b(1[5-9]\d{2}|20\d{2})\b/) : null;
    if (m) return Number(m[1]);
  }
  return null;
}

/** DOI from the DOI field, or from an "DOI: ..." line in Extra (books, reports). */
export function doiOf(data: ZoteroItemData): string | null {
  const direct = str(data.DOI);
  if (direct) return direct;
  const m = typeof data.extra === "string" ? data.extra.match(/^\s*DOI:\s*(\S+)/im) : null;
  return m ? m[1] : null;
}

export function venueOf(data: ZoteroItemData): string | null {
  for (const f of VENUE_FIELDS) {
    const v = str(data[f]);
    if (v) return v;
  }
  return null;
}

/** A Zotero item as an importable reference, or null when it is not one. */
export function itemToRef(item: ZoteroItem): ZoteroRef | null {
  if (NOT_REFERENCES.has(item.data.itemType ?? "")) return null;
  const title = str(item.data.title);
  if (!title) return null;
  return {
    title,
    authors: creatorsToAuthors(item.data.creators),
    year: yearOf(item),
    venue: venueOf(item.data),
    abstract: str(item.data.abstractNote),
    doi: doiOf(item.data),
    url: str(item.data.url),
    zoteroKey: item.key,
  };
}

/** Split a SimpleSLR authors string back into Zotero creators. */
export function authorsToCreators(authors: string | null): ZoteroCreator[] {
  if (!authors) return [];
  return authors
    .split(/\s*;\s*|\s+and\s+/i)
    .map((a) => a.trim())
    .filter(Boolean)
    .map((a) => {
      const comma = a.indexOf(",");
      if (comma > 0) {
        return {
          creatorType: "author",
          lastName: a.slice(0, comma).trim(),
          firstName: a.slice(comma + 1).trim(),
        };
      }
      return { creatorType: "author", name: a };
    });
}

export type RecordForZotero = {
  title: string;
  authors: string | null;
  year: number | null;
  venue: string | null;
  abstract: string | null;
  doi: string | null;
  url: string | null;
};

/**
 * A new Zotero item for a record. Journal article is the safest type:
 * it has every field SimpleSLR keeps (title, authors, venue, date,
 * abstract, DOI, URL); users can change the type in Zotero.
 */
export function recordToItem(r: RecordForZotero, collectionKey: string): ZoteroItemData {
  const item: ZoteroItemData = {
    itemType: "journalArticle",
    title: r.title,
    creators: authorsToCreators(r.authors),
    collections: [collectionKey],
    tags: [{ tag: ZOTERO_TAG }],
  };
  if (r.venue) item.publicationTitle = r.venue;
  if (r.year) item.date = String(r.year);
  if (r.abstract) item.abstractNote = r.abstract;
  if (r.doi) item.DOI = r.doi;
  if (r.url) item.url = r.url;
  return item;
}

/**
 * Collections as a flat list with "Parent / Child" names, sorted the way
 * Zotero shows them.
 */
export function collectionPaths(
  cols: ZoteroCollection[]
): { key: string; path: string; numItems: number | null }[] {
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const pathOf = (c: ZoteroCollection, depth = 0): string => {
    const parent = c.data.parentCollection ? byKey.get(c.data.parentCollection) : undefined;
    return parent && depth < 20 ? `${pathOf(parent, depth + 1)} / ${c.data.name}` : c.data.name;
  };
  return cols
    .map((c) => ({ key: c.key, path: pathOf(c), numItems: c.meta?.numItems ?? null }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: "base" }));
}

/** "users/123" or "groups/456", the Zotero API path prefix of a library. */
export function libraryPrefix(type: "user" | "group", id: string): string {
  return `${type === "group" ? "groups" : "users"}/${encodeURIComponent(id)}`;
}

/** The library's page on zotero.org, for links. */
export function libraryUrl(type: "user" | "group", id: string, collectionKey?: string | null): string {
  const base =
    type === "group" ? `https://www.zotero.org/groups/${id}/items` : "https://www.zotero.org/mylibrary";
  return collectionKey ? `${base}/collection/${collectionKey}` : base;
}
