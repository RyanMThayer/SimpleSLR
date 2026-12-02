import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

import {
  europePmcAbstract,
  landingPageAbstract,
  openaireAbstract,
} from "@/lib/abstracts";

/**
 * Authenticated proxy for abstract lookups, keeping third party CORS
 * behavior out of the browser. All sources are free and keyless:
 * GET  ?doi=...&src=crossref|europepmc|openaire|landing
 *      (landing reads the publisher page the DOI points to)
 *      -> one abstract (raw markup allowed; stripped client side)
 * POST {ids: [doi, ...]} -> Semantic Scholar batch (plain abstracts)
 */

const contact = process.env.OPENALEX_MAILTO?.trim();
// Crossref puts requests with a contact address in its polite pool.
const UA = `SimpleSLR (https://simpleslr.de${contact ? `; mailto:${contact}` : ""})`;
const PAGE_UA = "Mozilla/5.0 (compatible; SimpleSLR/1.0; +https://simpleslr.de)";
/** Upstream sources sometimes stall; never hold a request open for long. */
const UPSTREAM_TIMEOUT_MS = 8000;

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function GET(request: Request) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const doi = searchParams.get("doi");
  const src = searchParams.get("src") ?? "crossref";
  if (
    !doi ||
    doi.length > 300 ||
    doi.includes("..") ||
    !["crossref", "europepmc", "openaire", "landing"].includes(src)
  ) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  if (src === "landing") {
    try {
      const html = await fetchLandingPage(doi);
      return NextResponse.json({
        abstract: html ? landingPageAbstract(html) : null,
      });
    } catch {
      return NextResponse.json({ abstract: null, unavailable: true });
    }
  }
  const url =
    src === "europepmc"
      ? `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(
          `DOI:"${doi}"`
        )}&resultType=core&format=json&pageSize=1`
      : src === "openaire"
        ? `https://api.openaire.eu/search/publications?doi=${encodeURIComponent(doi)}&format=json`
        : `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (res.status === 429 || res.status >= 500) {
      // Busy or down: say so, so the browser can skip this source.
      return NextResponse.json({ abstract: null, unavailable: true });
    }
    if (!res.ok) {
      // A 404 just means the source does not know the DOI.
      return NextResponse.json({ abstract: null });
    }
    const body = await res.json();
    const abs =
      src === "europepmc"
        ? europePmcAbstract(body)
        : src === "openaire"
          ? openaireAbstract(body)
          : body?.message?.abstract;
    return NextResponse.json({
      abstract: typeof abs === "string" ? abs : null,
    });
  } catch {
    // Timed out or unreachable: not an error worth showing per DOI.
    return NextResponse.json({ abstract: null, unavailable: true });
  }
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const ids: unknown = body?.ids;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > 450 ||
    ids.some((x) => typeof x !== "string" || x.length > 300)
  ) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const s2Key = process.env.SEMANTIC_SCHOLAR_API_KEY?.trim();
  try {
    let res: Response | null = null;
    // Keyless Semantic Scholar rate limits are shared and bursty: a
    // couple of short retries usually get through.
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(
        "https://api.semanticscholar.org/graph/v1/paper/batch?fields=abstract",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": UA,
            ...(s2Key ? { "x-api-key": s2Key } : {}),
          },
          body: JSON.stringify({ ids: ids.map((d) => `DOI:${d}`) }),
          signal: AbortSignal.timeout(15000),
        }
      );
      if (res.status !== 429 && res.status < 500) break;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    }
    if (!res || !res.ok) {
      return NextResponse.json(
        { error: `Semantic Scholar responded ${res?.status ?? "nothing"}` },
        { status: 502 }
      );
    }
    const arr = await res.json();
    const results = (Array.isArray(arr) ? arr : []).map((w) =>
      w && typeof w.abstract === "string" && w.abstract.trim()
        ? (w.abstract as string)
        : null
    );
    return NextResponse.json({ results });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "fetch failed" },
      { status: 502 }
    );
  }
}

/** Public https hosts only: never follow a redirect into a private network. */
function safeUrl(u: string): URL | null {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const h = url.hostname.toLowerCase();
  if (
    h === "localhost" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    /^[\d.]+$/.test(h) ||
    h.includes(":")
  ) {
    return null;
  }
  return url;
}

/**
 * HTML of the page a DOI resolves to, following up to six redirects
 * by hand so every hop is checked, within about eight seconds, and
 * reading at most 2 MB. Null when the page is not reachable as HTML.
 */
async function fetchLandingPage(doi: string): Promise<string | null> {
  const deadline = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  let url = safeUrl(`https://doi.org/${doi.split("/").map(encodeURIComponent).join("/")}`);
  for (let hop = 0; url && hop < 7; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": PAGE_UA, Accept: "text/html,application/xhtml+xml" },
      signal: deadline,
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      url = loc ? safeUrl(new URL(loc, url).toString()) : null;
      continue;
    }
    if (!res.ok || !/html/i.test(res.headers.get("content-type") ?? "")) return null;
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < 2_000_000) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    return new TextDecoder().decode(Buffer.concat(chunks));
  }
  return null;
}
