import { normalizeDoi, normalizeTitle } from "./normalize";
import type { ParsedRef, RecordRow } from "./types";

/**
 * OpenAlex client for snowballing (Webster and Watson's go backward /
 * go forward), routed through /api/openalex. Free, keyless API.
 */

export type OaWork = {
  id: string; // https://openalex.org/W...
  doi: string | null;
  display_name: string | null;
  publication_year: number | null;
  cited_by_count: number;
  type?: string | null;
  referenced_works?: string[];
  authorships?: { author?: { display_name?: string | null } }[];
  primary_location?: {
    source?: {
      display_name?: string | null;
      type?: string | null;
    } | null;
    landing_page_url?: string | null;
  } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
};

const SELECT =
  "id,doi,display_name,publication_year,cited_by_count,type,referenced_works,authorships,primary_location,abstract_inverted_index";

/**
 * A short label when a work is probably not a peer reviewed journal or
 * conference article: "preprint", "report", "dissertation", "book
 * chapter", and so on. Null for the default journal article case.
 * Advisory only; OpenAlex typing is imperfect, so eligibility calls
 * still belong to screening.
 */
export function workKind(w: OaWork): string | null {
  const t = (w.type ?? "").toLowerCase();
  const src = (w.primary_location?.source?.type ?? "").toLowerCase();
  if (t === "article" || t === "review") {
    if (src === "repository") return "preprint";
    return null;
  }
  if (!t) return null;
  return t.replace(/-/g, " ");
}

/**
 * OpenAlex said "slow down" (or was briefly down) and kept saying it
 * after several polite retries. Nothing is wrong with the paper; the
 * caller should leave it for a later try rather than report a failure.
 */
export class OpenAlexBusyError extends Error {
  /** When OpenAlex will answer again, if known (daily limit). */
  until: Date | null;
  /** The free daily allowance is used up (resets at midnight UTC). */
  daily: boolean;
  /** The site already sends an OpenAlex API key. */
  keyed: boolean;
  constructor(opts: { until?: Date | null; daily?: boolean; keyed?: boolean } = {}) {
    super(
      opts.daily
        ? "OpenAlex's daily allowance for this site is used up."
        : "OpenAlex is busy right now. Try again in a minute."
    );
    this.name = "OpenAlexBusyError";
    this.until = opts.until ?? null;
    this.daily = opts.daily ?? false;
    this.keyed = opts.keyed ?? false;
  }
}

export function isOpenAlexBusy(e: unknown): e is OpenAlexBusyError {
  return e instanceof OpenAlexBusyError;
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
/** Minimum gap between request starts, well under OpenAlex's 10 per second. */
const MIN_GAP_MS = 150;
/** Waits longer than this are not worth sitting through in the browser. */
const MAX_WAIT_MS = 15000;
let nextSlot = 0;
/** Set when OpenAlex has said "not until later"; calls fail fast until then. */
let blocked: OpenAlexBusyError | null = null;

/** For tests. */
export function resetOpenAlexState() {
  nextSlot = 0;
  blocked = null;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Wait for this request's turn, so bursts are spread out. */
async function pace(sleep: (ms: number) => Promise<void>) {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + MIN_GAP_MS;
  if (at > now) await sleep(at - now);
}

/** Backoff for attempt n (0 based), honouring Retry-After when given. */
export function backoffMs(attempt: number, retryAfter: string | null): number {
  const after = Number(retryAfter);
  if (Number.isFinite(after) && after > 0) return after * 1000;
  return Math.min(1500 * 2 ** attempt, 8000) + Math.floor(Math.random() * 300);
}

/**
 * GET an OpenAlex works path through /api/openalex. Requests are paced,
 * and short rate limits or brief outages are retried with backoff
 * (about ten seconds in total). A daily limit, or a wait too long to
 * sit through, fails at once with OpenAlexBusyError, and so does every
 * later call until that wait is over, so a run never hangs.
 */
export async function oa<T>(
  path: string,
  {
    fetcher = fetch,
    sleep = realSleep,
    attempts = 3,
  }: {
    fetcher?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    attempts?: number;
  } = {}
): Promise<T> {
  if (blocked) {
    if (blocked.until && blocked.until.getTime() > Date.now()) throw blocked;
    blocked = null;
  }
  for (let attempt = 0; attempt < attempts; attempt++) {
    await pace(sleep);
    let res: Response | null = null;
    try {
      res = await fetcher(`/api/openalex?u=${encodeURIComponent(path)}`);
    } catch {
      res = null; // network blip: retry
    }
    if (res && !RETRYABLE.has(res.status)) {
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          typeof body?.error === "string"
            ? body.error
            : `OpenAlex request failed (${res.status})`
        );
      }
      if (body !== null) return body as T;
    }
    let wait = backoffMs(attempt, res?.headers.get("retry-after") ?? null);
    if (res?.status === 429) {
      const body = (await res.json().catch(() => null)) as
        | { reason?: string | null; keyed?: boolean }
        | null;
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      const daily = body?.reason === "daily_budget";
      if (daily || wait > MAX_WAIT_MS) {
        const secs = daily
          ? Number.isFinite(reset) && reset > 0
            ? reset
            : secondsToUtcMidnight()
          : wait / 1000;
        blocked = new OpenAlexBusyError({
          daily,
          until: new Date(Date.now() + secs * 1000),
          keyed: Boolean(body?.keyed),
        });
        throw blocked;
      }
    }
    if (attempt < attempts - 1) {
      wait = Math.min(wait, MAX_WAIT_MS);
      // Push everyone else back too, so a 429 cools the whole run down.
      nextSlot = Math.max(nextSlot, Date.now() + wait);
      await sleep(wait);
    }
  }
  throw new OpenAlexBusyError();
}

function secondsToUtcMidnight(): number {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.ceil((next - now.getTime()) / 1000);
}

/** Rebuild an abstract from OpenAlex's inverted index format. */
export function reconstructAbstract(
  inv: Record<string, number[]> | null | undefined
): string | null {
  if (!inv) return null;
  const words: string[] = [];
  for (const [word, positions] of Object.entries(inv)) {
    for (const p of positions) words[p] = word;
  }
  const s = words.join(" ").replace(/\s+/g, " ").trim();
  return s || null;
}

/** Map an OpenAlex work to the app's record shape. */
export function workToRef(w: OaWork): ParsedRef {
  return {
    title: w.display_name ?? "(untitled)",
    authors:
      w.authorships
        ?.map((a) => a.author?.display_name)
        .filter((x): x is string => Boolean(x))
        .join("; ") || null,
    year: w.publication_year ?? null,
    venue: w.primary_location?.source?.display_name ?? null,
    abstract: reconstructAbstract(w.abstract_inverted_index),
    doi: w.doi ? w.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, "") : null,
    url: w.primary_location?.landing_page_url ?? w.id ?? null,
  };
}

/** OpenAlex id tail ("W123...") from a full id URL. */
export function shortId(id: string): string {
  return id.replace(/^https?:\/\/openalex\.org\//, "");
}

export type ResolvableRecord = Pick<
  RecordRow,
  "title" | "doi" | "norm_doi" | "norm_title"
>;

/** Word overlap (Dice) of two normalized titles, 0..1. */
export function titleSimilarity(a: string, b: string): number {
  const ta = a.split(" ").filter(Boolean);
  const tb = new Set(b.split(" ").filter(Boolean));
  if (ta.length === 0 || tb.size === 0) return 0;
  const sa = new Set(ta);
  let shared = 0;
  for (const t of sa) if (tb.has(t)) shared++;
  return (2 * shared) / (sa.size + tb.size);
}

/**
 * Pick the OpenAlex work that is the same paper as a record's title:
 * an exact normalized match, or a near match (subtitle dropped or
 * punctuation differences) when it is clearly the closest one.
 */
export function bestTitleMatch(
  target: string,
  works: OaWork[]
): OaWork | null {
  if (!target) return null;
  let best: OaWork | null = null;
  let bestScore = 0;
  for (const w of works) {
    const t = normalizeTitle(w.display_name ?? "");
    if (!t) continue;
    if (t === target) return w;
    let score = titleSimilarity(target, t);
    // One title is the other plus or minus a subtitle.
    const [short, long] = t.length < target.length ? [t, target] : [target, t];
    if (short.length >= 25 && long.startsWith(short)) score = Math.max(score, 0.95);
    if (score > bestScore) {
      bestScore = score;
      best = w;
    }
  }
  return bestScore >= 0.9 ? best : null;
}

/** Title fallback: a strict title search, then a broader search. */
async function resolveByTitle(record: ResolvableRecord): Promise<OaWork | null> {
  // Commas and colons are filter syntax in OpenAlex.
  const q = encodeURIComponent(
    record.title.slice(0, 200).replace(/[,:|]/g, " ").replace(/\s+/g, " ").trim()
  );
  if (!q) return null;
  const target = record.norm_title ?? normalizeTitle(record.title);
  const strict = await oa<{ results: OaWork[] }>(
    `works?filter=title.search:${q}&per-page=10&select=${SELECT}`
  );
  const hit = bestTitleMatch(target, strict.results ?? []);
  if (hit) return hit;
  const broad = await oa<{ results: OaWork[] }>(
    `works?search=${q}&per-page=10&select=${SELECT}`
  );
  return bestTitleMatch(target, broad.results ?? []);
}

/**
 * Resolve one of our records to an OpenAlex work (DOI first, title
 * fallback). Null means OpenAlex does not have it; OpenAlexBusyError
 * means it could not be asked right now.
 */
export async function resolveWork(record: ResolvableRecord): Promise<OaWork | null> {
  const doi = record.norm_doi ?? normalizeDoi(record.doi);
  if (doi) {
    try {
      const w = await oa<OaWork>(
        `works/doi:${encodeURIComponent(doi)}?select=${SELECT}`
      );
      if (w?.id) return w;
    } catch (e) {
      if (isOpenAlexBusy(e)) throw e;
      /* not found by DOI: fall through to title search */
    }
  }
  return resolveByTitle(record);
}

export type Resolution<R> = {
  /** Record -> its OpenAlex work. */
  found: Map<R, OaWork>;
  /** Not in OpenAlex by DOI or title. */
  missing: R[];
  /** OpenAlex was busy; try these again later. */
  busy: R[];
};

/**
 * Resolve many records at once: one batched DOI lookup for every
 * record with a DOI (50 per request), then a title search for the
 * rest. Never throws for rate limits; those records come back in busy.
 */
export async function resolveWorks<R extends ResolvableRecord>(
  records: R[],
  onProgress?: (done: number, total: number) => void
): Promise<Resolution<R> & { blocked: OpenAlexBusyError | null }> {
  const found = new Map<R, OaWork>();
  const missing: R[] = [];
  const busy: R[] = [];
  const byDoi = new Map<string, R[]>();
  for (const r of records) {
    const d = r.norm_doi ?? normalizeDoi(r.doi);
    if (d && !/[|,]/.test(d)) byDoi.set(d, [...(byDoi.get(d) ?? []), r]);
  }
  const dois = [...byDoi.keys()];
  for (let i = 0; i < dois.length; i += 50) {
    const chunk = dois.slice(i, i + 50);
    try {
      const res = await oa<{ results: OaWork[] }>(
        `works?filter=doi:${chunk.map(encodeURIComponent).join("|")}&per-page=50&select=${SELECT}`
      );
      for (const w of res.results ?? []) {
        for (const r of byDoi.get(normalizeDoi(w.doi) ?? "") ?? []) found.set(r, w);
      }
    } catch {
      /* the title fallback below gets another go at these */
    }
  }
  let done = 0;
  for (const r of records) {
    if (!found.has(r) && blocked) {
      // OpenAlex said "not until later": don't ask again for the rest.
      busy.push(r);
    } else if (!found.has(r)) {
      try {
        const w = await resolveWork(r);
        if (w) found.set(r, w);
        else missing.push(r);
      } catch (e) {
        if (isOpenAlexBusy(e)) busy.push(r);
        else missing.push(r);
      }
    }
    onProgress?.(++done, records.length);
  }
  return { found, missing, busy, blocked };
}

/** Metadata for a list of OpenAlex ids, batched 50 per request. */
export async function fetchWorksByIds(ids: string[]): Promise<OaWork[]> {
  const out: OaWork[] = [];
  const unique = [...new Set(ids.map(shortId))];
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50).join("|");
    const res = await oa<{ results: OaWork[] }>(
      `works?filter=openalex:${chunk}&per-page=50&select=${SELECT}`
    );
    out.push(...(res.results ?? []));
  }
  return out;
}

/**
 * Best open access PDF url per DOI, from OpenAlex's OA data (fed by
 * Unpaywall). Only https urls are returned.
 */
export async function fetchOaPdfUrls(dois: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const clean = dois.filter((d) => d && !/[|,]/.test(d));
  for (let i = 0; i < clean.length; i += 40) {
    const chunk = clean.slice(i, i + 40);
    try {
      const res = await oa<{
        results: {
          doi: string | null;
          best_oa_location?: { pdf_url?: string | null } | null;
        }[];
      }>(
        `works?filter=doi:${chunk.join("|")}&per-page=50&select=doi,best_oa_location`
      );
      for (const w of res.results ?? []) {
        const d = normalizeDoi(w.doi);
        const u = w.best_oa_location?.pdf_url;
        if (d && u && /^https:\/\//.test(u)) out.set(d, u);
      }
    } catch {
      /* skip this chunk */
    }
  }
  return out;
}

export type ForwardResult = {
  works: OaWork[];
  total: number;
  truncated: boolean;
};

/**
 * Works citing the given work, capped. `newestFirst` keeps the most
 * recent citers when a mega cited seed exceeds the cap; otherwise the
 * most cited citers are kept.
 */
export async function fetchCiting(
  workId: string,
  opts: { cap?: number; newestFirst?: boolean } = {}
): Promise<ForwardResult> {
  const cap = opts.cap ?? 400;
  const sort = opts.newestFirst
    ? "publication_date:desc"
    : "cited_by_count:desc";
  const works: OaWork[] = [];
  let cursor = "*";
  let total = 0;
  while (works.length < cap && cursor) {
    const res = await oa<{
      results: OaWork[];
      meta: { count: number; next_cursor: string | null };
    }>(
      `works?filter=cites:${shortId(workId)}&sort=${sort}&per-page=200&cursor=${encodeURIComponent(cursor)}&select=${SELECT}`
    );
    total = res.meta?.count ?? works.length;
    works.push(...(res.results ?? []));
    cursor = res.meta?.next_cursor ?? "";
    if (!res.results || res.results.length === 0) break;
  }
  return {
    works: works.slice(0, cap),
    total,
    truncated: total > Math.min(works.length, cap),
  };
}

/** Referenced works (backward direction) of an already resolved work. */
export async function fetchReferenced(work: OaWork): Promise<OaWork[]> {
  const ids = work.referenced_works ?? [];
  if (ids.length === 0) return [];
  return fetchWorksByIds(ids);
}
