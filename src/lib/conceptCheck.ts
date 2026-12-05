import { landisKoch, stageKappa, type DecisionLite, type KappaResult } from "./kappa";

/**
 * Coding agreement check for the concept codebook (migration 0045).
 * Bandara et al. (2015, p. 177): before coding, two or more coders
 * code a sample of the papers against the coding guidelines; the team
 * checks coding consistency through inter-coder agreement, revises the
 * rules where consistency is low, and repeats until it is sufficient.
 *
 * Each coder marks a paper done once they have assigned every concept
 * they see in it, so an unassigned concept on a done paper counts as
 * absent. Agreement is computed per concept over the papers at least
 * two coders finished (present or absent), and pooled over every
 * paper-concept pair. Kappa reuses the screening statistic: Cohen's
 * for two coders, Fleiss' for more.
 */

export type CheckRound = {
  id: string;
  project_id: string;
  round_no: number;
  sample_size: number;
  codebook: CodebookEntry[];
  started_by: string | null;
  started_at: string;
  closed_by: string | null;
  closed_at: string | null;
  outcome_note: string | null;
};

/** One concept as it stood when a round started. */
export type CodebookEntry = {
  id: string;
  label: string;
  description: string | null;
  coding_rules: string | null;
  parent_id: string | null;
};

export type CheckCode = {
  round_id: string;
  record_id: string;
  concept_id: string;
  coded_by: string;
};

export type CheckDone = {
  round_id: string;
  record_id: string;
  user_id: string;
  done_at: string;
};

export type ConceptAgreement = {
  conceptId: string;
  /** Papers at least two coders finished. */
  compared: number;
  /** Of those, papers where every coder agreed (all present or all absent). */
  agreed: number;
  agreement: number | null;
  /** Papers at least one coder assigned the concept to. */
  assigned: number;
  kappa: KappaResult | null;
};

export type CheckStats = {
  /** Papers in the round. */
  sample: number;
  /** Papers at least two coders finished. */
  compared: number;
  /** Coders who finished at least one paper. */
  coders: number;
  perConcept: ConceptAgreement[];
  /** Pooled over every paper-concept pair. */
  pooled: { compared: number; agreed: number; agreement: number | null; kappa: KappaResult | null };
};

const AT = "1970-01-01T00:00:00Z";

/** Agreement figures for one round from its (revealed) codes. */
export function checkStats(
  sample: number,
  conceptIds: string[],
  codes: Pick<CheckCode, "record_id" | "concept_id" | "coded_by">[],
  done: Pick<CheckDone, "record_id" | "user_id">[]
): CheckStats {
  const codersByPaper = new Map<string, Set<string>>();
  for (const d of done) {
    const s = codersByPaper.get(d.record_id) ?? new Set<string>();
    s.add(d.user_id);
    codersByPaper.set(d.record_id, s);
  }
  const has = new Set(codes.map((c) => `${c.record_id}:${c.concept_id}:${c.coded_by}`));
  const papers = [...codersByPaper.entries()].filter(([, s]) => s.size >= 2);

  const pooledLite: DecisionLite[] = [];
  let pooledAgreed = 0;
  const perConcept: ConceptAgreement[] = conceptIds.map((cid) => {
    const lite: DecisionLite[] = [];
    let agreed = 0;
    let assigned = 0;
    for (const [paper, coders] of papers) {
      const votes = [...coders].map((u) => has.has(`${paper}:${cid}:${u}`));
      if (votes.some(Boolean)) assigned++;
      if (votes.every((v) => v === votes[0])) agreed++;
      for (const u of coders) {
        const row: DecisionLite = {
          record_id: `${paper}:${cid}`,
          decided_by: u,
          decision: has.has(`${paper}:${cid}:${u}`) ? "include" : "exclude",
          decided_at: AT,
        };
        lite.push(row);
        pooledLite.push(row);
      }
    }
    pooledAgreed += agreed;
    return {
      conceptId: cid,
      compared: papers.length,
      agreed,
      agreement: papers.length > 0 ? agreed / papers.length : null,
      assigned,
      kappa: stageKappa(lite),
    };
  });

  const pooledN = papers.length * conceptIds.length;
  return {
    sample,
    compared: papers.length,
    coders: new Set(done.map((d) => d.user_id)).size,
    perConcept,
    pooled: {
      compared: pooledN,
      agreed: pooledAgreed,
      agreement: pooledN > 0 ? pooledAgreed / pooledN : null,
      kappa: stageKappa(pooledLite),
    },
  };
}

/** "κ = 0.78 (substantial)", a note that kappa is undefined, or null. */
export function kappaLabel(k: KappaResult | null): string | null {
  if (!k) return null;
  if (k.value === null) return "κ not computable (no variation)";
  return `κ = ${k.value.toFixed(2)} (${landisKoch(k.value)})`;
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

function numberWord(n: number): string {
  const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  return n >= 0 && n < words.length ? words[n] : String(n);
}

/**
 * A methods-section sentence for the closed rounds, e.g. "Before full
 * coding, the coding guidelines were tested on 8 papers coded
 * independently by two researchers (Cohen's κ = 0.71 over all
 * paper-concept pairs, substantial agreement; 92% raw agreement)."
 * The citation itself is added by the page from the shared reference
 * list. Null when no closed round has a comparison yet.
 */
export function checkMethodsSentence(
  rounds: { round: CheckRound; stats: CheckStats }[]
): string | null {
  const done = rounds
    .filter((r) => r.round.closed_at && r.stats.compared > 0)
    .sort((a, b) => a.round.round_no - b.round.round_no);
  if (done.length === 0) return null;
  const figures = (s: CheckStats) => {
    const parts: string[] = [];
    const k = s.pooled.kappa;
    if (k && k.value !== null) {
      parts.push(
        `${k.statistic === "cohen" ? "Cohen's" : "Fleiss'"} κ = ${k.value.toFixed(2)} over all paper-concept pairs, ${landisKoch(k.value)} agreement`
      );
    }
    if (s.pooled.agreement !== null) parts.push(`${pct(s.pooled.agreement)} raw agreement`);
    return parts.length ? ` (${parts.join("; ")})` : "";
  };
  const last = done[done.length - 1].stats;
  if (done.length === 1) {
    return (
      `Before full coding, the coding guidelines were tested on ${last.compared} papers ` +
      `coded independently by ${numberWord(last.coders)} researchers${figures(last)}.`
    );
  }
  return (
    `Before full coding, the coding guidelines were tested in ${numberWord(done.length)} rounds, ` +
    `with the coding rules revised between rounds; in the last round, ${last.compared} papers were ` +
    `coded independently by ${numberWord(last.coders)} researchers${figures(last)}.`
  );
}
