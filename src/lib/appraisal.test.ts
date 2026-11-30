import { describe, expect, it } from "vitest";
import type { AppraisalJudgment, AppraisalQuestion, AppraisalVerdict } from "./types";
import { refById } from "./references";
import {
  APPRAISAL_PRESETS,
  buildAppraisalRows,
  formatScore,
  isScored,
  qualityScore,
  unblindThreshold,
  verdictGlyph,
} from "./appraisal";

function q(id: string, position: number): AppraisalQuestion {
  return {
    id,
    project_id: "p1",
    label: `Question ${id}`,
    guidance: null,
    position,
    created_at: "2026-01-01",
  };
}

function j(
  record: string,
  question: string,
  verdict: AppraisalVerdict,
  appraiser: string | null
): AppraisalJudgment {
  return {
    id: `${record}:${question}:${appraiser ?? "team"}`,
    project_id: "p1",
    record_id: record,
    question_id: question,
    appraiser_id: appraiser,
    verdict,
    updated_at: "2026-01-01",
  };
}

const QS = [q("q1", 0), q("q2", 1)];

describe("verdictGlyph", () => {
  it("maps every verdict", () => {
    expect(verdictGlyph("yes")).toBe("Y");
    expect(verdictGlyph("no")).toBe("N");
    expect(verdictGlyph("unclear")).toBe("?");
    expect(verdictGlyph("na")).toBe("n/a");
  });
});

describe("unblindThreshold", () => {
  it("wants two appraisals, or the whole team when smaller", () => {
    expect(unblindThreshold(1)).toBe(1);
    expect(unblindThreshold(2)).toBe(2);
    expect(unblindThreshold(5)).toBe(2);
  });
});

describe("buildAppraisalRows, shared mode", () => {
  it("builds one row per study from the shared judgments", () => {
    const rows = buildAppraisalRows({
      questions: QS,
      judgments: [
        j("r1", "q1", "yes", null),
        j("r1", "q2", "no", null),
        j("r2", "q1", "unclear", null),
      ],
      independent: false,
      memberCount: 3,
    });
    const r1 = rows.get("r1")!;
    expect(r1.blinded).toBe(false);
    expect(r1.completeSets).toBe(1);
    expect(r1.cells.map((c) => c?.verdicts[0] ?? null)).toEqual(["yes", "no"]);
    const r2 = rows.get("r2")!;
    expect(r2.completeSets).toBe(0);
    expect(r2.cells[1]).toBeNull();
  });

  it("ignores stale per-reviewer rows after a switch to shared mode", () => {
    const rows = buildAppraisalRows({
      questions: QS,
      judgments: [j("r1", "q1", "yes", "u1")],
      independent: false,
      memberCount: 2,
    });
    expect(rows.size).toBe(0);
  });
});

describe("buildAppraisalRows, independent mode", () => {
  it("blinds a study until two reviewers completed their sets", () => {
    const oneComplete = buildAppraisalRows({
      questions: QS,
      judgments: [
        j("r1", "q1", "yes", "u1"),
        j("r1", "q2", "yes", "u1"),
        j("r1", "q1", "no", "u2"),
      ],
      independent: true,
      memberCount: 3,
    });
    expect(oneComplete.get("r1")!.blinded).toBe(true);
    expect(oneComplete.get("r1")!.completeSets).toBe(1);

    const twoComplete = buildAppraisalRows({
      questions: QS,
      judgments: [
        j("r1", "q1", "yes", "u1"),
        j("r1", "q2", "yes", "u1"),
        j("r1", "q1", "no", "u2"),
        j("r1", "q2", "yes", "u2"),
      ],
      independent: true,
      memberCount: 3,
    });
    expect(twoComplete.get("r1")!.blinded).toBe(false);
    expect(twoComplete.get("r1")!.completeSets).toBe(2);
  });

  it("unblinds a solo project after one complete set", () => {
    const rows = buildAppraisalRows({
      questions: QS,
      judgments: [
        j("r1", "q1", "yes", "u1"),
        j("r1", "q2", "na", "u1"),
      ],
      independent: true,
      memberCount: 1,
    });
    expect(rows.get("r1")!.blinded).toBe(false);
  });

  it("marks disagreement and orders verdicts consistently", () => {
    const rows = buildAppraisalRows({
      questions: QS,
      judgments: [
        j("r1", "q1", "no", "u2"),
        j("r1", "q1", "yes", "u1"),
        j("r1", "q2", "yes", "u1"),
        j("r1", "q2", "yes", "u2"),
      ],
      independent: true,
      memberCount: 2,
    });
    const r1 = rows.get("r1")!;
    expect(r1.cells[0]!.disagreement).toBe(true);
    expect(r1.cells[0]!.verdicts).toEqual(["yes", "no"]);
    expect(r1.cells[1]!.disagreement).toBe(false);
    expect(r1.appraisers).toBe(2);
  });

  it("ignores stale shared rows and judgments for deleted questions", () => {
    const rows = buildAppraisalRows({
      questions: QS,
      judgments: [
        j("r1", "q1", "yes", null),
        j("r1", "gone", "yes", "u1"),
      ],
      independent: true,
      memberCount: 2,
    });
    expect(rows.size).toBe(0);
  });
});

describe("appraisal presets", () => {
  it("have unique ids, non-empty questions and resolvable citations", () => {
    const ids = APPRAISAL_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of APPRAISAL_PRESETS) {
      expect(p.instrument.trim().length).toBeGreaterThan(0);
      expect(p.questions.length).toBeGreaterThan(0);
      const labels = p.questions.map((q) => q.label);
      expect(new Set(labels).size).toBe(labels.length);
      for (const id of p.refIds) expect(refById(id).id).toBe(id);
    }
  });

  it("carries all 11 Dybå and Dingsøyr criteria in the IS preset", () => {
    const is = APPRAISAL_PRESETS.find((p) => p.id === "dyba2008")!;
    expect(is.questions).toHaveLength(11);
  });
});

describe("Kitchenham and Charters quality score", () => {
  const cell = (...v: AppraisalVerdict[]) => ({
    verdicts: v,
    disagreement: v.length > 1,
  });

  it("scores yes 1, partly 0.5, no and unclear 0, and drops n/a", () => {
    const s = qualityScore([
      cell("yes"),
      cell("partly"),
      cell("no"),
      cell("unclear"),
      cell("na"),
      null,
    ])!;
    expect(s).toEqual({ score: 1.5, max: 4 });
    expect(formatScore(s)).toBe("1.5/4");
  });

  it("withholds the score while reviewers disagree or nothing is scoreable", () => {
    expect(qualityScore([cell("yes"), cell("yes", "no")])).toBeNull();
    expect(qualityScore([cell("na"), null])).toBeNull();
  });

  it("scores custom lists and the K&C preset, not MMAT", () => {
    expect(isScored(null)).toBe(true);
    expect(isScored("Our own checklist")).toBe(true);
    for (const p of APPRAISAL_PRESETS) {
      expect(isScored(p.instrument)).toBe(p.scored);
    }
    expect(APPRAISAL_PRESETS.find((p) => p.id === "mmat2018")!.scored).toBe(
      false
    );
  });

  it("carries the score on built rows", () => {
    const rows = buildAppraisalRows({
      questions: [q("a", 0), q("b", 1)],
      judgments: [j("r1", "a", "yes", null), j("r1", "b", "partly", null)],
      independent: false,
      memberCount: 1,
    });
    expect(rows.get("r1")!.score).toEqual({ score: 1.5, max: 2 });
  });
});
