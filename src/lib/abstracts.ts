import { normalizeDoi } from "./normalize";
import {
  isOpenAlexBusy,
  oa,
  reconstructAbstract,
  resolveWork,
  type OaWork,
} from "./openalex";
import type { RecordRow } from "./types";

/**
 * Fill missing abstracts from free scholarly APIs, best source first:
 * OpenAlex (batch by DOI), Semantic Scholar (batch by DOI), Crossref
 * (per DOI), and OpenAlex title matching for records without a DOI.
 */

export type AbstractUpdate = {
  recordId: string;
  abstract: string;
  source: string;
};

/** Strip JATS/XML markup and entities from a Crossref abstract. */
export function jatsToText(raw: string): string {
  return raw
    .replace(/<jats:title[^>]*>[\s\S]*?<\/jats:title>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) =>
      String.fromCodePoint(parseInt(n, 16))
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function tidy(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Does this text plausibly read as an abstract? Scholarly indexes
 * (OpenAlex especially) sometimes store junk in the abstract field:
 * author lists, the paper's reference section, or one line publisher
 * notes. Rejecting those beats importing them; a blank abstract can be
 * filled from another source or pasted by hand.
 */
export function plausibleAbstract(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const text = raw.trim();
  if (text.length < 120) return false;
  const words = text.split(/\s+/);
  if (words.length < 25) return false;
  // Reference lists: dense years in parentheses, DOIs, bracket numbers.
  const years = (text.match(/\((?:1[89]|20)\d{2}\)/g) ?? []).length;
  const dois = (text.match(/\bdoi\b|doi\.org/gi) ?? []).length;
  const brackets = (text.match(/\[\d+\]/g) ?? []).length;
  if (years + dois >= 5 || brackets >= 6) return false;
  if (years + dois + brackets >= 3 && (years + dois + brackets) / words.length > 0.02) {
    return false;
  }
  // Author lists: mostly capitalized tokens with dense separators.
  const caps = words.filter((w) => /^[A-Z]/.test(w)).length;
  const seps = (text.match(/[,;]/g) ?? []).length;
  if (caps / words.length > 0.6 && seps >= words.length / 5) return false;
  return true;
}

export type AbstractSearchResult = {
  updates: AbstractUpdate[];
  notes: string[];
};

function dig(obj: unknown, ...keys: string[]): unknown {
  let cur: unknown = obj;
  for (const k of keys) {
    if (cur && typeof cur === "object" && !Array.isArray(cur)) {
      cur = (cur as Record<string, unknown>)[k];
    } else {
      return undefined;
    }
  }
  return cur;
}

/** Abstract text from a Europe PMC search response, if any. */
export function europePmcAbstract(body: unknown): string | null {
  const result = dig(body, "resultList", "result");
  const first = Array.isArray(result) ? result[0] : result;
  const abs = dig(first, "abstractText");
  return typeof abs === "string" && abs.trim() ? abs : null;
}

/** Abstract text from an OpenAIRE publications response, if any. */
export function openaireAbstract(body: unknown): string | null {
  let result = dig(body, "response", "results", "result");
  if (Array.isArray(result)) result = result[0];
  const desc = dig(result, "metadata", "oaf:entity", "oaf:result", "description");
  const list = Array.isArray(desc) ? desc : desc != null ? [desc] : [];
  for (const d of list) {
    if (typeof d === "string" && d.trim()) return d;
    const s = dig(d, "$");
    if (typeof s === "string" && s.trim()) return s;
  }
  return null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/**
 * The abstract from a publisher landing page's HTML: Highwire/Dublin
 * Core/Open Graph meta tags, JSON-LD, or IEEE's embedded metadata.
 * Returns the longest candidate that reads as a full abstract;
 * truncated teasers ("...") are ignored.
 */
export function landingPageAbstract(html: string): string | null {
  const candidates: string[] = [];
  const metaRe = /<meta\s+[^>]*>/gi;
  const wanted =
    /^(citation_abstract|dc\.description|dcterms\.abstract|dcterms\.description|og:description|twitter:description|description)$/i;
  for (const tag of html.match(metaRe) ?? []) {
    const name = /(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!name || !wanted.test(name.trim())) continue;
    const content =
      /content\s*=\s*"([^"]*)"/i.exec(tag)?.[1] ?? /content\s*=\s*'([^']*)'/i.exec(tag)?.[1];
    if (content) candidates.push(content);
  }
  for (const m of html.matchAll(
    /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi
  )) {
    for (const k of m[1].matchAll(/"(?:abstract|description)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
      try {
        candidates.push(JSON.parse(`"${k[1]}"`));
      } catch {
        /* skip */
      }
    }
  }
  // IEEE Xplore: xplGlobal.document.metadata = {..."abstract":"..."}
  const ieee = /"abstract"\s*:\s*"((?:[^"\\]|\\.){120,})"/.exec(html);
  if (ieee) {
    try {
      candidates.push(JSON.parse(`"${ieee[1]}"`));
    } catch {
      /* skip */
    }
  }
  let best: string | null = null;
  for (const c of candidates) {
    const text = jatsToText(decodeEntities(c)).replace(/^abstract[\s.:—–-]+/i, "");
    if (/(\.\.\.|…)$/.test(text)) continue;
    if (!plausibleAbstract(text)) continue;
    if (!best || text.length > best.length) best = text;
  }
  return best;
}

/**
 * Pull the abstract out of a paper's first pages of extracted text.
 * Conservative: requires an explicit "Abstract" marker and returns null
 * unless the captured span still reads as a plausible abstract.
 */
export function abstractFromPdfText(text: string): string | null {
  const t = text.replace(/\s+/g, " ").trim();
  const m = /\babstract\b[\s.:—–-]*/i.exec(t.slice(0, 6000));
  if (!m) return null;
  const rest = t.slice(m.index + m[0].length, m.index + m[0].length + 4000);
  const ends: number[] = [];
  const endRe =
    /\b(keywords?\s*[:.—–-]|index terms|jel classification|ccs concepts|acm reference format|1\s*[.:]?\s+introduction\b|i\s*\.\s+introduction\b)/i;
  const em = endRe.exec(rest);
  if (em) ends.push(em.index);
  // A bare capitalized "Introduction" heading, but only once a real
  // abstract length has passed, so in-text mentions do not truncate.
  const intro = / Introduction /.exec(rest.slice(300));
  if (intro) ends.push(300 + intro.index);
  let abs = ends.length > 0 ? rest.slice(0, Math.min(...ends)) : rest.slice(0, 2600);
  if (ends.length === 0) {
    const lastDot = abs.lastIndexOf(". ");
    if (lastDot > 200) abs = abs.slice(0, lastDot + 1);
  }
  abs = abs.trim();
  return plausibleAbstract(abs) ? abs : null;
}

/** The record fields abstract lookup needs; RecordRow satisfies this. */
export type LookupRecord = Pick<
  RecordRow,
  "id" | "title" | "abstract" | "doi" | "norm_doi" | "norm_title"
>;

/**
 * Find abstracts for every record in `records` whose abstract is
 * missing or fails the plausibility check (junk from an index). Pure
 * lookup: returns proposed updates, does not write to the database.
 */
/** Per lookup time limit in the browser (the server gives up at 8 s). */
const PER_DOI_TIMEOUT_MS = 12000;

export async function findMissingAbstracts(
  records: LookupRecord[],
  onProgress: (msg: string) => void
): Promise<AbstractSearchResult> {
  const missing = records.filter((r) => !plausibleAbstract(r.abstract));
  const updates: AbstractUpdate[] = [];
  const notes: string[] = [];
  const found = new Set<string>();

  const byDoi = new Map<string, LookupRecord[]>();
  const noDoi: LookupRecord[] = [];
  for (const r of missing) {
    const d = r.norm_doi ?? normalizeDoi(r.doi);
    // Pipes and commas are OpenAlex filter syntax; such DOIs are rare
    // and go through the title matching fallback instead.
    if (d && !/[|,]/.test(d)) {
      const list = byDoi.get(d) ?? [];
      list.push(r);
      byDoi.set(d, list);
    } else {
      noDoi.push(r);
    }
  }
  const push = (doi: string, text: string, source: string) => {
    for (const r of byDoi.get(doi) ?? []) {
      if (found.has(r.id)) continue;
      found.add(r.id);
      updates.push({ recordId: r.id, abstract: text, source });
    }
  };

  // 1) OpenAlex, batched by DOI. A batch that fails is tried again in
  // smaller pieces, since OpenAlex can refuse wide OR filters.
  const dois = [...byDoi.keys()];
  const oaBatch = async (chunk: string[]) => {
    const res = await oa<{ results: OaWork[] }>(
      `works?filter=doi:${chunk.join("|")}&per-page=50&select=doi,abstract_inverted_index`
    );
    for (const w of res.results ?? []) {
      const d = normalizeDoi(w.doi);
      if (!d) continue;
      const text = reconstructAbstract(w.abstract_inverted_index);
      if (text && plausibleAbstract(text)) push(d, tidy(text), "OpenAlex");
    }
  };
  let oaFailed = 0;
  for (let i = 0; i < dois.length; i += 40) {
    onProgress(
      `OpenAlex: checking DOIs ${Math.min(i + 40, dois.length)}/${dois.length}...`
    );
    const chunk = dois.slice(i, i + 40);
    try {
      await oaBatch(chunk);
    } catch (e) {
      if (isOpenAlexBusy(e) && e.until) {
        oaFailed += dois.length - i;
        break;
      }
      for (let j = 0; j < chunk.length; j += 10) {
        try {
          await oaBatch(chunk.slice(j, j + 10));
        } catch {
          oaFailed += chunk.slice(j, j + 10).length;
        }
      }
    }
  }
  if (oaFailed > 0) {
    notes.push(`OpenAlex could not be asked about ${oaFailed} DOI(s) this time.`);
  }

  // 2) Semantic Scholar, batched, for what OpenAlex lacked. The server
  // retries its rate limits; a failed batch is skipped, not the rest.
  const forS2 = dois.filter((d) =>
    (byDoi.get(d) ?? []).some((r) => !found.has(r.id))
  );
  let s2Failures = 0;
  for (let i = 0; i < forS2.length; i += 100) {
    const chunk = forS2.slice(i, i + 100);
    onProgress(
      `Semantic Scholar: checking DOIs ${Math.min(i + 100, forS2.length)}/${forS2.length}...`
    );
    try {
      const res = await fetch("/api/abstracts", {
        signal: AbortSignal.timeout(40000),
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: chunk }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof body?.error === "string" ? body.error : "request failed"
        );
      }
      (body.results as (string | null)[]).forEach((abs, j) => {
        if (abs && plausibleAbstract(abs)) {
          push(chunk[j], tidy(abs), "Semantic Scholar");
        }
      });
    } catch {
      if (++s2Failures >= 2) {
        notes.push("Semantic Scholar was busy, so part of it was skipped this time.");
        break;
      }
    }
  }

  // 3) Per-DOI fallbacks for the remainder: Crossref (publisher
  // deposits), OpenAIRE (European repository aggregation), Europe PMC
  // (life and social science mirrors), and last the publisher's own
  // landing page, whose meta tags usually carry the abstract.
  const PER_DOI_SOURCES = [
    { src: "crossref", label: "Crossref" },
    { src: "openaire", label: "OpenAIRE" },
    { src: "europepmc", label: "Europe PMC" },
    { src: "landing", label: "Publisher page" },
  ];
  for (const { src, label } of PER_DOI_SOURCES) {
    const todo = dois.filter((d) =>
      (byDoi.get(d) ?? []).some((r) => !found.has(r.id))
    );
    if (todo.length === 0) break;
    // A few lookups at a time, each with a time limit. If a source
    // keeps failing it is skipped for the rest of the run instead of
    // stalling everything.
    let next = 0;
    let checked = 0;
    let failStreak = 0;
    let gaveUp = false;
    const worker = async () => {
      while (!gaveUp && next < todo.length) {
        const doi = todo[next++];
        let ok = false;
        try {
          const res = await fetch(
            `/api/abstracts?src=${src}&doi=${encodeURIComponent(doi)}`,
            { signal: AbortSignal.timeout(PER_DOI_TIMEOUT_MS) }
          );
          if (res.ok) {
            const body = await res.json();
            ok = !body.unavailable;
            if (typeof body.abstract === "string") {
              const text = jatsToText(body.abstract);
              if (text && plausibleAbstract(text)) push(doi, text, label);
            }
          }
        } catch {
          /* timed out: counts as a failure */
        }
        failStreak = ok ? 0 : failStreak + 1;
        if (failStreak >= 5) gaveUp = true;
        checked++;
        onProgress(`${label}: checking DOIs ${checked}/${todo.length}...`);
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    if (gaveUp) {
      notes.push(`${label} was not responding, so it was skipped this time.`);
    }
  }

  // 4) No DOI: match by title in OpenAlex, then follow its DOI.
  for (let i = 0; i < noDoi.length; i++) {
    const r = noDoi[i];
    onProgress(`Title matching ${i + 1}/${noDoi.length} records without DOI...`);
    try {
      const w = await resolveWork(r);
      if (!w) continue;
      const text = reconstructAbstract(w.abstract_inverted_index);
      if (text && plausibleAbstract(text)) {
        found.add(r.id);
        updates.push({
          recordId: r.id,
          abstract: tidy(text),
          source: "OpenAlex (title match)",
        });
        continue;
      }
      const d = normalizeDoi(w.doi);
      if (!d) continue;
      const res = await fetch(`/api/abstracts?doi=${encodeURIComponent(d)}`, {
        signal: AbortSignal.timeout(PER_DOI_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const body = await res.json();
      if (typeof body.abstract === "string") {
        const cleaned = jatsToText(body.abstract);
        if (cleaned && plausibleAbstract(cleaned)) {
          found.add(r.id);
          updates.push({
            recordId: r.id,
            abstract: cleaned,
            source: "Crossref (title match)",
          });
        }
      }
    } catch {
      /* skip this record */
    }
  }

  return { updates, notes };
}
