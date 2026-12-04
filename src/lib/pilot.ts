import type { Decision } from "./types";
import { landisKoch, stageKappa, type KappaResult } from "./kappa";

/**
 * Pilot screening round (migration 0038). Every reviewer screens the
 * same random sample on their own, the team compares decisions and
 * agreement, and refines the eligibility criteria before screening
 * the rest (Kitchenham and Charters 2007). Pilot decisions live in
 * their own tables and never reach the screening outcomes or the
 * PRISMA counts.
 */

export const PILOT_SIZES = [20, 30, 40, 50] as const;
export const DEFAULT_PILOT_SIZE = 30;

export type PilotRound = {
  id: string;
  project_id: string;
  round_no: number;
  sample_size: number;
  inclusion_criteria: string | null;
  exclusion_reasons: string[];
  started_by: string | null;
  started_at: string;
  closed_by: string | null;
  closed_at: string | null;
  outcome_note: string | null;
};

export type PilotDecision = {
  id: string;
  project_id: string;
  round_id: string;
  record_id: string;
  decision: Decision;
  reason_id: string | null;
  note: string | null;
  decided_by: string;
  decided_at: string;
};

export type PilotStats = {
  /** Records in the round's sample. */
  sample: number;
  /** Records with at least two reviewers' decisions. */
  compared: number;
  /** Records on which every reviewer who decided agreed. */
  agreed: number;
  /** Share of compared records with full agreement, 0..1. */
  agreement: number | null;
  /** Distinct reviewers who decided anything. */
  reviewers: number;
  kappa: KappaResult | null;
};

/** Agreement figures for one round from its (revealed) decisions. */
export function pilotStats(
  sample: number,
  decisions: Pick<PilotDecision, "record_id" | "decided_by" | "decision" | "decided_at">[]
): PilotStats {
  const byRecord = new Map<string, Map<string, Decision>>();
  for (const d of decisions) {
    const m = byRecord.get(d.record_id) ?? new Map<string, Decision>();
    m.set(d.decided_by, d.decision);
    byRecord.set(d.record_id, m);
  }
  let compared = 0;
  let agreed = 0;
  for (const m of byRecord.values()) {
    if (m.size < 2) continue;
    compared++;
    if (new Set(m.values()).size === 1) agreed++;
  }
  return {
    sample,
    compared,
    agreed,
    agreement: compared > 0 ? agreed / compared : null,
    reviewers: new Set(decisions.map((d) => d.decided_by)).size,
    kappa: stageKappa(decisions),
  };
}

/** True when at least two reviewers recorded different decisions. */
export function isDisagreement(byReviewer: Map<string, Decision>): boolean {
  return byReviewer.size >= 2 && new Set(byReviewer.values()).size > 1;
}

/** "κ = 0.78 (substantial)" or a note that kappa is undefined. */
export function kappaShort(k: KappaResult | null): string | null {
  if (!k) return null;
  if (k.value === null) return "κ not computable (no variation in decisions)";
  return `κ = ${k.value.toFixed(2)} (${landisKoch(k.value)})`;
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

function statName(k: KappaResult): string {
  return k.statistic === "cohen" ? "Cohen's" : "Fleiss'";
}

function numberWord(n: number): string {
  const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  return n >= 0 && n < words.length ? words[n] : String(n);
}

/**
 * A methods-section sentence for the closed pilot rounds, e.g.
 * "Before full screening, the eligibility criteria were piloted on 30
 * randomly drawn records, screened independently by two reviewers
 * (Cohen's κ = 0.78, substantial agreement; 90% raw agreement),
 * following Kitchenham and Charters (2007)." Null when no closed round
 * has a comparison yet.
 */
export function pilotMethodsSentence(
  rounds: { round: PilotRound; stats: PilotStats }[]
): string | null {
  const done = rounds
    .filter((r) => r.round.closed_at && r.stats.compared > 0)
    .sort((a, b) => a.round.round_no - b.round.round_no);
  if (done.length === 0) return null;

  const tail =
    "following Kitchenham and Charters (2007); pilot decisions were not carried into the main screening.";

  if (done.length === 1) {
    const s = done[0].stats;
    const k = s.kappa;
    const parts: string[] = [];
    if (k && k.value !== null) {
      parts.push(`${statName(k)} κ = ${k.value.toFixed(2)}, ${landisKoch(k.value)} agreement`);
    }
    if (s.agreement !== null) parts.push(`${pct(s.agreement)} raw agreement`);
    return (
      `Before full screening, the eligibility criteria were piloted on ${s.sample} randomly drawn records, ` +
      `screened independently by ${numberWord(s.reviewers)} reviewers` +
      (parts.length ? ` (${parts.join("; ")})` : "") +
      `, ${tail}`
    );
  }

  const sizes = done.map((r) => r.stats.sample);
  const sameSize = sizes.every((n) => n === sizes[0]);
  const reviewers = Math.max(...done.map((r) => r.stats.reviewers));
  const first = done[0].stats.kappa;
  const last = done[done.length - 1].stats.kappa;
  let trend = "";
  if (first?.value != null && last?.value != null) {
    trend =
      `; ${statName(last)} κ moved from ${first.value.toFixed(2)} (${landisKoch(first.value)}) in the first round ` +
      `to ${last.value.toFixed(2)} (${landisKoch(last.value)}) in the last`;
  }
  return (
    `Before full screening, the eligibility criteria were piloted in ${numberWord(done.length)} rounds ` +
    (sameSize
      ? `of ${sizes[0]} randomly drawn records each`
      : `on ${sizes.join(", ").replace(/, (\d+)$/, " and $1")} randomly drawn records`) +
    `, screened independently by ${numberWord(reviewers)} reviewers, and the criteria were refined between rounds` +
    `${trend}, ${tail}`
  );
}
