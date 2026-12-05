import type { ParsedRef } from "@/lib/types";

/**
 * Pure conversions between Zotero Web API items and SimpleSLR records.
 * No network here, so it runs in tests and in the browser alike.
 */

/** Name of the collection before stage subcollections existed (0032). */
export const INCLUDED_COLLECTION_NAME = "SimpleSLR – Included";
/** Parent collection holding one subcollection per screening outcome. */
export const PARENT_COLLECTION_NAME = "SimpleSLR";
/**
 * Subcollections that follow the PRISMA 2020 flow cumulatively: every
 * study in a later one is also in the earlier ones. "Records screened"
 * exists only when the project sends every record (see sendAll);
 * exclusion reasons are tags, not collections.
 */
export const STAGE_COLLECTIONS = {
  screened: "1 Records screened",
  passed_ta: "2 Full texts assessed",
  included: "3 Studies included",
} as const;
export type StageCollection = keyof typeof STAGE_COLLECTIONS;

/**
 * Names these collections had before (migration 0043). An existing one
 * is renamed on the next send and keeps its items. The old "Excluded
 * at ..." collections are no longer managed and are left as they are.
 */
export const LEGACY_STAGE_NAMES: Partial<Record<StageCollection, string>> = {
  passed_ta: "Passed title and abstract",
  included: "Included",
};

/** Which stage collections a review uses. */
export function stageKeysFor(sendAll: boolean): StageCollection[] {
  return sendAll ? ["screened", "passed_ta", "included"] : ["passed_ta", "included"];
}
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
  meta?: { parsedDate?: string; numChildren?: number };
  data: ZoteroItemData;
};

export type ZoteroCollection = {
  key: string;
  version?: number;
  data: { key: string; name: string; parentCollection: string | false };
  meta?: { numItems?: number };
};

/** A parsed reference that remembers the Zotero item it came from. */
export type ZoteroRef = ParsedRef & {
  zoteroKey: string;
  zoteroTags: string[];
  /** Child notes and attachments; 0 means nothing more to read. */
  numChildren: number;
};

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
    zoteroTags: tagsOf(item.data),
    numChildren: item.meta?.numChildren ?? 1,
  };
}

/** The reference alone, without the Zotero bookkeeping. */
export function plainRef(z: ZoteroRef): ParsedRef {
  return { title: z.title, authors: z.authors, year: z.year, venue: z.venue, abstract: z.abstract, doi: z.doi, url: z.url };
}

/** Plain tag names of an item. */
export function tagsOf(data: ZoteroItemData): string[] {
  const tags = (data.tags as { tag?: string }[] | undefined) ?? [];
  return tags.map((t) => (t.tag ?? "").trim()).filter(Boolean);
}

// ----------------------------------------------------------------
// Decision tags and the SimpleSLR note (SimpleSLR -> Zotero)
// ----------------------------------------------------------------

/** Tags SimpleSLR owns on Zotero items; it replaces these and no others. */
export function isManagedTag(tag: string): boolean {
  return /^SLR( reason| concept)?: /.test(tag);
}

export type RecordState = {
  /** Team outcome, settled the same way as the screening room. */
  outcome:
    | "included"
    | "excluded_ta"
    | "excluded_ft"
    | "conflict"
    | "not_retrieved"
    | "awaiting_ft"
    | "undecided";
  reason: string | null;
  concepts: string[];
  /** Passed title and abstract screening (whatever happened after). */
  passedTa?: boolean;
};

const OUTCOME_TAGS: Record<RecordState["outcome"], string | null> = {
  included: "SLR: included",
  excluded_ta: "SLR: excluded at title and abstract",
  excluded_ft: "SLR: excluded at full text",
  conflict: "SLR: conflict",
  not_retrieved: "SLR: full text not retrieved",
  awaiting_ft: "SLR: awaiting full text",
  undecided: null,
};

export function managedTags(s: RecordState): string[] {
  const out: string[] = [];
  const o = OUTCOME_TAGS[s.outcome];
  if (o) out.push(o);
  if (s.passedTa) out.push("SLR: passed title and abstract");
  if (s.reason && (s.outcome === "excluded_ta" || s.outcome === "excluded_ft")) {
    out.push(`SLR reason: ${s.reason}`);
  }
  for (const c of s.concepts) out.push(`SLR concept: ${c}`);
  return [...new Set(out)].sort();
}

/**
 * The SimpleSLR subcollections an item belongs in, cumulatively along
 * the PRISMA flow: every screened record (when the project sends all
 * records), then studies that passed title and abstract screening (the
 * full-text reading list), then included studies.
 */
export function stageCollectionsOf(s: RecordState, sendAll = false): StageCollection[] {
  const out: StageCollection[] = [];
  if (sendAll) out.push("screened");
  if (s.passedTa) out.push("passed_ta");
  if (s.outcome === "included") out.push("included");
  return out;
}

/** An item's new tag list: its own tags kept, SimpleSLR's replaced. */
export function mergeTags(existing: string[], managed: string[]): { tag: string }[] {
  const own = existing.filter((t) => !isManagedTag(t));
  return [...new Set([...own, ...managed])].map((tag) => ({ tag }));
}

/** An item's new collection list: its own kept, SimpleSLR's replaced. */
export function mergeCollections(existing: string[], stageKeys: string[], targets: string[]): string[] {
  const own = existing.filter((c) => !stageKeys.includes(c));
  return [...new Set([...own, ...targets])];
}

export type NoteContent = {
  /** Final extracted values, in form order (empty when none are final). */
  extraction?: { field: string; value: string }[];
  codes: { concept: string; unit: string | null; note: string | null }[];
  excerpts: { concept: string; quote: string; page: number | null }[];
};

function esc(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Headings of the note SimpleSLR keeps on an item, current and earlier. */
export const NOTE_TITLES = [
  "SimpleSLR: extracted data, concept codes and excerpts",
  "SimpleSLR: concept codes and excerpts",
];

/**
 * The child note SimpleSLR keeps on an item: extracted data, then
 * concept codes and excerpts. Without extracted data the heading stays
 * as it was, so existing notes are not rewritten.
 */
export function noteHtml(c: NoteContent): string | null {
  const extraction = c.extraction ?? [];
  if (extraction.length === 0 && c.codes.length === 0 && c.excerpts.length === 0) return null;
  const parts = [`<h1>${extraction.length > 0 ? NOTE_TITLES[0] : NOTE_TITLES[1]}</h1>`];
  if (extraction.length > 0) {
    parts.push("<h2>Extracted data</h2>");
    for (const x of extraction) parts.push(`<p><b>${esc(x.field)}:</b> ${esc(x.value)}</p>`);
  }
  const concepts = [...new Set([...c.codes.map((x) => x.concept), ...c.excerpts.map((x) => x.concept)])].sort();
  for (const concept of concepts) {
    parts.push(`<h2>${esc(concept)}</h2>`);
    for (const code of c.codes.filter((x) => x.concept === concept)) {
      const bits = [code.unit, code.note].filter(Boolean) as string[];
      if (bits.length) parts.push(`<p>${esc(bits.join(" · "))}</p>`);
    }
    for (const ex of c.excerpts.filter((x) => x.concept === concept)) {
      parts.push(`<blockquote>${esc(ex.quote)}${ex.page ? ` (p. ${ex.page})` : ""}</blockquote>`);
    }
  }
  parts.push("<p><i>Written by SimpleSLR. Edits here are replaced on the next send.</i></p>");
  return parts.join("\n");
}

/** Short, stable fingerprint of what SimpleSLR wants on an item. */
export function stateHash(tags: string[], collections: string[], note: string | null): string {
  const s = JSON.stringify([tags, collections, note]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + ":" + s.length.toString(36);
}

// ----------------------------------------------------------------
// Child items (Zotero -> SimpleSLR)
// ----------------------------------------------------------------

/** Zotero note HTML as readable plain text. Never rendered as HTML. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type ChildSummary = {
  pdfKey: string | null;
  notes: { key: string; text: string }[];
};

/**
 * The best PDF and the notes among an item's children. Only files
 * stored in Zotero can be downloaded; linked files live on someone's
 * computer.
 */
export function summarizeChildren(children: ZoteroItem[], ownNoteKey: string | null): ChildSummary {
  let pdfKey: string | null = null;
  const notes: { key: string; text: string }[] = [];
  for (const c of children) {
    const d = c.data;
    if (d.itemType === "attachment") {
      const stored = d.linkMode === "imported_file" || d.linkMode === "imported_url";
      if (!pdfKey && stored && d.contentType === "application/pdf") pdfKey = c.key;
    } else if (d.itemType === "note" && c.key !== ownNoteKey) {
      const text = htmlToText(typeof d.note === "string" ? d.note : "");
      if (text) notes.push({ key: c.key, text: text.slice(0, 5000) });
    }
  }
  return { pdfKey, notes };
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
export function recordToItem(r: RecordForZotero, collectionKeys: string | string[]): ZoteroItemData {
  const item: ZoteroItemData = {
    itemType: "journalArticle",
    title: r.title,
    creators: authorsToCreators(r.authors),
    collections: Array.isArray(collectionKeys) ? collectionKeys : [collectionKeys],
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

/** The URL slug zotero.org gives a group: "RL AI in EA" becomes "rl_ai_in_ea". */
export function groupSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9 ._-]/g, "")
    .replace(/\s+/g, "_");
}

/** The library's page on zotero.org, for links. Group links need the group name for their slug. */
export function libraryUrl(
  type: "user" | "group",
  id: string,
  collectionKey?: string | null,
  groupName?: string | null
): string {
  if (type === "user") {
    return collectionKey
      ? `https://www.zotero.org/mylibrary/collections/${collectionKey}`
      : "https://www.zotero.org/mylibrary";
  }
  const slug = groupName ? groupSlug(groupName) : "";
  if (!slug) {
    const base = `https://www.zotero.org/groups/${id}/items`;
    return collectionKey ? `${base}/collection/${collectionKey}` : base;
  }
  const base = `https://www.zotero.org/groups/${id}/${slug}`;
  return collectionKey ? `${base}/collections/${collectionKey}/collection` : `${base}/library`;
}
