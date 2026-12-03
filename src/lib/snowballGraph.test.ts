import { describe, expect, it } from "vitest";
import type { BatchLite, RecordLite, SnowballEdge, SnowballNode } from "./snowballGraph";
import {
  authorEntries,
  buildSnowballGraph,
  flowGenerations,
  packFigure,
  placeLabels,
  shortLabel,
  surnameOf,
  wrapTitle,
} from "./snowballGraph";

function makeRec(overrides: Partial<RecordLite> & { id: string }): RecordLite {
  return {
    title: `Paper ${overrides.id}`,
    authors: null,
    year: 2020,
    status: "active",
    batch_id: null,
    ...overrides,
  };
}

const SNOWBALL_BATCH: BatchLite = {
  id: "b-snow",
  filename: null,
  origin: "snowball:openalex",
};
const IMPORT_BATCH: BatchLite = { id: "b-import", filename: "scopus.ris", origin: "import" };

function graphInput(records: RecordLite[], links: { record_id: string; seed_record_id: string; direction: string }[]) {
  return {
    links,
    records: new Map(records.map((r) => [r.id, r])),
    batches: new Map<string, BatchLite>([
      [SNOWBALL_BATCH.id, SNOWBALL_BATCH],
      [IMPORT_BATCH.id, IMPORT_BATCH],
    ]),
    statusOf: () => "screening" as const,
  };
}

describe("authorEntries", () => {
  it("splits semicolon separated lists", () => {
    expect(authorEntries("Webster, J.; Watson, R.")).toEqual([
      "Webster, J.",
      "Watson, R.",
    ]);
  });

  it("stitches surname-first comma pairs back together", () => {
    expect(authorEntries("Webster, J., Watson, R.")).toEqual([
      "Webster, J.",
      "Watson, R.",
    ]);
  });

  it("splits and-separated full names", () => {
    expect(authorEntries("Jane Webster and Richard Watson")).toEqual([
      "Jane Webster",
      "Richard Watson",
    ]);
  });
});

describe("surnameOf", () => {
  it("reads the surname before a comma", () => {
    expect(surnameOf("Webster, J.")).toBe("Webster");
  });

  it("takes the last full word of a given-first name", () => {
    expect(surnameOf("Jane Webster")).toBe("Webster");
  });

  it("skips initials and generational suffixes", () => {
    expect(surnameOf("Martin L. King Jr.")).toBe("King");
  });
});

describe("shortLabel", () => {
  it("formats one, two, and many authors", () => {
    expect(shortLabel("Webster, J.", 2002, "t")).toBe("Webster 2002");
    expect(shortLabel("Webster, J.; Watson, R.", 2002, "t")).toBe(
      "Webster and Watson 2002"
    );
    expect(shortLabel("A One; B Two; C Three", 2005, "t")).toBe("One et al. 2005");
  });

  it("falls back to the title's first words without authors", () => {
    expect(shortLabel(null, null, "Digital government maturity models")).toBe(
      "Digital government"
    );
  });
});

describe("buildSnowballGraph provenance rule", () => {
  it("draws an edge only when the target was created by a snowball batch", () => {
    const seed = makeRec({ id: "seed" });
    const found = makeRec({ id: "found", batch_id: SNOWBALL_BATCH.id });
    const { nodes, edges } = buildSnowballGraph(
      graphInput(
        [seed, found],
        [{ record_id: "found", seed_record_id: "seed", direction: "backward" }]
      )
    );
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      seedId: "seed",
      recordId: "found",
      direction: "backward",
    });
    const ids = nodes.map((n: SnowballNode) => n.id).sort();
    expect(ids).toEqual(["found", "seed"]);
  });

  it("draws nothing for a citation landing on another seed (seed-to-seed rediscovery)", () => {
    const seedA = makeRec({ id: "seedA", batch_id: IMPORT_BATCH.id });
    const seedB = makeRec({ id: "seedB", batch_id: IMPORT_BATCH.id });
    const { nodes, edges } = buildSnowballGraph(
      graphInput(
        [seedA, seedB],
        [{ record_id: "seedB", seed_record_id: "seedA", direction: "backward" }]
      )
    );
    expect(edges).toHaveLength(0);
    // The seed that was snowballed FROM still lands on the map.
    expect(nodes.map((n: SnowballNode) => n.id)).toEqual(["seedA"]);
  });

  it("folds a duplicate rediscovery onto its keeper so cross-seed overlap survives", () => {
    const seedA = makeRec({ id: "seedA" });
    const seedB = makeRec({ id: "seedB" });
    const keeper = makeRec({ id: "keeper", batch_id: SNOWBALL_BATCH.id });
    const dupe = makeRec({
      id: "dupe",
      status: "duplicate",
      duplicate_of: "keeper",
      batch_id: SNOWBALL_BATCH.id,
    });
    const { edges } = buildSnowballGraph(
      graphInput(
        [seedA, seedB, keeper, dupe],
        [
          { record_id: "keeper", seed_record_id: "seedA", direction: "backward" },
          // Second seed rediscovers the same paper as a duplicate row.
          { record_id: "dupe", seed_record_id: "seedB", direction: "backward" },
        ]
      )
    );
    expect(edges).toHaveLength(2);
    expect(edges.map((e: SnowballEdge) => `${e.seedId}->${e.recordId}`).sort()).toEqual([
      "seedA->keeper",
      "seedB->keeper",
    ]);
  });

  it("deduplicates repeated identical links", () => {
    const seed = makeRec({ id: "seed" });
    const found = makeRec({ id: "found", batch_id: SNOWBALL_BATCH.id });
    const { edges } = buildSnowballGraph(
      graphInput(
        [seed, found],
        [
          { record_id: "found", seed_record_id: "seed", direction: "forward" },
          { record_id: "found", seed_record_id: "seed", direction: "forward" },
        ]
      )
    );
    expect(edges).toHaveLength(1);
  });
});

describe("flowGenerations", () => {
  function node(id: string, snowballed: boolean): SnowballNode {
    return {
      id,
      title: id,
      authors: null,
      year: null,
      isSeed: !snowballed,
      status: "screening",
      taIncluded: true,
      snowballed,
      source: snowballed ? "openalex" : "screening",
      degree: 0,
      label: id,
    };
  }

  function edge(seedId: string, recordId: string): SnowballEdge {
    return {
      id: `${seedId}:${recordId}:backward`,
      source: seedId,
      target: recordId,
      seedId,
      recordId,
      direction: "backward",
    };
  }

  it("puts original seeds in round 1 and found papers one round after their first finder", () => {
    const nodes = [node("seed", false), node("found", true), node("deep", true)];
    const edges = [edge("seed", "found"), edge("found", "deep")];
    const { genOf, finderOf } = flowGenerations(nodes, edges);
    expect(genOf.get("seed")).toBe(1);
    expect(genOf.get("found")).toBe(2);
    expect(genOf.get("deep")).toBe(3);
    expect(finderOf.get("deep")).toBe("found");
  });

  it("attributes a paper to its FIRST finder when two seeds surface it", () => {
    const nodes = [node("s1", false), node("s2", false), node("found", true)];
    const edges = [edge("s1", "found"), edge("s2", "found")];
    const { finderOf, genOf } = flowGenerations(nodes, edges);
    expect(finderOf.get("found")).toBe("s1");
    expect(genOf.get("found")).toBe(2);
  });

  it("caps runaway chains at 6 rounds", () => {
    const nodes = [node("s", false)];
    const edges: SnowballEdge[] = [];
    let prev = "s";
    for (let i = 1; i <= 10; i++) {
      const id = `n${i}`;
      nodes.push(node(id, true));
      edges.push(edge(prev, id));
      prev = id;
    }
    const { genOf } = flowGenerations(nodes, edges);
    const max = Math.max(...[...genOf.values()]);
    expect(max).toBe(6);
    expect(genOf.get("s")).toBe(1);
    // Rounds grow one per hop until the cap, then hold there.
    expect(genOf.get("n1")).toBe(2);
    expect(genOf.get("n4")).toBe(5);
    expect(genOf.get("n5")).toBe(6);
    expect(genOf.get("n10")).toBe(6);
  });
});

describe("wrapTitle", () => {
  it("keeps short titles on one line", () => {
    expect(wrapTitle("Digital government", 30, 3)).toEqual([
      "Digital government",
    ]);
  });
  it("wraps and truncates long titles with an ellipsis", () => {
    const lines = wrapTitle(
      "Analyzing the past to prepare for the future: writing a literature review in information systems research",
      30,
      3
    );
    expect(lines).toHaveLength(3);
    lines.forEach((l) => expect(l.length).toBeLessThanOrEqual(31));
    expect(lines[2].endsWith("…")).toBe(true);
  });
});

describe("packFigure", () => {
  it("leaves no overlapping node or label boxes and keeps the aspect ratio", () => {
    // A cramped cluster: twenty labeled papers within a few map units.
    const items = Array.from({ length: 20 }, (_, i) => ({
      id: `n${i}`,
      x: (i % 5) * 3,
      y: Math.floor(i / 5) * 3,
      r: 12,
      labelW: 140,
      labelH: 24,
    }));
    const { placed, viewBox } = packFigure(items, {
      width: 1920,
      height: 1000,
      margin: 30,
    });
    expect(viewBox.w / viewBox.h).toBeCloseTo(1.92, 2);
    const box = (i: number) => {
      const p = placed[i];
      return {
        x0: p.x - 70,
        x1: p.x + 70,
        y0: p.y - 12,
        y1: p.y + 12 + 4 + 24,
      };
    };
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = box(i);
        const b = box(j);
        const overlap =
          Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.5 &&
          Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5;
        expect(overlap).toBe(false);
      }
    }
  });
  it("never zooms a tiny map in past the canvas", () => {
    const { viewBox } = packFigure(
      [
        { id: "a", x: 0, y: 0, r: 10, labelW: 80, labelH: 20 },
        { id: "b", x: 1, y: 0, r: 10, labelW: 80, labelH: 20 },
      ],
      { width: 1920, height: 1000, margin: 30 }
    );
    expect(viewBox.w).toBeGreaterThanOrEqual(1920 - 0.001);
  });
});

describe("placeLabels", () => {
  it("moves a label off an arrow and drops one with no free spot", () => {
    const spots = placeLabels(
      [
        { id: "seed", x: 0, y: 0, r: 10, w: 60, h: 12, priority: 10, always: true },
        // Sits right below the seed: every spot of its label is taken
        // by the seed's mark or label.
        { id: "close", x: 0, y: 14, r: 4, w: 60, h: 12, priority: 1 },
      ],
      // An arrow running straight down from the seed.
      [{ x1: 0, y1: 0, x2: 0, y2: 200 }],
      0
    );
    const seed = spots.get("seed");
    expect(seed).toBeDefined();
    expect(seed?.dy).toBeLessThan(0);
    expect(spots.has("close")).toBe(false);
  });
});
