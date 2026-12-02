import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OpenAlexBusyError,
  bestTitleMatch,
  oa,
  resetOpenAlexState,
  resolveWorks,
  type OaWork,
} from "./openalex";
import { normalizeTitle } from "./normalize";

const work = (id: string, title: string, doi: string | null = null): OaWork => ({
  id: `https://openalex.org/${id}`,
  doi: doi ? `https://doi.org/${doi}` : null,
  display_name: title,
  publication_year: 2024,
  cited_by_count: 0,
});

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const noSleep = async () => {};

afterEach(() => {
  resetOpenAlexState();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("oa", () => {
  it("retries a rate limit and then succeeds", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ error: "busy" }, 429, { "Retry-After": "1" }))
      .mockResolvedValueOnce(json({ results: [1] }));
    const sleep = vi.fn(noSleep);
    const body = await oa<{ results: number[] }>("works?x", { fetcher, sleep });
    expect(body.results).toEqual([1]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("gives up with OpenAlexBusyError after repeated rate limits", async () => {
    const fetcher = vi.fn(async () => json({ error: "busy" }, 429));
    await expect(oa("works?x", { fetcher, sleep: noSleep, attempts: 3 })).rejects.toBeInstanceOf(
      OpenAlexBusyError
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("fails fast on a daily limit, and for later calls too", async () => {
    const fetcher = vi.fn(async () =>
      json({ error: "busy", reason: "daily_budget", keyed: false }, 429, { "X-RateLimit-Reset": "3600" })
    );
    const err = (await oa("works?x", { fetcher, sleep: noSleep }).catch((e) => e)) as OpenAlexBusyError;
    expect(err).toBeInstanceOf(OpenAlexBusyError);
    expect(err.daily).toBe(true);
    expect(err.until!.getTime()).toBeGreaterThan(Date.now() + 3500 * 1000);
    await expect(oa("works?y", { fetcher, sleep: noSleep })).rejects.toBeInstanceOf(OpenAlexBusyError);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not sit through a long Retry-After", async () => {
    const fetcher = vi.fn(async () => json({ error: "busy" }, 429, { "Retry-After": "600" }));
    const sleep = vi.fn(noSleep);
    await expect(oa("works?x", { fetcher, sleep })).rejects.toBeInstanceOf(OpenAlexBusyError);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalledWith(600000);
  });

  it("does not retry a 404", async () => {
    const fetcher = vi.fn(async () => json({ error: "not found" }, 404));
    await expect(oa("works/doi:x", { fetcher, sleep: noSleep })).rejects.toThrow("not found");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("bestTitleMatch", () => {
  const t = normalizeTitle(
    "AI application in enterprise architecture management: From theory to practice"
  );

  it("takes an exact match", () => {
    const w = work("W1", "AI Application in Enterprise Architecture Management - From Theory to Practice");
    expect(bestTitleMatch(t, [work("W0", "Something else"), w])).toBe(w);
  });

  it("accepts a version without the subtitle", () => {
    const w = work("W2", "AI application in enterprise architecture management");
    expect(bestTitleMatch(t, [w])).toBe(w);
  });

  it("rejects a merely related paper", () => {
    expect(
      bestTitleMatch(t, [work("W3", "Enterprise architecture management in the public sector")])
    ).toBeNull();
  });
});

describe("resolveWorks", () => {
  const rec = (title: string, doi: string | null = null) => ({
    title,
    doi,
    norm_doi: doi,
    norm_title: normalizeTitle(title),
  });

  it("batches DOIs and falls back to title search for the rest", async () => {
    const a = rec("Paper A", "10.1/a");
    const b = rec("Paper B with a long enough title here", "10.1/missing");
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const u = decodeURIComponent(new URL(url, "http://x").searchParams.get("u") ?? "");
        calls.push(u);
        if (u.startsWith("works?filter=doi:")) return json({ results: [work("WA", "Paper A", "10.1/a")] });
        if (u.startsWith("works/doi:")) return json({ error: "not found" }, 404);
        if (u.includes("title.search")) return json({ results: [work("WB", "Paper B with a long enough title here")] });
        return json({ results: [] });
      })
    );
    const res = await resolveWorks([a, b]);
    expect(res.found.get(a)?.id).toContain("WA");
    expect(res.found.get(b)?.id).toContain("WB");
    expect(res.missing).toEqual([]);
    expect(res.busy).toEqual([]);
    expect(calls.filter((c) => c.startsWith("works?filter=doi:"))).toHaveLength(1);
  });

  it("reports busy papers instead of calling them unresolvable", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "busy" }, 429)));
    const a = rec("Paper A", "10.1/a");
    const p = resolveWorks([a]);
    await vi.runAllTimersAsync();
    const res = await p;
    expect(res.busy).toEqual([a]);
    expect(res.missing).toEqual([]);
  });
});
