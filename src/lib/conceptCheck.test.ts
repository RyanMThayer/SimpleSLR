import { describe, expect, it } from "vitest";
import { checkMethodsSentence, checkStats, type CheckRound } from "./conceptCheck";

const done = (paper: string, user: string) => ({ record_id: paper, user_id: user });
const code = (paper: string, concept: string, by: string) => ({
  record_id: paper,
  concept_id: concept,
  coded_by: by,
});

describe("checkStats", () => {
  it("counts unassigned concepts on finished papers as absent", () => {
    const s = checkStats(
      2,
      ["c1", "c2"],
      [code("p1", "c1", "a"), code("p1", "c1", "b"), code("p2", "c2", "a")],
      [done("p1", "a"), done("p1", "b"), done("p2", "a"), done("p2", "b")]
    );
    expect(s.compared).toBe(2);
    expect(s.coders).toBe(2);
    const c1 = s.perConcept.find((c) => c.conceptId === "c1")!;
    expect(c1.agreed).toBe(2); // p1 both present, p2 both absent
    expect(c1.assigned).toBe(1);
    const c2 = s.perConcept.find((c) => c.conceptId === "c2")!;
    expect(c2.agreed).toBe(1); // p2 disagrees
    expect(s.pooled.compared).toBe(4);
    expect(s.pooled.agreed).toBe(3);
    expect(s.pooled.kappa?.statistic).toBe("cohen");
    expect(s.pooled.kappa?.value).toBeCloseTo(0.5, 5);
  });

  it("ignores papers only one coder finished", () => {
    const s = checkStats(3, ["c1"], [code("p1", "c1", "a")], [done("p1", "a"), done("p2", "a"), done("p2", "b")]);
    expect(s.compared).toBe(1);
    expect(s.perConcept[0].compared).toBe(1);
  });

  it("uses Fleiss' kappa with three coders", () => {
    const s = checkStats(
      2,
      ["c1"],
      [code("p1", "c1", "a"), code("p1", "c1", "b"), code("p1", "c1", "c")],
      ["a", "b", "c"].flatMap((u) => [done("p1", u), done("p2", u)])
    );
    expect(s.pooled.kappa?.statistic).toBe("fleiss");
    expect(s.pooled.kappa?.value).toBeCloseTo(1, 5);
  });
});

describe("checkMethodsSentence", () => {
  const round = (no: number): CheckRound => ({
    id: `r${no}`,
    project_id: "p",
    round_no: no,
    sample_size: 2,
    codebook: [],
    started_by: "a",
    started_at: "2026-12-01T00:00:00Z",
    closed_by: "a",
    closed_at: "2026-12-02T00:00:00Z",
    outcome_note: null,
  });
  it("describes one closed round", () => {
    const stats = checkStats(
      2,
      ["c1", "c2"],
      [code("p1", "c1", "a"), code("p1", "c1", "b"), code("p2", "c2", "a")],
      [done("p1", "a"), done("p1", "b"), done("p2", "a"), done("p2", "b")]
    );
    expect(checkMethodsSentence([{ round: round(1), stats }])).toBe(
      "Before full coding, the coding guidelines were tested on 2 papers coded independently by two researchers (Cohen's κ = 0.50 over all paper-concept pairs, moderate agreement; 75% raw agreement)."
    );
  });
  it("is null without closed rounds", () => {
    expect(checkMethodsSentence([])).toBeNull();
  });
});
