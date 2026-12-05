import type { ParsedRef } from "@/lib/types";
import { htmlToText } from "@/lib/zotero/map";

/**
 * Pure conversions between Mendeley API documents and SimpleSLR
 * records. The decision tags, stage folder names and the note content
 * are shared with Zotero (src/lib/zotero/map.ts), so both reference
 * managers carry the same labels.
 */

export type MendeleyAuthor = { first_name?: string; last_name?: string };

export type MendeleyDocument = {
  id: string;
  title?: string;
  type?: string;
  authors?: MendeleyAuthor[];
  editors?: MendeleyAuthor[];
  year?: number;
  source?: string;
  abstract?: string;
  identifiers?: { doi?: string; [k: string]: string | undefined };
  websites?: string[];
  tags?: string[];
  group_id?: string;
  file_attached?: boolean;
  last_modified?: string;
};

export type MendeleyFolder = { id: string; name: string; parent_id?: string | null; group_id?: string | null };

export type MendeleyAnnotation = {
  id: string;
  type?: string;
  text?: string;
  document_id?: string;
};

export type MendeleyFile = { id: string; mime_type?: string; file_name?: string; size?: number };

/** A parsed reference that remembers the Mendeley document it came from. */
export type MendeleyRef = ParsedRef & {
  mendeleyId: string;
  mendeleyTags: string[];
  fileAttached: boolean;
};

function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

/** "Last, First; Last, First", the format the RIS and BibTeX parsers use. */
export function authorsOf(doc: Pick<MendeleyDocument, "authors" | "editors">): string | null {
  const people = doc.authors?.length ? doc.authors : (doc.editors ?? []);
  const names = people
    .map((a) => {
      const last = str(a.last_name);
      const first = str(a.first_name);
      if (last && first) return `${last}, ${first}`;
      return last ?? first;
    })
    .filter((n): n is string => Boolean(n));
  return names.length ? names.join("; ") : null;
}

export function documentToRef(doc: MendeleyDocument): MendeleyRef | null {
  const title = str(doc.title);
  if (!title) return null;
  return {
    title,
    authors: authorsOf(doc),
    year: typeof doc.year === "number" && doc.year > 1500 && doc.year < 2100 ? doc.year : null,
    venue: str(doc.source),
    abstract: str(doc.abstract),
    doi: str(doc.identifiers?.doi),
    url: str(doc.websites?.[0]),
    mendeleyId: doc.id,
    mendeleyTags: (doc.tags ?? []).map((t) => t.trim()).filter(Boolean),
    fileAttached: doc.file_attached !== false,
  };
}

export function plainRef(m: MendeleyRef): ParsedRef {
  return { title: m.title, authors: m.authors, year: m.year, venue: m.venue, abstract: m.abstract, doi: m.doi, url: m.url };
}

/** Split a SimpleSLR authors string into Mendeley authors. */
export function authorsToMendeley(authors: string | null): MendeleyAuthor[] {
  if (!authors) return [];
  return authors
    .split(/\s*;\s*|\s+and\s+/i)
    .map((a) => a.trim())
    .filter(Boolean)
    .map((a) => {
      const comma = a.indexOf(",");
      if (comma > 0) return { last_name: a.slice(0, comma).trim(), first_name: a.slice(comma + 1).trim() };
      const parts = a.split(/\s+/);
      return parts.length > 1
        ? { last_name: parts[parts.length - 1], first_name: parts.slice(0, -1).join(" ") }
        : { last_name: a };
    });
}

export type RecordForMendeley = {
  title: string;
  authors: string | null;
  year: number | null;
  venue: string | null;
  abstract: string | null;
  doi: string | null;
  url: string | null;
};

/** A new Mendeley document for a record; journal is the safest type. */
export function recordToDocument(r: RecordForMendeley, tags: string[], groupId: string | null): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    type: "journal",
    title: r.title,
    authors: authorsToMendeley(r.authors),
    tags,
  };
  if (r.venue) doc.source = r.venue;
  if (r.year) doc.year = r.year;
  if (r.abstract) doc.abstract = r.abstract;
  if (r.doi) doc.identifiers = { doi: r.doi };
  if (r.url) doc.websites = [r.url];
  if (groupId) doc.group_id = groupId;
  return doc;
}

/** Folders as "Parent / Child" paths, sorted the way Mendeley lists them. */
export function folderPaths(folders: MendeleyFolder[]): { id: string; path: string }[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const pathOf = (f: MendeleyFolder, depth = 0): string => {
    const parent = f.parent_id ? byId.get(f.parent_id) : undefined;
    return parent && depth < 20 ? `${pathOf(parent, depth + 1)} / ${f.name}` : f.name;
  };
  return folders
    .map((f) => ({ id: f.id, path: pathOf(f) }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: "base" }));
}

/** The note SimpleSLR keeps on a document, as plain text with light structure. */
export const NOTE_MARKER = "SimpleSLR: concept codes and excerpts";

/** Notes on a document other than SimpleSLR's own, as plain text. */
export function notesOf(annotations: MendeleyAnnotation[], ownNoteId: string | null): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  for (const a of annotations) {
    if (a.id === ownNoteId) continue;
    if (a.type && a.type !== "note" && a.type !== "sticky_note") continue;
    const text = htmlToText(a.text ?? "");
    if (!text || text.startsWith(NOTE_MARKER)) continue;
    out.push({ key: a.id, text: text.slice(0, 5000) });
  }
  return out;
}

/** The PDF among a document's files, if any. */
export function pdfOf(files: MendeleyFile[]): string | null {
  const pdf = files.find((f) => f.mime_type === "application/pdf" || /\.pdf$/i.test(f.file_name ?? ""));
  return pdf?.id ?? null;
}

/** "<url>; rel=\"next\"" from a Link header. */
export function nextLink(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="?next"?/i);
    if (m) return m[1];
  }
  return null;
}
