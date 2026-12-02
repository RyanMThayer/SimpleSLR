/**
 * Snowballing stopping rule: when the team's citation searching counts
 * as finished. Pure functions, shared by the Snowballing page, the
 * OpenProject progress push and the PRISMA fact sheet.
 *
 * Rounds: papers from the main database search are round 0. A paper
 * found by snowballing from a round k seed is round k + 1 (the lowest
 * such k when several seeds found it). Included papers are seeds, so
 * the seeds searched in round k + 1 are the round k + 1 papers the
 * team went on to include.
 */

export type SnowballRuleKind = "fixed" | "saturation" | "manual";

export type SnowballRule = {
  kind: SnowballRuleKind;
  /** Rounds to search under the fixed rule (1 = only the original seeds). */
  rounds: number;
  /** When the team marked snowballing done (manual rule). */
  doneAt: string | null;
};

export const MAX_ROUNDS = 10;

/** The project's rule. Before migration 0035 every project reads as saturation. */
export function snowballRuleOf(p: {
  snowball_rule?: string | null;
  snowball_rounds?: number | null;
  snowball_done_at?: string | null;
}): SnowballRule {
  const kind: SnowballRuleKind =
    p.snowball_rule === "fixed" || p.snowball_rule === "manual" ? p.snowball_rule : "saturation";
  const r = Math.floor(Number(p.snowball_rounds ?? 1));
  return {
    kind,
    rounds: Number.isFinite(r) ? Math.max(1, Math.min(MAX_ROUNDS, r)) : 1,
    doneAt: p.snowball_done_at ?? null,
  };
}

const roundsWord = (n: number) => `${n} ${n === 1 ? "round" : "rounds"}`;

/** Short label for the selector and summaries. */
export function ruleLabel(rule: SnowballRule): string {
  switch (rule.kind) {
    case "fixed":
      return rule.rounds === 1 ? "One round (original seeds only)" : `Fixed: ${roundsWord(rule.rounds)}`;
    case "saturation":
      return "Until saturation";
    case "manual":
      return "Team decides";
  }
}

/** The rule as a sentence for the methods section. */
export function ruleMethodsText(rule: SnowballRule): string {
  switch (rule.kind) {
    case "fixed":
      return rule.rounds === 1
        ? "one round of backward and forward snowballing from the studies included after full-text screening; papers included from that round were not snowballed further"
        : `${roundsWord(rule.rounds)} of backward and forward snowballing, starting from the studies included after full-text screening, with papers included in each round becoming seeds for the next`;
    case "saturation":
      return "iterative backward and forward snowballing until saturation (Wohlin 2014): papers included in each round became seeds for the next, and snowballing stopped when a round yielded no new included papers";
    case "manual":
      return "backward and forward snowballing from the included studies, stopped by team decision";
  }
}

/**
 * Snowball round of every record. Records outside snowball imports are
 * round 0; a snowball-found record is one past its lowest-round seed.
 * Found records whose seed is unknown (imports from before per-seed
 * links) or no longer active are assumed to be round 1.
 */
export function recordRounds(
  records: { id: string; batch_id: string | null }[],
  snowBatches: { id: string; seed_record_id: string | null }[],
  links: { record_id: string; seed_record_id: string }[]
): Map<string, number> {
  const batchSeed = new Map(snowBatches.map((b) => [b.id, b.seed_record_id]));
  const ids = new Set(records.map((r) => r.id));
  const seedsOf = new Map<string, Set<string>>();
  const found = new Set<string>();
  for (const r of records) {
    if (!r.batch_id || !batchSeed.has(r.batch_id)) continue;
    found.add(r.id);
    const s = new Set<string>();
    const bs = batchSeed.get(r.batch_id);
    if (bs) s.add(bs);
    seedsOf.set(r.id, s);
  }
  for (const l of links) {
    if (!found.has(l.record_id)) continue;
    seedsOf.get(l.record_id)!.add(l.seed_record_id);
  }
  const children = new Map<string, string[]>();
  for (const [rec, seeds] of seedsOf) {
    for (const s of seeds) {
      if (!ids.has(s) || s === rec) continue;
      const list = children.get(s) ?? [];
      list.push(rec);
      children.set(s, list);
    }
  }

  const round = new Map<string, number>();
  // Breadth first from the main-search records, level by level.
  let frontier = records.filter((r) => !found.has(r.id)).map((r) => r.id);
  frontier.forEach((id) => round.set(id, 0));
  for (let level = 0; frontier.length > 0; level++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const child of children.get(id) ?? []) {
        if (round.has(child)) continue;
        round.set(child, level + 1);
        next.push(child);
      }
    }
    frontier = next;
  }
  // Unknown or orphaned seeds: round 1, then their own descendants.
  frontier = [...found].filter((id) => !round.has(id));
  frontier.forEach((id) => round.set(id, 1));
  for (let level = 1; frontier.length > 0; level++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const child of children.get(id) ?? []) {
        if (round.has(child)) continue;
        round.set(child, level + 1);
        next.push(child);
      }
    }
    frontier = next;
  }
  return round;
}

/** The counts behind snowballing progress, scoped to the rule. */
export type SnowballCounts = {
  /** Seeds the rule asks the team to search. */
  seeds: number;
  seedsSearched: number;
  /** Papers snowballing brought in, within the rule's rounds. */
  snowballFound: number;
  /** Of those, how many reached a final screening outcome. */
  snowballScreened: number;
  /** Absent in older callers: reads as saturation. */
  snowballRule?: SnowballRuleKind;
  snowballRounds?: number;
  /** The team marked snowballing done (manual rule). */
  snowballDone?: boolean;
  /** Highest round with a searched seed, plus one (0 before any search). */
  roundsRun?: number;
};

/**
 * Apply the rule. Under fixed rounds only seeds below the limit need a
 * search, and only papers they found need screening; saturation and
 * manual cover every included paper and everything snowballing found.
 */
export function scopeSnowball(
  rule: SnowballRule,
  includedIds: string[],
  rounds: Map<string, number>,
  searched: Set<string>,
  foundIds: string[],
  isScreened: (id: string) => boolean
): SnowballCounts {
  const roundOf = (id: string) => rounds.get(id) ?? 0;
  const inSeed = (id: string) => rule.kind !== "fixed" || roundOf(id) < rule.rounds;
  const inFound = (id: string) => rule.kind !== "fixed" || roundOf(id) <= rule.rounds;
  const seeds = includedIds.filter(inSeed);
  const found = foundIds.filter(inFound);
  let roundsRun = 0;
  for (const id of includedIds) if (searched.has(id)) roundsRun = Math.max(roundsRun, roundOf(id) + 1);
  return {
    seeds: seeds.length,
    seedsSearched: seeds.filter((id) => searched.has(id)).length,
    snowballFound: found.length,
    snowballScreened: found.filter(isScreened).length,
    snowballRule: rule.kind,
    snowballRounds: rule.rounds,
    snowballDone: rule.kind === "manual" && rule.doneAt !== null,
    roundsRun,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Snowballing % complete and a one-line summary. Two halves of equal
 * weight: searching the seeds, then screening what the searches found.
 * Rounding is downwards so it only reads 100 when the rule is met; the
 * manual rule stays under 100 until the team marks it done.
 */
export function snowballProgress(c: SnowballCounts): { pct: number; summary: string } {
  const kind = c.snowballRule ?? "saturation";
  const seedPct = c.seeds > 0 ? (c.seedsSearched / c.seeds) * 100 : 0;
  const screenPct =
    c.snowballFound > 0 ? (c.snowballScreened / c.snowballFound) * 100 : c.seedsSearched > 0 ? 100 : 0;
  let pct = Math.max(0, Math.min(100, Math.floor((seedPct + screenPct) / 2)));
  const counts =
    c.seeds === 0
      ? "No included studies to snowball from yet"
      : `${c.seedsSearched} of ${plural(c.seeds, "seed")} searched · ${c.snowballScreened} of ${plural(c.snowballFound, "found paper")} screened`;
  let summary = counts;
  if (kind === "manual") {
    if (c.snowballDone) {
      pct = 100;
      summary = `${counts} · marked done`;
    } else {
      pct = Math.min(pct, 99);
    }
  } else if (kind === "fixed") {
    const n = c.snowballRounds ?? 1;
    const at = Math.min(Math.max(c.roundsRun ?? 0, 1), n);
    summary = pct >= 100 ? `All ${roundsWord(n)} done · ${counts}` : `Round ${at} of ${n} · ${counts}`;
  } else if (pct >= 100) {
    summary = `Saturated: the last round added no new included papers · ${counts}`;
  } else if ((c.roundsRun ?? 0) > 0) {
    summary = `Round ${c.roundsRun} · ${counts}`;
  }
  return { pct, summary };
}
