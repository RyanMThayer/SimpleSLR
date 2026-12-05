import { describe, expect, it } from "vitest";
import { buildCodebookCsv, buildConceptLog, conceptPath, descendantIds, treeOrder } from "./concepts";
import type { AuditEvent, Concept, ConceptExcerpt, RecordRow } from "./types";

const c = (id: string, label: string, position: number, parent_id: string | null = null): Concept => ({
  id,
  project_id: "p",
  label,
  description: null,
  coding_rules: null,
  parent_id,
  position,
  created_by: null,
  created_at: "2026-12-01T00:00:00Z",
});

describe("concept tree", () => {
  const cs = [c("b", "Barriers", 1), c("a", "Adoption", 0), c("a2", "Trust", 3, "a"), c("a1", "Usability", 2, "a"), c("x", "Orphan", 4, "gone")];
  it("orders parents before their children", () => {
    expect(treeOrder(cs).map((n) => `${n.concept.id}:${n.depth}`)).toEqual(["a:0", "a1:1", "a2:1", "b:0", "x:0"]);
  });
  it("finds descendants and paths", () => {
    expect([...descendantIds(cs, "a")].sort()).toEqual(["a", "a1", "a2"]);
    expect(conceptPath(cs, "a2")).toBe("Adoption > Trust");
  });
});

describe("codebook", () => {
  it("lists definition, rules and marked examples", () => {
    const concepts = [{ ...c("a", "Adoption", 0), description: "Uptake of a service", coding_rules: "Code use, not intention" }, c("a1", "Trust", 1, "a")];
    const ex = (id: string, is_example: boolean): ConceptExcerpt => ({
      id, project_id: "p", concept_id: "a", record_id: "r1", quote: `quote ${id}`, page: 4,
      pos_start: null, pos_end: null, prefix: null, suffix: null, added_by: null, created_at: "", is_example,
    });
    const rec = { id: "r1", title: "E-gov uptake", year: 2020 } as RecordRow;
    const csv = buildCodebookCsv(concepts, [ex("e1", true), ex("e2", false)], [rec], [
      { id: "t", project_id: "p", concept_id: "a", record_id: "r1", unit: null, note: null, tagged_by: null, created_at: "" },
    ]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Concept,Parent concept,Level,Definition,Rules for assigning,Examples,Papers");
    expect(lines[1]).toBe('Adoption,,1,Uptake of a service,"Code use, not intention","""quote e1"" (E-gov uptake, 2020, p. 4)",1');
    expect(lines[2]).toBe("Trust,Adoption,2,,,,0");
  });
});

describe("concept change log", () => {
  it("describes creation, changes and merges", () => {
    const ev = (id: number, action: AuditEvent["action"], o: Record<string, unknown> | null, n: Record<string, unknown> | null): AuditEvent => ({
      id, project_id: "p", record_id: null, entity: "concept", action, stage: null, old_value: o, new_value: n, actor: "u", created_at: `2026-12-0${id}T00:00:00+00:00`,
    });
    const rows = buildConceptLog(
      [
        ev(1, "insert", null, { id: "a", label: "Adoption" }),
        ev(2, "insert", null, { id: "b", label: "Use" }),
        ev(3, "update", { id: "b", label: "Use" }, { id: "b", label: "Use", description: "Actual use", parent_id: "a" }),
        ev(4, "delete", { id: "b", label: "Use" }, { merged_into: "a" }),
      ],
      () => "Max Mustermann"
    );
    expect(rows.map((r) => r.event)).toEqual(["created", "created", "changed", "merged"]);
    expect(rows[2].change).toBe('definition changed from empty to "Actual use"; parent changed from top level to Adoption');
    expect(rows[3].change).toBe("merged into Adoption");
    expect(rows[0].time).toBe("2026-12-01T00:00:00Z");
  });
});
