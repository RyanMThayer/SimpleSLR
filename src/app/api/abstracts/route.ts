import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

import { europePmcAbstract, openaireAbstract } from "@/lib/abstracts";

/**
 * Authenticated proxy for abstract lookups, keeping third party CORS
 * behavior out of the browser. All sources are free and keyless:
 * GET  ?doi=...&src=crossref|europepmc|openaire
 *      -> one abstract (raw markup allowed; stripped client side)
 * POST {ids: [doi, ...]} -> Semantic Scholar batch (plain abstracts)
 */

const UA = "SimpleSLR (https://simpleslr.de)";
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
    !["crossref", "europepmc", "openaire"].includes(src)
  ) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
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
  try {
    const res = await fetch(
      "https://api.semanticscholar.org/graph/v1/paper/batch?fields=abstract",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": UA },
        body: JSON.stringify({ ids: ids.map((d) => `DOI:${d}`) }),
        signal: AbortSignal.timeout(20000),
      }
    );
    if (!res.ok) {
      return NextResponse.json(
        { error: `Semantic Scholar responded ${res.status}` },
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
