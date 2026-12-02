import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Thin authenticated proxy for the OpenAlex works API, so browser code
 * never depends on OpenAlex CORS behavior. Only /works requests pass
 * through. OpenAlex is free and keyless; see docs.openalex.org.
 *
 * OPENALEX_MAILTO (a contact email) puts requests in OpenAlex's polite
 * pool, and OPENALEX_API_KEY, when set, is passed along too. Rate limit
 * responses keep their 429 status and Retry-After header so the
 * browser client can back off and try again.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const u = searchParams.get("u");
  if (!u || !/^works(\/|\?|$)/.test(u) || u.includes("..")) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const extra: string[] = [];
  const mailto = process.env.OPENALEX_MAILTO?.trim();
  if (mailto) extra.push(`mailto=${encodeURIComponent(mailto)}`);
  const apiKey = process.env.OPENALEX_API_KEY?.trim();
  if (apiKey) extra.push(`api_key=${encodeURIComponent(apiKey)}`);
  const target =
    `https://api.openalex.org/${u}` +
    (extra.length ? `${u.includes("?") ? "&" : "?"}${extra.join("&")}` : "");

  try {
    const res = await fetch(target, {
      headers: { Accept: "application/json" },
      // OpenAlex data changes slowly; a short cache softens rate limits.
      next: { revalidate: 300 },
    });
    const headers: Record<string, string> = {};
    const retryAfter = res.headers.get("retry-after");
    if (retryAfter) headers["Retry-After"] = retryAfter;
    if (res.status === 429) {
      return NextResponse.json(
        { error: "OpenAlex is busy right now.", busy: true },
        { status: 429, headers }
      );
    }
    const body = await res.json().catch(() => null);
    if (body === null) {
      return NextResponse.json(
        { error: `OpenAlex responded ${res.status}.` },
        { status: res.ok ? 502 : res.status, headers }
      );
    }
    return NextResponse.json(body, { status: res.status, headers });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "fetch failed" },
      { status: 502 }
    );
  }
}
