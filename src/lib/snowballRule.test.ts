import { describe, expect, it } from "vitest";
import { recordRounds, scopeSnowball, snowballProgress, snowballRuleOf } from "./snowballRule";

// Main search: a, b. Round 1 batch from a found c, d; a later batch
// from c (round 1 seed) found e. f came from a multi-seed batch with
// a per-seed link to b. g is a pre-link import with no known seed.
const records = [
  { id: "a", batch_id: "main" },
  { id: "b", batch_id: "main" },
  { id: "c", batch_id: "s1" },
  { id: "d", batch_id: "s1" },
  { id: "e", batch_id: "s2" },
  { id: "f", batch_id: "s3" },
  { id: "g", batch_id: "s4" },
];
const batches = [
  { id: "s1", seed_record_id: "a" },
  { id: "s2", seed_record_id: "c" },
  { id: "s3", seed_record_id: null },
  { id: "s4", seed_record_id: null },
];
const links = [
  { record_id: "f", seed_record_id: "b" },
  // e was also found from a, a round 0 seed: lowest round wins.
  { record_id: "e", seed_record_id: "a" },
  // A link onto a main-search record never moves it off round 0.
  { record_id: "a", seed_record_id: "c" },
];

describe("recordRounds", () => {
  it("numbers rounds from the main search outward", () => {
    const r = recordRounds(records, batches, links);
    expect(Object.fromEntries(r)).toEqual({ a: 0, b: 0, c: 1, d: 1, e: 1, f: 1, g: 1 });
  });
  it("counts a paper found only from a round 1 seed as round 2", () => {
    const r = recordRounds(records, batches, links.filter((l) => l.record_id !== "e"));
    expect(r.get("e")).toBe(2);
  });
});

describe("snowballRuleOf", () => {
  it("reads missing columns as saturation and clamps rounds", () => {
    expect(snowballRuleOf({})).toEqual({ kind: "saturation", rounds: 1, doneAt: null });
    expect(snowballRuleOf({ snowball_rule: "fixed", snowball_rounds: 99 }).rounds).toBe(10);
    expect(snowballRuleOf({ snowball_rule: "bogus" }).kind).toBe("saturation");
  });
});

describe("scopeSnowball", () => {
  const rounds = new Map([
    ["a", 0],
    ["b", 0],
    ["c", 1],
    ["e", 2],
  ]);
  const included = ["a", "b", "c", "e"];
  const searched = new Set(["a", "b"]);
  const found = ["c", "d", "e"];
  const screened = (id: string) => id !== "e";

  it("fixed 1 round: only original seeds and what they found", () => {
    const c = scopeSnowball(snowballRuleOf({ snowball_rule: "fixed", snowball_rounds: 1 }), included, rounds, searched, found, screened);
    expect(c).toMatchObject({ seeds: 2, seedsSearched: 2, snowballFound: 2, snowballScreened: 2, roundsRun: 1 });
    expect(snowballProgress(c)).toEqual({
      pct: 100,
      summary: "All 1 round done · 2 of 2 seeds searched · 2 of 2 found papers screened",
    });
  });
  it("fixed 2 rounds: round 1 includes need a search too", () => {
    const c = scopeSnowball(snowballRuleOf({ snowball_rule: "fixed", snowball_rounds: 2 }), included, rounds, searched, found, screened);
    expect(c).toMatchObject({ seeds: 3, seedsSearched: 2, snowballFound: 3, snowballScreened: 2 });
    const p = snowballProgress(c);
    expect(p.pct).toBe(66);
    expect(p.summary).toMatch(/^Round 1 of 2 · /);
  });
  it("saturation covers every included paper", () => {
    const c = scopeSnowball(snowballRuleOf({}), included, rounds, searched, found, screened);
    expect(c).toMatchObject({ seeds: 4, seedsSearched: 2 });
    expect(snowballProgress(c).pct).toBeLessThan(100);
    const done = scopeSnowball(snowballRuleOf({}), included, rounds, new Set(included), found, () => true);
    expect(snowballProgress(done)).toMatchObject({ pct: 100 });
    expect(snowballProgress(done).summary).toMatch(/^Saturated/);
  });
  it("manual stays under 100 until marked done", () => {
    const all = scopeSnowball(snowballRuleOf({ snowball_rule: "manual" }), included, rounds, new Set(included), found, () => true);
    expect(snowballProgress(all).pct).toBe(99);
    const done = scopeSnowball(
      snowballRuleOf({ snowball_rule: "manual", snowball_done_at: "2026-12-02T00:00:00Z" }),
      included,
      rounds,
      searched,
      found,
      screened
    );
    expect(snowballProgress(done)).toMatchObject({ pct: 100 });
    expect(snowballProgress(done).summary).toMatch(/marked done$/);
  });
});
