/**
 * Open access status of a record, and what it means for sending the
 * paper's full text to an AI provider.
 *
 * Source: OpenAlex (docs.openalex.org, Work.open_access and
 * Work.best_oa_location). OpenAlex's open access data is Unpaywall's
 * (both are run by OurResearch, and Unpaywall now serves from the same
 * index), so the status and license match what Unpaywall reports. We
 * use OpenAlex because the app already uses it, it is keyless, and it
 * answers up to 50 DOIs per request, where Unpaywall takes one DOI per
 * call and requires a contact email on every request. Semantic
 * Scholar's isOpenAccess is a single flag with no license and has
 * weaker coverage, so it is not used.
 *
 * Status is advisory. It describes the best open copy OpenAlex knows
 * about, not the specific PDF a reviewer uploaded, so the app warns
 * whenever the publisher's version is not openly licensed.
 */

/** The shape OpenAlex returns for the fields we read. */
export type OaWorkAccess = {
  doi?: string | null;
  open_access?: {
    is_oa?: boolean | null;
    oa_status?: string | null;
    oa_url?: string | null;
  } | null;
  best_oa_location?: {
    license?: string | null;
    version?: string | null;
    pdf_url?: string | null;
    landing_page_url?: string | null;
  } | null;
  primary_location?: {
    license?: string | null;
    version?: string | null;
  } | null;
};

/** What we cache on each record (migration 0028). */
export type OaFields = {
  oa_is_oa: boolean | null;
  /** diamond, gold, hybrid, green, bronze, closed; or "not_found". */
  oa_status: string | null;
  oa_license: string | null;
  oa_url: string | null;
  oa_checked_at: string | null;
};

/**
 * How safe it looks to send this paper's full text to an AI provider.
 * - open_license: the publisher's version carries an open license
 *   (Creative Commons or public domain). No warning.
 * - open_copy: an openly licensed copy exists in a repository (green),
 *   but the publisher's version may not be licensed that way.
 * - free_to_read: free to read on the web, with no open license
 *   (bronze, or an open copy with no stated license).
 * - closed: subscription or paywalled.
 * - unknown: no DOI, not found in OpenAlex, or not checked yet.
 */
export type AiClearance =
  | "open_license"
  | "open_copy"
  | "free_to_read"
  | "closed"
  | "unknown";

/** Creative Commons (any variant), CC0 and public domain count as open. */
export function isOpenLicense(license: string | null | undefined): boolean {
  if (!license) return false;
  const l = license.toLowerCase().replace(/^https?:\/\/openalex\.org\/licenses\//, "");
  return l.startsWith("cc") || l === "public-domain" || l === "pd";
}

/** Turn an OpenAlex work into the fields cached on the record. */
export function oaFieldsFromWork(w: OaWorkAccess, now = new Date()): OaFields {
  const oa = w.open_access ?? {};
  const best = w.best_oa_location ?? null;
  const license =
    best?.license ?? (oa.is_oa ? w.primary_location?.license ?? null : null);
  return {
    oa_is_oa: typeof oa.is_oa === "boolean" ? oa.is_oa : null,
    oa_status: oa.oa_status ? oa.oa_status.toLowerCase() : null,
    oa_license: license ? license.toLowerCase() : null,
    oa_url: oa.oa_url ?? best?.pdf_url ?? best?.landing_page_url ?? null,
    oa_checked_at: now.toISOString(),
  };
}

/** Cached fields for a DOI OpenAlex does not know. */
export function notFoundFields(now = new Date()): OaFields {
  return {
    oa_is_oa: null,
    oa_status: "not_found",
    oa_license: null,
    oa_url: null,
    oa_checked_at: now.toISOString(),
  };
}

export function aiClearance(
  rec: Partial<Pick<OaFields, "oa_is_oa" | "oa_status" | "oa_license" | "oa_checked_at">>
): AiClearance {
  const status = (rec.oa_status ?? "").toLowerCase();
  if (!rec.oa_checked_at || !status || status === "not_found") return "unknown";
  if (status === "closed" || rec.oa_is_oa === false) return "closed";
  const open = isOpenLicense(rec.oa_license);
  if (status === "gold" || status === "diamond" || status === "hybrid") {
    return open ? "open_license" : "free_to_read";
  }
  if (status === "green") return open ? "open_copy" : "free_to_read";
  // bronze, or anything new OpenAlex adds later.
  return "free_to_read";
}

/** Everything except an openly licensed publisher version needs a yes. */
export function needsAck(c: AiClearance): boolean {
  return c !== "open_license";
}

export const CLEARANCE_LABEL: Record<AiClearance, string> = {
  open_license: "Open license",
  open_copy: "Open copy elsewhere",
  free_to_read: "Free to read, no open license",
  closed: "Not open access",
  unknown: "Status unknown",
};

export const CLEARANCE_HELP: Record<AiClearance, string> = {
  open_license:
    "The publisher's version carries a Creative Commons or public domain license, which generally permits this kind of reuse.",
  open_copy:
    "An openly licensed copy (often the accepted manuscript) is in a repository. That license may not cover the publisher's PDF; if your PDF came from a library or publisher site, consider uploading the open copy instead.",
  free_to_read:
    "The paper can be read for free, but it has no open license, so the publisher's or your library's terms still apply.",
  closed:
    "This is a subscription paper. Publisher and library licenses often forbid uploading full text to third party AI services.",
  unknown:
    "No DOI, or OpenAlex does not know this paper, so its status could not be checked. Treat it as restricted unless you know otherwise.",
};

/** Human readable license, e.g. "CC BY-NC". */
export function licenseLabel(license: string | null | undefined): string | null {
  if (!license) return null;
  const l = license.toLowerCase();
  if (l.startsWith("cc")) return l.toUpperCase().replace(/^CC-/, "CC ");
  if (l === "public-domain") return "Public domain";
  return l.replace(/-/g, " ");
}

/** The DOI form OpenAlex's doi filter accepts (bare, lowercase). */
export function bareDoi(doi: string | null | undefined): string | null {
  if (!doi) return null;
  const d = doi
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, "")
    .replace(/^doi:\s*/, "");
  return /^10\.\d{4,9}\/\S+$/.test(d) ? d : null;
}

/** What a lookup found, and the DOIs it could not check this time. */
export type OaLookup = {
  found: Map<string, OaFields>;
  /** Not checked (rate limit or outage); leave them for a later run. */
  failed: Set<string>;
};

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/**
 * Look up open access status for DOIs in OpenAlex, 50 per request.
 * Rate limits (429) and server errors are retried with backoff,
 * honouring Retry-After. If a request still fails, it and the rest are
 * returned in failed instead of throwing, so the caller can leave those
 * records unchecked and try again later without bothering anyone.
 * DOIs OpenAlex does not return are left out of found; callers cache
 * those with notFoundFields(). OPENALEX_MAILTO, when set, puts
 * requests in OpenAlex's polite pool.
 */
export async function lookupOpenAccess(
  dois: string[],
  fetcher: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): Promise<OaLookup> {
  const found = new Map<string, OaFields>();
  const failed = new Set<string>();
  // Commas and pipes would break the filter syntax; such DOIs exist
  // but are rare, and they simply stay unknown.
  const clean = [...new Set(dois.map(bareDoi).filter((d): d is string => !!d))].filter(
    (d) => !/[|,]/.test(d)
  );
  const mailto =
    typeof process !== "undefined" ? process.env.OPENALEX_MAILTO?.trim() : undefined;
  for (let i = 0; i < clean.length; i += 50) {
    const chunk = clean.slice(i, i + 50);
    const url =
      "https://api.openalex.org/works?per-page=50&select=doi,open_access,best_oa_location,primary_location" +
      (mailto ? `&mailto=${encodeURIComponent(mailto)}` : "") +
      "&filter=doi:" +
      chunk.map(encodeURIComponent).join("|");
    let body = null as { results?: OaWorkAccess[] } | null;
    for (let attempt = 0; attempt < 4; attempt++) {
      let res: Response | null = null;
      try {
        res = await fetcher(url, { headers: { Accept: "application/json" } });
      } catch {
        res = null;
      }
      if (res?.ok) {
        body = (await res.json().catch(() => null)) as typeof body;
        if (body) break;
      } else if (res && !RETRYABLE.has(res.status)) {
        break;
      }
      if (attempt < 3) {
        const after = Number(res?.headers.get("retry-after"));
        const wait =
          Number.isFinite(after) && after > 0 ? Math.min(after, 10) * 1000 : 1000 * 2 ** attempt;
        await sleep(wait);
      }
    }
    if (!body) {
      // Still failing: stop here rather than hammer the API.
      for (const d of clean.slice(i)) failed.add(d);
      break;
    }
    const now = new Date();
    for (const w of body.results ?? []) {
      const d = bareDoi(w.doi);
      if (d) found.set(d, oaFieldsFromWork(w, now));
    }
  }
  return { found, failed };
}
