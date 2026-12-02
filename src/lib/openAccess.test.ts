import { describe, expect, it } from "vitest";
import {
  aiClearance,
  bareDoi,
  isOpenLicense,
  licenseLabel,
  lookupOpenAccess,
  needsAck,
  oaFieldsFromWork,
} from "./openAccess";

const checked = "2026-11-30T00:00:00.000Z";

describe("aiClearance", () => {
  it("clears gold, diamond and hybrid papers with an open license", () => {
    for (const s of ["gold", "diamond", "hybrid"]) {
      const c = aiClearance({ oa_status: s, oa_is_oa: true, oa_license: "cc-by", oa_checked_at: checked });
      expect(c).toBe("open_license");
      expect(needsAck(c)).toBe(false);
    }
  });

  it("treats green with an open license as an open copy elsewhere", () => {
    expect(
      aiClearance({ oa_status: "green", oa_is_oa: true, oa_license: "cc-by-nc", oa_checked_at: checked })
    ).toBe("open_copy");
  });

  it("treats bronze and unlicensed open papers as free to read only", () => {
    expect(aiClearance({ oa_status: "bronze", oa_is_oa: true, oa_license: null, oa_checked_at: checked })).toBe("free_to_read");
    expect(aiClearance({ oa_status: "gold", oa_is_oa: true, oa_license: "publisher-specific-oa", oa_checked_at: checked })).toBe("free_to_read");
  });

  it("flags closed, not found and unchecked papers", () => {
    expect(aiClearance({ oa_status: "closed", oa_is_oa: false, oa_checked_at: checked })).toBe("closed");
    expect(aiClearance({ oa_status: "not_found", oa_checked_at: checked })).toBe("unknown");
    expect(aiClearance({ oa_status: null, oa_checked_at: checked })).toBe("unknown");
    expect(aiClearance({ oa_status: "gold", oa_license: "cc-by" })).toBe("unknown");
    for (const c of ["open_copy", "free_to_read", "closed", "unknown"] as const) {
      expect(needsAck(c)).toBe(true);
    }
  });
});

describe("helpers", () => {
  it("recognizes open licenses", () => {
    expect(isOpenLicense("cc-by-nc-nd")).toBe(true);
    expect(isOpenLicense("public-domain")).toBe(true);
    expect(isOpenLicense("https://openalex.org/licenses/cc0")).toBe(true);
    expect(isOpenLicense("other-oa")).toBe(false);
    expect(isOpenLicense(null)).toBe(false);
  });

  it("normalizes DOIs", () => {
    expect(bareDoi("https://doi.org/10.1016/J.GIQ.2019.101385")).toBe("10.1016/j.giq.2019.101385");
    expect(bareDoi("doi: 10.1145/3325112.3325245")).toBe("10.1145/3325112.3325245");
    expect(bareDoi("not a doi")).toBeNull();
  });

  it("labels licenses", () => {
    expect(licenseLabel("cc-by-nc")).toBe("CC BY-NC");
    expect(licenseLabel("public-domain")).toBe("Public domain");
  });

  it("reads OpenAlex fields", () => {
    const f = oaFieldsFromWork({
      open_access: { is_oa: true, oa_status: "Gold", oa_url: "https://x.org/p.pdf" },
      best_oa_location: { license: "CC-BY" },
    });
    expect(f).toMatchObject({ oa_is_oa: true, oa_status: "gold", oa_license: "cc-by", oa_url: "https://x.org/p.pdf" });
  });
});

describe("lookupOpenAccess", () => {
  it("batches 50 DOIs per request and maps results by bare DOI", async () => {
    const urls: string[] = [];
    const fake = (async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify({
          results: [
            { doi: "https://doi.org/10.1000/a0", open_access: { is_oa: false, oa_status: "closed" } },
          ],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;
    const dois = Array.from({ length: 60 }, (_, i) => `10.1000/a${i}`);
    const { found, failed } = await lookupOpenAccess([...dois, "10.1000/A0", "junk"], fake);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("filter=doi:10.1000%2Fa0|");
    expect(found.get("10.1000/a0")?.oa_status).toBe("closed");
    expect(found.size).toBe(1);
    expect(failed.size).toBe(0);
  });

  it("retries a rate limit, honouring Retry-After", async () => {
    let calls = 0;
    const waits: number[] = [];
    const fake = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("", { status: 429, headers: { "Retry-After": "2" } });
      }
      return new Response(
        JSON.stringify({ results: [{ doi: "10.1000/x", open_access: { is_oa: true, oa_status: "gold" } }] }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;
    const { found, failed } = await lookupOpenAccess(["10.1000/x"], fake, async (ms) => {
      waits.push(ms);
    });
    expect(calls).toBe(2);
    expect(waits).toEqual([2000]);
    expect(found.get("10.1000/x")?.oa_status).toBe("gold");
    expect(failed.size).toBe(0);
  });

  it("defers the rest instead of throwing when OpenAlex keeps failing", async () => {
    let calls = 0;
    const fake = (async () => {
      calls += 1;
      return new Response("", { status: 429 });
    }) as unknown as typeof fetch;
    const dois = Array.from({ length: 60 }, (_, i) => `10.1000/a${i}`);
    const { found, failed } = await lookupOpenAccess(dois, fake, async () => {});
    expect(calls).toBe(4);
    expect(found.size).toBe(0);
    expect(failed.size).toBe(60);
  });
});
