import { describe, expect, it } from "vitest";
import {
  isDisagreement,
  kappaShort,
  pilotMethodsSentence,
  pilotStats,
  type PilotRound,
} from "./pilot";
import type { Decision } from "./types";

function dec(record: string, by: string, decision: Decision) {
  return { record_id: record, decided_by: by, decision, decided_at: "2026-12-01T00:00:00Z" };
}

function round(no: number, closed = true): PilotRound {
  return {
    id: `r${no}`,
    project_id: "p",
    round_no: no,
    sample_size: 10,
    inclusion_criteria: null,
    exclusion_reasons: [],
    started_by: "a",
    started_at: "2026-12-01T00:00:00Z",
    closed_by: closed ? "a" : null,
    closed_at: closed ? "2026-12-02T00:00:00Z" : null,
    outcome_note: null,
  };
}

// Two reviewers, 10 records: 8 agree (4 include, 4 exclude), 2 differ.
const twoRaters = [
  ...["1", "2", "3", "4"].flatMap((r) => [dec(r, "a", "include"), dec(r, "b", "include")]),
  ...["5", "6", "7", "8"].flatMap((r) => [dec(r, "a", "exclude"), dec(r, "b", "exclude")]),
  dec("9", "a", "include"),
  dec("9", "b", "exclude"),
  dec("10", "a", "exclude"),
  dec("10", "b", "include"),
];

describe("pilotStats", () => {
  it("computes raw agreement and Cohen's kappa for two reviewers", () => {
    const s = pilotStats(10, twoRaters);
    expect(s.compared).toBe(10);
    expect(s.agreed).toBe(8);
    expect(s.agreement).toBeCloseTo(0.8);
    expect(s.reviewers).toBe(2);
    expect(s.kappa?.statistic).toBe("cohen");
    // po = 0.8, pe = 0.5 -> kappa = 0.6
    expect(s.kappa?.value).toBeCloseTo(0.6);
  });

  it("ignores records only one reviewer has decided", () => {
    const s = pilotStats(10, [dec("1", "a", "include"), dec("2", "a", "exclude")]);
    expect(s.compared).toBe(0);
    expect(s.agreement).toBeNull();
    expect(s.kappa).toBeNull();
  });
});

describe("isDisagreement", () => {
  it("flags only mixed decisions from two or more reviewers", () => {
    expect(isDisagreement(new Map([["a", "include"], ["b", "exclude"]]))).toBe(true);
    expect(isDisagreement(new Map([["a", "include"], ["b", "include"]]))).toBe(false);
    expect(isDisagreement(new Map([["a", "include"]]))).toBe(false);
  });
});

describe("kappaShort", () => {
  it("formats with the Landis and Koch band", () => {
    expect(kappaShort(pilotStats(10, twoRaters).kappa)).toBe("κ = 0.60 (moderate)");
    expect(kappaShort(null)).toBeNull();
  });
});

describe("pilotMethodsSentence", () => {
  it("is null until a round is closed", () => {
    expect(
      pilotMethodsSentence([{ round: round(1, false), stats: pilotStats(10, twoRaters) }])
    ).toBeNull();
  });

  it("reports one round with kappa and raw agreement", () => {
    const s = pilotMethodsSentence([{ round: round(1), stats: pilotStats(10, twoRaters) }]);
    expect(s).toBe(
      "Before full screening, the eligibility criteria were piloted on 10 randomly drawn records, " +
        "screened independently by two reviewers (Cohen's κ = 0.60, moderate agreement; 80% raw agreement), " +
        "following Kitchenham and Charters (2007); pilot decisions were not carried into the main screening."
    );
  });

  it("reports the trend across rounds", () => {
    const perfect = ["1", "2", "3", "4", "5", "6"].flatMap((r, i) => {
      const d: Decision = i % 2 ? "include" : "exclude";
      return [dec(r, "a", d), dec(r, "b", d)];
    });
    const s = pilotMethodsSentence([
      { round: round(2), stats: pilotStats(10, perfect) },
      { round: round(1), stats: pilotStats(10, twoRaters) },
    ]);
    expect(s).toContain("piloted in two rounds of 10 randomly drawn records each");
    expect(s).toContain("κ moved from 0.60 (moderate) in the first round to 1.00 (almost perfect) in the last");
  });
});
