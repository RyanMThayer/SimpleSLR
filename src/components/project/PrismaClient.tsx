"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { btnSecondary as exportBtn } from "@/lib/ui";
import { buildBibtex, buildCsv, buildRis, downloadFile, slugify } from "@/lib/export";
import {
  decisionsByRecord,
  requiredFor,
  settledOutcome,
} from "@/lib/outcomes";
import { resKey } from "@/lib/resolutions";
import {
  buildPrismaFactSheet,
  factSheetText,
  formatLongDate,
  type AiUsage,
} from "@/lib/prismaSummary";
import {
  LOG_HEADER,
  buildScreeningLog,
  logRowCells,
  overruledAiRemovals,
} from "@/lib/auditLog";
import { stageKappa } from "@/lib/kappa";
import { refById } from "@/lib/references";
import {
  pilotMethodsSentence,
  pilotStats,
  type PilotDecision,
  type PilotRound,
} from "@/lib/pilot";

/** Citation line under a methodology block, linking into /references. */
function Sources({ ids, projectId }: { ids: string[]; projectId: string }) {
  return (
    <p className="mt-1 font-sans text-[12.5px] leading-5 text-zinc-500 dark:text-zinc-400">
      Sources:{" "}
      {ids.map((id, i) => (
        <Fragment key={id}>
          {i > 0 && "; "}
          <a
            href={`/references?from=report&project=${projectId}#${id}`}
            className="underline underline-offset-2"
          >
            {refById(id).cite}
          </a>
        </Fragment>
      ))}
    </p>
  );
}
import { PRESCREEN_PROMPT_VERSION } from "@/lib/prescreen";
import { aipassPromptList, exclusionList, prescreenPromptList } from "@/lib/aiPrompts";
import PromptDisclosure from "@/components/project/PromptDisclosure";
import type {
  AuditEvent,
  PrescreenRun,
  AppraisalJudgment,
  AppraisalNote,
  AppraisalQuestion,
  ExclusionReason,
  ImportBatch,
  Profile,
  Project,
  ProjectDatabase,
  RecordRow,
  ScreeningDecision,
  ScreeningResolution,
} from "@/lib/types";
import {
  VERDICT_SCORE,
  buildAppraisalRows,
  formatScore,
  isScored,
  presetForInstrument,
  verdictGlyph,
} from "@/lib/appraisal";
import { fetchResolutions } from "@/lib/resolutions";
import { snowballStatus } from "@/lib/openproject/progress";
import { ruleMethodsText, snowballProgress, snowballRuleOf, type SnowballCounts } from "@/lib/snowballRule";

type Data = {
  /** Pilot screening rounds and their decisions (migration 0038);
   * kept apart from the screening counts. Empty before the migration. */
  pilotRounds: PilotRound[];
  pilotDecisions: PilotDecision[];
  records: RecordRow[];
  decisions: ScreeningDecision[];
  // Conflict resolutions keyed stage:record_id, and the opinions each
  // stage requires: PRISMA counts SETTLED outcomes only, so records
  // still blinded or in unresolved conflict stay "in screening".
  resolutions: Map<string, ScreeningResolution>;
  requiredTa: number;
  requiredFt: number;
  prescreenModels: string[];
  /** Feature usage, driving which methodology blocks appear. */
  conceptsCount: number;
  suggestionsCount: number;
  reasons: ExclusionReason[];
  databases: ProjectDatabase[];
  batches: ImportBatch[];
  profiles: Map<string, Profile>;
  appraisalQuestions: AppraisalQuestion[];
  appraisalJudgments: AppraisalJudgment[];
  appraisalNotes: AppraisalNote[];
  /** Trigger-written history (migration 0029); null before it. */
  audit: AuditEvent[] | null;
  /** What the AI features did, from their ledgers. */
  ai: AiUsage;
  excerptsCount: number;
  /** Snowballing measured against the stopping rule; null if unavailable. */
  snowball: SnowballCounts | null;
};

type ExtractionRow = {
  model: string;
  model_version: string | null;
  prompt_version: string;
  created_at: string;
};
type SuggestionRow = { status: string; model: string | null; created_at: string };

const day = (iso: string) => iso.slice(0, 10);
function dateSpan(dates: string[]): { first: string | null; last: string | null } {
  if (dates.length === 0) return { first: null, last: null };
  const sorted = [...dates].sort();
  return { first: day(sorted[0]), last: day(sorted[sorted.length - 1]) };
}

/** Assemble the AI usage summary from the stored ledgers. */
function buildAiUsage(
  extractions: ExtractionRow[],
  runs: PrescreenRun[],
  suggestions: SuggestionRow[],
  records: RecordRow[],
  audit: AuditEvent[] | null
): AiUsage {
  const removedNow = records.filter((r) => r.status === "prescreen_excluded").length;
  const liveRuns = runs.filter((r) => r.mode === "live");
  const validations = runs
    .filter((r) => r.mode === "validate")
    .sort((a, b) => b.started_at.localeCompare(a.started_at));
  const usedPrescreen =
    extractions.length > 0 || runs.length > 0 || removedNow > 0;
  const uniq = (xs: (string | null | undefined)[]) =>
    [...new Set(xs.filter((x): x is string => !!x))].sort();
  const psSpan = dateSpan([
    ...extractions.map((e) => e.created_at),
    ...liveRuns.map((r) => r.started_at),
  ]);
  const v = validations[0];
  const sgSpan = dateSpan(suggestions.map((x) => x.created_at));
  return {
    prescreen: usedPrescreen
      ? {
          models: uniq([
            ...extractions.map((e) => e.model),
            ...runs.flatMap((r) => r.models),
          ]),
          modelVersions: uniq(extractions.map((e) => e.model_version)),
          promptVersions: uniq([
            ...extractions.map((e) => e.prompt_version),
            ...runs.map((r) => r.prompt_version),
          ]),
          firstDate: psSpan.first,
          lastDate: psSpan.last,
          removedNow,
          overruled: audit ? overruledAiRemovals(audit).size : null,
          validation: v
            ? {
                date: day(v.started_at),
                evaluated: v.evaluated,
                humanIncluded: v.human_included ?? 0,
                humanIncludedRemoved: v.human_included_removed ?? 0,
                wouldRemove: v.removed,
              }
            : null,
        }
      : null,
    conceptPass:
      suggestions.length > 0
        ? {
            models: uniq(suggestions.map((x) => x.model)),
            firstDate: sgSpan.first,
            lastDate: sgSpan.last,
            suggested: suggestions.length,
            accepted: suggestions.filter((x) => x.status === "accepted").length,
            rejected: suggestions.filter((x) => x.status === "rejected").length,
            pending: suggestions.filter((x) => x.status === "pending").length,
          }
        : null,
  };
}

/** Rows of a table that may not exist yet (pre-migration): empty. */
async function fetchOptional<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[] | null> {
  try {
    return await fetchPaged<T>(build);
  } catch {
    return null;
  }
}

/** One PRISMA 2020 arm: via databases, or via other methods (snowballing). */
type ArmCounts = {
  identified: number;
  backward: number;
  forward: number;
  duplicates: number;
  autoExcluded: number;
  screened: number;
  taExcluded: number;
  sought: number;
  notRetrieved: number;
  assessed: number;
  ftExcluded: number;
  ftExcludedByReason: { label: string; count: number }[];
  ftIncluded: number;
};

type Counts = {
  identified: number;
  viaSnowball: number;
  db: ArmCounts;
  other: ArmCounts;
  perSource: { name: string; imported: number; rawHits: number | null; snowball: boolean }[];
  duplicates: number;
  screened: number;
  taExcluded: number;
  taIncluded: number;
  taConflicts: number;
  taUndecided: number;
  notRetrieved: number;
  assessed: number;
  ftExcludedByReason: { label: string; count: number }[];
  ftExcluded: number;
  ftIncluded: number;
  ftUndecided: number;
  taRecordIds: Set<string>;
  ftRecordIds: Set<string>;
};

async function fetchPaged<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await build(from, from + page - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return out;
}

function computeCounts(d: Data): Counts {
  const duplicates = d.records.filter((r) => r.status === "duplicate").length;

  // Batches created before the snowball migration have no origin column;
  // treat those as ordinary database imports.
  const snowballBatchIds = new Set(
    d.batches.filter((b) => b.origin?.startsWith("snowball")).map((b) => b.id)
  );
  const backwardBatchIds = new Set(
    d.batches.filter((b) => b.origin === "snowball_backward").map((b) => b.id)
  );
  const isSnow = (r: RecordRow) =>
    Boolean(r.batch_id && snowballBatchIds.has(r.batch_id));

  const mkArm = (): ArmCounts => ({
    identified: 0,
    backward: 0,
    forward: 0,
    duplicates: 0,
    autoExcluded: 0,
    screened: 0,
    taExcluded: 0,
    sought: 0,
    notRetrieved: 0,
    assessed: 0,
    ftExcluded: 0,
    ftExcludedByReason: [],
    ftIncluded: 0,
  });
  const db = mkArm();
  const other = mkArm();
  const dbReasonCounts = new Map<string, number>();
  const otherReasonCounts = new Map<string, number>();

  const taMap = decisionsByRecord(d.decisions, "title_abstract");
  let taExcluded = 0,
    taIncluded = 0,
    taConflicts = 0,
    taUndecided = 0;
  const taRecordIds = new Set<string>();
  for (const r of d.records) {
    const arm = isSnow(r) ? other : db;
    arm.identified++;
    if (arm === other) {
      if (r.batch_id && backwardBatchIds.has(r.batch_id)) arm.backward++;
      else arm.forward++;
    }
    if (r.status === "duplicate") {
      arm.duplicates++;
      continue;
    }
    if (r.status === "prescreen_excluded") {
      // PRISMA 2020: "records marked as ineligible by automation
      // tools", removed before screening.
      arm.autoExcluded++;
      continue;
    }
    arm.screened++;
    const o = settledOutcome(
      taMap.get(r.id) ?? [],
      d.resolutions.get(resKey("title_abstract", r.id)),
      d.requiredTa
    );
    if (o === "excluded") {
      taExcluded++;
      arm.taExcluded++;
    } else if (o === "included") {
      taIncluded++;
      arm.sought++;
      taRecordIds.add(r.id);
    } else if (o === "conflict") taConflicts++;
    else taUndecided++;
  }

  const ftMap = decisionsByRecord(d.decisions, "full_text");
  const reasonLabel = new Map(d.reasons.map((r) => [r.id, r.label]));
  const recById = new Map(d.records.map((r) => [r.id, r]));
  let ftExcluded = 0,
    ftIncluded = 0,
    ftUndecided = 0,
    notRetrieved = 0;
  const ftRecordIds = new Set<string>();
  for (const id of taRecordIds) {
    const rec = recById.get(id);
    const arm = rec && isSnow(rec) ? other : db;
    const reasonCounts = arm === other ? otherReasonCounts : dbReasonCounts;
    if (rec?.retrieval_status === "not_retrieved") {
      notRetrieved++;
      arm.notRetrieved++;
      continue;
    }
    const decs = ftMap.get(id) ?? [];
    const res = d.resolutions.get(resKey("full_text", id));
    const o = settledOutcome(decs, res, d.requiredFt);
    if (o === "excluded") {
      ftExcluded++;
      arm.ftExcluded++;
      // A resolution's reason wins: it is the team's final word.
      const withReason =
        res && res.decision === "exclude" && res.reason_id
          ? res
          : decs.find((x) => x.decision === "exclude" && x.reason_id);
      const label = withReason?.reason_id
        ? (reasonLabel.get(withReason.reason_id) ?? "Removed reason")
        : "No reason recorded";
      reasonCounts.set(label, (reasonCounts.get(label) ?? 0) + 1);
    } else if (o === "included") {
      ftIncluded++;
      arm.ftIncluded++;
      ftRecordIds.add(id);
    } else {
      ftUndecided++;
    }
  }
  db.assessed = db.sought - db.notRetrieved;
  other.assessed = other.sought - other.notRetrieved;
  const toSorted = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
  db.ftExcludedByReason = toSorted(dbReasonCounts);
  other.ftExcludedByReason = toSorted(otherReasonCounts);

  const dbById = new Map(d.databases.map((x) => [x.id, x]));
  const perSourceMap = new Map<
    string,
    { imported: number; rawHits: number | null; snowball: boolean }
  >();
  for (const b of d.batches) {
    const name = b.database_id
      ? (dbById.get(b.database_id)?.name ?? "Removed database")
      : (b.source_label ?? "Unlinked imports");
    const entry = perSourceMap.get(name) ?? {
      imported: 0,
      rawHits: b.database_id ? (dbById.get(b.database_id)?.raw_hit_count ?? null) : null,
      snowball: Boolean(b.origin?.startsWith("snowball")),
    };
    entry.imported += b.record_count;
    // Snowball batches carry their own candidate counts (0011 onward),
    // so the table can show found vs imported for those rounds too.
    if (!b.database_id && b.raw_hit_count != null) {
      entry.rawHits = (entry.rawHits ?? 0) + b.raw_hit_count;
    }
    perSourceMap.set(name, entry);
  }

  const merged = new Map<string, number>();
  [...dbReasonCounts, ...otherReasonCounts].forEach(([l, n]) =>
    merged.set(l, (merged.get(l) ?? 0) + n)
  );

  return {
    identified: d.records.length,
    viaSnowball: other.identified,
    db,
    other,
    perSource: [...perSourceMap.entries()].map(([name, v]) => ({ name, ...v })),
    duplicates,
    screened: db.screened + other.screened,
    taExcluded,
    taIncluded,
    taConflicts,
    taUndecided,
    notRetrieved,
    assessed: taIncluded - notRetrieved,
    ftExcludedByReason: toSorted(merged),
    ftExcluded,
    ftIncluded,
    ftUndecided,
    taRecordIds,
    ftRecordIds,
  };
}

// ----------------------------------------------------------------------
// SVG diagram
// ----------------------------------------------------------------------

type Box = {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
  /** Render as a column header: shaded, centered, no border. */
  header?: boolean;
  /** Rotated stage band label (Identification / Screening / Included). */
  vertical?: boolean;
};

/** Polyline points; the arrowhead sits on the final point. */
type Arrow = [number, number][];

type Diagram = { boxes: Box[]; arrows: Arrow[]; width: number; height: number };

const LINE = 16;
const PAD = 10;
const GAP = 26;
const LANE_X = 14;
const LANE_W = 26;

function wrapLine(line: string, maxChars: number): string[] {
  if (line.length <= maxChars) return [line];
  const words = line.split(" ");
  const out: string[] = [];
  let cur = "";
  for (const word of words) {
    if (cur && (cur + " " + word).length > maxChars) {
      out.push(cur);
      cur = word;
    } else {
      cur = cur ? `${cur} ${word}` : word;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function mkBox(x: number, w: number, lines: string[]): Omit<Box, "y"> {
  // Word-wrap to the box width so long reason labels or source names
  // can never spill into a neighboring column.
  const maxChars = Math.max(12, Math.floor((w - PAD * 2) / 6.6));
  const wrapped = lines.flatMap((l) => wrapLine(l, maxChars));
  return { x, w, h: wrapped.length * LINE + PAD * 2, lines: wrapped };
}

/**
 * The "Reports excluded" side box. A genuine zero reads as an explicit
 * n = 0 rather than a placeholder: all full text reports passing, or
 * none reaching the stage at all, are real reportable outcomes.
 */
function reportsExcludedLines(arm: ArmCounts): string[] {
  if (arm.ftExcluded === 0) return ["Reports excluded (n = 0)"];
  const lines = arm.ftExcludedByReason
    .slice(0, 12)
    .map((r) => `${r.label} (n = ${r.count})`);
  if (arm.ftExcludedByReason.length > 12) lines.push("and more reasons");
  return [`Reports excluded (n = ${arm.ftExcluded}):`, ...lines];
}

function sourceLines(c: Counts): string[] {
  const dbSources = c.perSource.filter((s) => !s.snowball);
  const lines = dbSources.slice(0, 6).map((s) => `${s.name} (n = ${s.imported})`);
  if (dbSources.length > 6) lines.push("and more sources");
  return lines;
}

/**
 * Row engine: each row is placed with a height that accounts for EVERY
 * box in it (side boxes included), so nothing can overlap; boxes are
 * vertically centered within their row.
 */
type RowBoxes = Omit<Box, "y">[];

function placeRows(
  rows: RowBoxes[],
  startY: number
): { placed: Box[][]; y: number } {
  const placed: Box[][] = [];
  let y = startY;
  for (const row of rows) {
    const rowH = Math.max(...row.map((b) => b.h));
    placed.push(row.map((b) => ({ ...b, y: y + (rowH - b.h) / 2 })));
    y += rowH + GAP;
  }
  return { placed, y };
}

function midX(b: Box): number {
  return b.x + b.w / 2;
}

/** Vertical stage bands on the far left, PRISMA 2020 style. */
function stageBands(
  identTop: number,
  identBottom: number,
  screenBottom: number,
  inclBottom: number
): Box[] {
  const mk = (label: string, top: number, bottom: number): Box => ({
    x: LANE_X,
    y: top,
    w: LANE_W,
    h: bottom - top,
    lines: [label],
    header: true,
    vertical: true,
  });
  return [
    mk("Identification", identTop, identBottom),
    mk("Screening", identBottom + 8, screenBottom),
    mk("Included", screenBottom + 8, inclBottom),
  ];
}

function layoutDiagram(c: Counts): Diagram {
  return c.other.identified > 0 ? layoutTwoArms(c) : layoutSingleArm(c);
}

/** PRISMA 2020, databases and registers only. */
function layoutSingleArm(c: Counts): Diagram {
  const MAIN_X = LANE_X + LANE_W + 14;
  const MAIN_W = 330;
  const SIDE_X = MAIN_X + MAIN_W + 50;
  const SIDE_W = 300;
  const width = SIDE_X + SIDE_W + 20;

  const HEAD_H = 30;
  const headerTop = 16;
  const header: Box = {
    x: MAIN_X,
    y: headerTop,
    w: SIDE_X + SIDE_W - MAIN_X,
    h: HEAD_H,
    lines: ["Identification of studies via databases and registers"],
    header: true,
  };

  const rows: RowBoxes[] = [
    [
      mkBox(MAIN_X, MAIN_W, [
        "Records identified from:",
        `Databases (n = ${c.db.identified})`,
        ...sourceLines(c),
      ]),
      mkBox(SIDE_X, SIDE_W, [
        "Records removed before screening:",
        `Duplicate records removed (n = ${c.db.duplicates})`,
        `Records marked as ineligible by automation tools (n = ${c.db.autoExcluded})`,
      ]),
    ],
    [
      mkBox(MAIN_X, MAIN_W, [`Records screened (n = ${c.db.screened})`]),
      mkBox(SIDE_X, SIDE_W, [`Records excluded (n = ${c.db.taExcluded})`]),
    ],
    [
      mkBox(MAIN_X, MAIN_W, ["Reports sought for retrieval", `(n = ${c.db.sought})`]),
      mkBox(SIDE_X, SIDE_W, ["Reports not retrieved", `(n = ${c.db.notRetrieved})`]),
    ],
    [
      mkBox(MAIN_X, MAIN_W, ["Reports assessed for eligibility", `(n = ${c.db.assessed})`]),
      mkBox(SIDE_X, SIDE_W, reportsExcludedLines(c.db)),
    ],
    [
      mkBox(MAIN_X, MAIN_W, [
        `Studies included in review (n = ${c.db.ftIncluded})`,
        `Reports of included studies (n = ${c.db.ftIncluded})`,
      ]),
    ],
  ];
  const { placed, y } = placeRows(rows, headerTop + HEAD_H + 18);
  const height = y - GAP + 20;

  const mains = placed.map((row) => row[0]);
  const arrows: Arrow[] = [];
  for (let i = 0; i < mains.length - 1; i++) {
    arrows.push([
      [midX(mains[i]), mains[i].y + mains[i].h],
      [midX(mains[i + 1]), mains[i + 1].y],
    ]);
  }
  for (let i = 0; i < 4; i++) {
    const side = placed[i][1];
    arrows.push([
      [MAIN_X + MAIN_W, side.y + side.h / 2],
      [side.x, side.y + side.h / 2],
    ]);
  }

  const bands = stageBands(
    headerTop,
    Math.max(...placed[0].map((b) => b.y + b.h)),
    placed[4][0].y - GAP / 2,
    height - 20
  );

  return {
    boxes: [header, ...bands, ...placed.flat()],
    arrows,
    width,
    height,
  };
}

/**
 * PRISMA 2020 two column template: databases and registers on the
 * left, other methods (citation searching) on the right. Per the
 * template, the other methods column has no screening or duplicate
 * boxes: identified records go straight to retrieval.
 */
function layoutTwoArms(c: Counts): Diagram {
  const MAIN_X = LANE_X + LANE_W + 14;
  const MAIN_W = 300;
  const S1_X = MAIN_X + MAIN_W + 36;
  const S1_W = 240;
  const OTH_X = S1_X + S1_W + 36;
  const OTH_W = 300;
  const S2_X = OTH_X + OTH_W + 36;
  const S2_W = 240;
  const width = S2_X + S2_W + 20;

  const HEAD_H = 30;
  const headerTop = 16;
  const headers: Box[] = [
    {
      x: MAIN_X,
      y: headerTop,
      w: S1_X + S1_W - MAIN_X,
      h: HEAD_H,
      lines: ["Identification of studies via databases and registers"],
      header: true,
    },
    {
      x: OTH_X,
      y: headerTop,
      w: S2_X + S2_W - OTH_X,
      h: HEAD_H,
      lines: ["Identification of studies via other methods"],
      header: true,
    },
  ];

  // Row composition; positions in each row are found by x lane below.
  const rows: RowBoxes[] = [
    [
      mkBox(MAIN_X, MAIN_W, [
        "Records identified from:",
        `Databases (n = ${c.db.identified})`,
        ...sourceLines(c),
      ]),
      mkBox(S1_X, S1_W, [
        "Records removed before screening:",
        `Duplicate records removed (n = ${c.db.duplicates})`,
        `Records marked as ineligible by automation tools (n = ${c.db.autoExcluded})`,
      ]),
      mkBox(OTH_X, OTH_W, [
        "Records identified from:",
        `Citation searching (n = ${c.other.identified})`,
      ]),
    ],
    [
      mkBox(MAIN_X, MAIN_W, [`Records screened (n = ${c.db.screened})`]),
      mkBox(S1_X, S1_W, [`Records excluded (n = ${c.db.taExcluded})`]),
    ],
    [
      mkBox(MAIN_X, MAIN_W, ["Reports sought for retrieval", `(n = ${c.db.sought})`]),
      mkBox(S1_X, S1_W, ["Reports not retrieved", `(n = ${c.db.notRetrieved})`]),
      mkBox(OTH_X, OTH_W, ["Reports sought for retrieval", `(n = ${c.other.sought})`]),
      mkBox(S2_X, S2_W, ["Reports not retrieved", `(n = ${c.other.notRetrieved})`]),
    ],
    [
      mkBox(MAIN_X, MAIN_W, ["Reports assessed for eligibility", `(n = ${c.db.assessed})`]),
      mkBox(S1_X, S1_W, reportsExcludedLines(c.db)),
      mkBox(OTH_X, OTH_W, ["Reports assessed for eligibility", `(n = ${c.other.assessed})`]),
      mkBox(S2_X, S2_W, reportsExcludedLines(c.other)),
    ],
    [
      mkBox(MAIN_X, MAIN_W, [
        `Studies included in review (n = ${c.db.ftIncluded + c.other.ftIncluded})`,
        `Reports of included studies (n = ${c.db.ftIncluded + c.other.ftIncluded})`,
      ]),
    ],
  ];
  const { placed, y } = placeRows(rows, headerTop + HEAD_H + 18);
  const height = y - GAP + 20;

  const at = (row: number, x: number): Box | undefined =>
    placed[row].find((b) => b.x === x);
  const arrows: Arrow[] = [];
  const chain = (boxes: (Box | undefined)[]) => {
    for (let i = 0; i < boxes.length - 1; i++) {
      const a = boxes[i];
      const b = boxes[i + 1];
      if (a && b) {
        arrows.push([
          [midX(a), a.y + a.h],
          [midX(b), b.y],
        ]);
      }
    }
  };
  chain([at(0, MAIN_X), at(1, MAIN_X), at(2, MAIN_X), at(3, MAIN_X), at(4, MAIN_X)]);
  chain([at(0, OTH_X), at(2, OTH_X), at(3, OTH_X)]);
  const sidePairs: [number, number, number][] = [
    [0, MAIN_X + MAIN_W, S1_X],
    [1, MAIN_X + MAIN_W, S1_X],
    [2, MAIN_X + MAIN_W, S1_X],
    [3, MAIN_X + MAIN_W, S1_X],
    [2, OTH_X + OTH_W, S2_X],
    [3, OTH_X + OTH_W, S2_X],
  ];
  for (const [row, fromX, toX] of sidePairs) {
    const side = placed[row].find((b) => b.x === toX);
    if (side) {
      arrows.push([
        [fromX, side.y + side.h / 2],
        [toX, side.y + side.h / 2],
      ]);
    }
  }
  // The other methods arm merges into the shared included box.
  const othAssessed = at(3, OTH_X);
  const included = at(4, MAIN_X);
  if (othAssessed && included) {
    const incMidY = included.y + included.h / 2;
    arrows.push([
      [midX(othAssessed), othAssessed.y + othAssessed.h],
      [midX(othAssessed), incMidY],
      [included.x + included.w, incMidY],
    ]);
  }

  const identBottom = Math.max(...placed[0].map((b) => b.y + b.h));
  const bands = stageBands(
    headerTop,
    identBottom,
    (at(4, MAIN_X)?.y ?? height) - GAP / 2,
    height - 20
  );

  return {
    boxes: [...headers, ...bands, ...placed.flat()],
    arrows,
    width,
    height,
  };
}

function PrismaDiagram({
  counts,
  svgRef,
}: {
  counts: Counts;
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const { boxes, arrows, width, height } = layoutDiagram(counts);
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      style={{ maxWidth: width, background: "#ffffff" }}
    >
      <defs>
        <marker
          id="arrow"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0,0 L8,4 L0,8 z" fill="#3f3f46" />
        </marker>
      </defs>
      {arrows.map((pts, i) => (
        <path
          key={i}
          d={pts
            .map(([x, y], pi) => `${pi === 0 ? "M" : "L"} ${x} ${y}`)
            .join(" ")}
          stroke="#3f3f46"
          strokeWidth="1.4"
          fill="none"
          markerEnd="url(#arrow)"
        />
      ))}
      {boxes.map((b, i) => (
        <g key={i}>
          <rect
            x={b.x}
            y={b.y}
            width={b.w}
            height={b.h}
            rx="6"
            fill={b.header ? "#f4f4f5" : "#fafafa"}
            stroke={b.header ? "none" : "#3f3f46"}
            strokeWidth="1.2"
          />
          {b.vertical ? (
            <text
              x={b.x + b.w / 2}
              y={b.y + b.h / 2}
              transform={`rotate(-90 ${b.x + b.w / 2} ${b.y + b.h / 2})`}
              textAnchor="middle"
              dominantBaseline="central"
              fontWeight={600}
              fontFamily="Helvetica, Arial, sans-serif"
              fontSize="12.5"
              fill="#18181b"
            >
              {b.lines[0]}
            </text>
          ) : (
            b.lines.map((line, li) => (
              <text
                key={li}
                x={b.header ? b.x + b.w / 2 : b.x + 10}
                y={
                  b.header
                    ? b.y + b.h / 2 + 4.5
                    : b.y + 10 + (li + 1) * 16 - 4
                }
                textAnchor={b.header ? "middle" : "start"}
                fontWeight={b.header ? 600 : 400}
                fontFamily="Helvetica, Arial, sans-serif"
                fontSize="12.5"
                fill="#18181b"
              >
                {line}
              </text>
            ))
          )}
        </g>
      ))}
    </svg>
  );
}

// ----------------------------------------------------------------------
// Page component
// ----------------------------------------------------------------------

export default function PrismaClient({ project }: { project: Project }) {
  const [data, setData] = useState<Data | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    try {
      const [records, decisions, reasons, databases, batches, members] =
        await Promise.all([
          fetchPaged<RecordRow>((f, t) =>
            supabase.from("records").select("*").eq("project_id", project.id).order("created_at").range(f, t)
          ),
          fetchPaged<ScreeningDecision>((f, t) =>
            supabase.from("screening_decisions").select("*").eq("project_id", project.id).order("decided_at").range(f, t)
          ),
          fetchPaged<ExclusionReason>((f, t) =>
            supabase.from("exclusion_reasons").select("*").eq("project_id", project.id).order("position").range(f, t)
          ),
          fetchPaged<ProjectDatabase>((f, t) =>
            supabase.from("project_databases").select("*").eq("project_id", project.id).order("position").range(f, t)
          ),
          fetchPaged<ImportBatch>((f, t) =>
            supabase.from("import_batches").select("*").eq("project_id", project.id).order("created_at").range(f, t)
          ),
          fetchPaged<{ user_id: string; profiles: Profile | Profile[] | null }>(
            (f, t) =>
              supabase
                .from("project_members")
                .select("user_id, profiles(id, email, display_name)")
                .eq("project_id", project.id)
                .range(f, t)
          ),
        ]);
      const profiles = new Map<string, Profile>();
      members.forEach((m) => {
        const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        if (p) profiles.set(m.user_id, p);
      });
      const resolutions = await fetchResolutions(supabase, project.id);
      // Models the AI prescreen used, for the fact sheet's
      // automation sentence (empty when the prescreen never ran or the
      // table predates migration 0018).
      const prescreenModels = new Set<string>();
      {
        const { data: ex } = await supabase
          .from("prescreen_extractions")
          .select("model")
          .eq("project_id", project.id)
          .range(0, 999);
        (ex ?? []).forEach((r) => prescreenModels.add(r.model));
      }
      // Feature usage counts: which methodology blocks apply to THIS
      // review. Absent tables (pre-migration) just count zero.
      const [conceptsQ, suggestionsQ] = await Promise.all([
        supabase
          .from("concepts")
          .select("id", { count: "exact", head: true })
          .eq("project_id", project.id),
        supabase
          .from("concept_suggestions")
          .select("id", { count: "exact", head: true })
          .eq("project_id", project.id),
      ]);
      // Appraisal tables arrive with migration 0025; before that the
      // queries error and appraisal simply stays empty.
      let appraisalQuestions: AppraisalQuestion[] = [];
      let appraisalJudgments: AppraisalJudgment[] = [];
      let appraisalNotes: AppraisalNote[] = [];
      try {
        [appraisalQuestions, appraisalJudgments, appraisalNotes] =
          await Promise.all([
            fetchPaged<AppraisalQuestion>((f, t) =>
              supabase.from("appraisal_questions").select("*").eq("project_id", project.id).order("position").order("created_at").range(f, t)
            ),
            fetchPaged<AppraisalJudgment>((f, t) =>
              supabase.from("appraisal_judgments").select("*").eq("project_id", project.id).order("updated_at").range(f, t)
            ),
            fetchPaged<AppraisalNote>((f, t) =>
              supabase.from("appraisal_notes").select("*").eq("project_id", project.id).order("updated_at").range(f, t)
            ),
          ]);
      } catch {
        // Pre-migration; leave empty.
      }
      // AI ledgers and the audit history (0016, 0018, 0029). Missing
      // tables read as "never used" / "no history yet".
      const [extractions, runs, suggestions, audit, excerptsQ] = await Promise.all([
        fetchOptional<ExtractionRow>((f, t) =>
          supabase.from("prescreen_extractions").select("model, model_version, prompt_version, created_at").eq("project_id", project.id).order("created_at").range(f, t)
        ),
        fetchOptional<PrescreenRun>((f, t) =>
          supabase.from("prescreen_runs").select("*").eq("project_id", project.id).order("started_at").range(f, t)
        ),
        fetchOptional<SuggestionRow>((f, t) =>
          supabase.from("concept_suggestions").select("status, model, created_at").eq("project_id", project.id).order("created_at").range(f, t)
        ),
        fetchOptional<AuditEvent>((f, t) =>
          supabase.from("audit_events").select("*").eq("project_id", project.id).order("id").range(f, t)
        ),
        supabase
          .from("concept_excerpts")
          .select("id", { count: "exact", head: true })
          .eq("project_id", project.id),
      ]);
      // Snowballing rounds under the stopping rule (best effort).
      let snowball: SnowballCounts | null = null;
      try {
        snowball = (await snowballStatus(supabase, project)).counts;
      } catch {
        snowball = null;
      }
      // Pilot rounds (0038). Only closed rounds enter the Report, and
      // pilot decisions never touch the PRISMA counts.
      const [pilotRounds, pilotDecisions] = await Promise.all([
        fetchOptional<PilotRound>((f, t) =>
          supabase.from("pilot_rounds").select("*").eq("project_id", project.id).order("round_no").range(f, t)
        ),
        fetchOptional<PilotDecision>((f, t) =>
          supabase.from("pilot_decisions").select("*").eq("project_id", project.id).range(f, t)
        ),
      ]);
      const d: Data = {
        pilotRounds: pilotRounds ?? [],
        pilotDecisions: pilotDecisions ?? [],
        snowball,
        audit,
        ai: buildAiUsage(
          extractions ?? [],
          runs ?? [],
          suggestions ?? [],
          records,
          audit
        ),
        excerptsCount: excerptsQ.count ?? 0,
        records,
        decisions,
        resolutions,
        requiredTa: requiredFor(project, "title_abstract"),
        requiredFt: requiredFor(project, "full_text"),
        prescreenModels: [...prescreenModels].sort(),
        conceptsCount: conceptsQ.count ?? 0,
        suggestionsCount: suggestionsQ.count ?? 0,
        reasons,
        databases,
        batches,
        profiles,
        appraisalQuestions,
        appraisalJudgments,
        appraisalNotes,
      };
      setData(d);
      setCounts(computeCounts(d));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [project]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const stamp = new Date().toISOString().slice(0, 10);
  const base = `${slugify(project.name)}-${stamp}`;

  async function exportBackup() {
    if (!data) return;
    // Concept matrix tables are fetched on demand; before migration 0009
    // they do not exist and the backup simply omits them.
    const supabase = createClient();
    const fetchAll = async (table: string) => {
      try {
        return await fetchPaged<Record<string, unknown>>((f, t) =>
          supabase.from(table).select("*").eq("project_id", project.id).range(f, t)
        );
      } catch {
        return [];
      }
    };
    const [
      concepts,
      conceptTags,
      conceptExcerpts,
      snowballLinks,
      inclusionCodes,
      conceptSuggestions,
      prescreenVotes,
      prescreenExtractions,
      prescreenRuns,
      memberRoles,
    ] = await Promise.all([
      fetchAll("concepts"),
      fetchAll("concept_tags"),
      fetchAll("concept_excerpts"),
      fetchAll("snowball_links"),
      fetchAll("inclusion_codes"),
      fetchAll("concept_suggestions"),
      fetchAll("prescreen_votes"),
      fetchAll("prescreen_extractions"),
      fetchAll("prescreen_runs"),
      fetchAll("project_members"),
    ]);
    downloadFile(
      `${base}-backup.json`,
      JSON.stringify(
        {
          exported_at: new Date().toISOString(),
          project,
          databases: data.databases,
          batches: data.batches,
          records: data.records,
          decisions: data.decisions,
          resolutions: [...data.resolutions.values()],
          reasons: data.reasons,
          members: [...data.profiles.values()],
          member_roles: memberRoles,
          appraisal_questions: data.appraisalQuestions,
          appraisal_judgments: data.appraisalJudgments,
          appraisal_notes: data.appraisalNotes,
          // AI ledgers: every prescreen vote, extraction and run, and
          // every concept pass suggestion with its outcome.
          prescreen_runs: prescreenRuns,
          prescreen_extractions: prescreenExtractions,
          prescreen_votes: prescreenVotes,
          concept_suggestions: conceptSuggestions,
          audit_events: data.audit ?? [],
          concepts,
          concept_tags: conceptTags,
          concept_excerpts: conceptExcerpts,
          snowball_links: snowballLinks,
          inclusion_codes: inclusionCodes,
        },
        null,
        2
      ),
      "application/json"
    );
  }

  function exportRis(which: "ta" | "ft") {
    if (!data || !counts) return;
    const ids = which === "ta" ? counts.taRecordIds : counts.ftRecordIds;
    const recs = data.records.filter((r) => ids.has(r.id));
    downloadFile(
      `${base}-included-${which === "ta" ? "title-abstract" : "full-text"}.ris`,
      buildRis(recs),
      "application/x-research-info-systems"
    );
  }

  function exportBibtex(which: "ta" | "ft") {
    if (!data || !counts) return;
    const ids = which === "ta" ? counts.taRecordIds : counts.ftRecordIds;
    const recs = data.records.filter((r) => ids.has(r.id));
    downloadFile(
      `${base}-included-${which === "ta" ? "title-abstract" : "full-text"}.bib`,
      buildBibtex(recs),
      "application/x-bibtex"
    );
  }

  function exportAppraisalCsv() {
    if (!data || !counts || !appraisalRows) return;
    const qs = data.appraisalQuestions;
    const recById = new Map(data.records.map((r) => [r.id, r]));
    const name = (uid: string | null) =>
      uid === null
        ? "team"
        : (data.profiles.get(uid)?.display_name ??
          data.profiles.get(uid)?.email ??
          "Deleted user");
    // One row per (study, appraiser): shared mode has the single
    // "team" appraiser. Blinded studies are exported too; the CSV is
    // the team's own working data, not the public table.
    const byRecAppraiser = new Map<string, Map<string, AppraisalJudgment[]>>();
    for (const j of data.appraisalJudgments) {
      if (!counts.ftRecordIds.has(j.record_id)) continue;
      const key = j.appraiser_id ?? "__team__";
      const rec = byRecAppraiser.get(j.record_id) ?? new Map();
      rec.set(key, [...(rec.get(key) ?? []), j]);
      byRecAppraiser.set(j.record_id, rec);
    }
    const noteFor = (recordId: string, key: string) =>
      data.appraisalNotes.find(
        (n) =>
          n.record_id === recordId &&
          (key === "__team__" ? n.appraiser_id === null : n.appraiser_id === key)
      )?.note ?? "";
    const rows: (string | number | null)[][] = [];
    for (const [recordId, byAppraiser] of byRecAppraiser) {
      const rec = recById.get(recordId);
      if (!rec) continue;
      for (const [key, js] of byAppraiser) {
        const byQ = new Map(js.map((j) => [j.question_id, j.verdict]));
        let sc = 0;
        let mx = 0;
        for (const v of byQ.values()) {
          const pts = VERDICT_SCORE[v];
          if (pts === null) continue;
          sc += pts;
          mx += 1;
        }
        rows.push([
          rec.title,
          rec.authors,
          rec.year,
          rec.doi,
          name(key === "__team__" ? null : key),
          ...qs.map((q) => byQ.get(q.id) ?? ""),
          ...(appraisalScored ? [mx > 0 ? `${sc}/${mx}` : ""] : []),
          noteFor(recordId, key),
        ]);
      }
    }
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    downloadFile(
      `${base}-appraisal.csv`,
      buildCsv(
        [
          "title",
          "authors",
          "year",
          "doi",
          "appraiser",
          ...qs.map((q) => q.label),
          ...(appraisalScored ? ["quality score"] : []),
          "note",
        ],
        rows
      ),
      "text/csv"
    );
  }

  function exportRecordsCsv() {
    if (!data || !counts) return;
    const taMap = decisionsByRecord(data.decisions, "title_abstract");
    const ftMap = decisionsByRecord(data.decisions, "full_text");
    const reasonLabel = new Map(data.reasons.map((r) => [r.id, r.label]));
    const overruled = overruledAiRemovals(data.audit ?? []);
    const rows = data.records.map((r) => {
      const ta = settledOutcome(
        taMap.get(r.id) ?? [],
        data.resolutions.get(resKey("title_abstract", r.id)),
        data.requiredTa
      );
      const ft = counts.taRecordIds.has(r.id)
        ? settledOutcome(
            ftMap.get(r.id) ?? [],
            data.resolutions.get(resKey("full_text", r.id)),
            data.requiredFt
          )
        : "";
      const reasonsOf = (list: ScreeningDecision[]) =>
        [...new Set(
          list
            .filter((d) => d.decision === "exclude" && d.reason_id)
            .map((d) => reasonLabel.get(d.reason_id!) ?? "")
        )].join("; ");
      const taRes = data.resolutions.get(resKey("title_abstract", r.id));
      const ftRes = data.resolutions.get(resKey("full_text", r.id));
      // A resolution's reason is the team's; otherwise every
      // reviewer's cited reason.
      const taReasons =
        taRes?.decision === "exclude" && taRes.reason_id
          ? (reasonLabel.get(taRes.reason_id) ?? "")
          : reasonsOf(taMap.get(r.id) ?? []);
      const ftReasons = !counts.taRecordIds.has(r.id)
        ? ""
        : ftRes?.decision === "exclude" && ftRes.reason_id
          ? (reasonLabel.get(ftRes.reason_id) ?? "")
          : reasonsOf(ftMap.get(r.id) ?? []);
      const aiInvolvement =
        r.status === "prescreen_excluded"
          ? "removed by AI prescreen"
          : overruled.has(r.id)
            ? "removed by AI prescreen, returned to human screening by a reviewer"
            : "";
      return [
        r.title,
        r.authors,
        r.year,
        r.venue,
        r.doi,
        r.url,
        r.source_label,
        r.status,
        ta,
        taReasons,
        ft,
        ftReasons,
        aiInvolvement,
      ];
    });
    downloadFile(
      `${base}-records.csv`,
      buildCsv(
        [
          "title", "authors", "year", "venue", "doi", "url", "source",
          "status", "ta_outcome", "ta_reasons", "ft_outcome", "ft_reasons",
          "ai_involvement",
        ],
        rows
      ),
      "text/csv"
    );
  }

  async function exportLogCsv() {
    if (!data) return;
    const reasonLabel = new Map(data.reasons.map((r) => [r.id, r.label]));
    // Inclusion code labels (empty before migration 0012).
    const supabase = createClient();
    const { data: codes } = await supabase
      .from("inclusion_codes")
      .select("id, label")
      .eq("project_id", project.id);
    const codeLabel = new Map(
      ((codes ?? []) as { id: string; label: string }[]).map((c) => [c.id, c.label])
    );
    // One row per event, oldest first: every opinion, change and
    // removal of an opinion, conflict resolution, AI prescreen removal
    // and human overrule, duplicate marking and record deletion, with
    // who did it and whether an AI made the judgment. Built from the
    // audit history (migration 0029); anything older comes from the
    // current decisions. Titles are capped at 100 characters (the DOI
    // identifies the record where one exists).
    const nameOf = (uid: string | null | undefined) => {
      if (!uid) return "";
      const p = data.profiles.get(uid);
      return p?.display_name || p?.email || "former member";
    };
    const rows = buildScreeningLog({
      decisions: data.decisions,
      resolutions: [...data.resolutions.values()],
      audit: data.audit ?? [],
      records: data.records,
      nameOf,
      reasonLabel: (id) => (id ? (reasonLabel.get(id) ?? "removed reason") : ""),
      codeLabel: (id) => (id ? (codeLabel.get(id) ?? "removed code") : ""),
    });
    downloadFile(
      `${base}-screening-log.csv`,
      buildCsv(LOG_HEADER, rows.map(logRowCells)),
      "text/csv"
    );
  }

  /**
   * The diagram as editable PowerPoint shapes: every box is a real
   * text box and every arrow a line, so users can move elements and
   * edit text, then use it directly or paste into Word.
   */
  async function exportPptx() {
    if (!counts) return;
    const { boxes, arrows, width, height } = layoutDiagram(counts);
    const pptxgen = (await import("pptxgenjs")).default;
    const pres = new pptxgen();
    pres.defineLayout({ name: "PRISMA", width: 13.33, height: 7.5 });
    pres.layout = "PRISMA";
    const slide = pres.addSlide();
    const margin = 0.25;
    const scale = Math.min(
      (13.33 - margin * 2) / (width / 96),
      (7.5 - margin * 2) / (height / 96)
    );
    const X = (px: number) => margin + (px / 96) * scale;
    const Y = (px: number) => margin + (px / 96) * scale;
    const S = (px: number) => (px / 96) * scale;
    const fontSize = Math.max(6, Math.round(12.5 * 0.75 * scale * 10) / 10);

    for (const pts of arrows) {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[i + 1];
        slide.addShape("line", {
          x: X(Math.min(x1, x2)),
          y: Y(Math.min(y1, y2)),
          w: S(Math.abs(x2 - x1)),
          h: S(Math.abs(y2 - y1)),
          flipH: x2 < x1,
          flipV: y2 < y1,
          line: {
            color: "3F3F46",
            width: 1,
            // Arrowhead only on the final segment of a polyline.
            endArrowType: i === pts.length - 2 ? "triangle" : "none",
          },
        });
      }
    }
    for (const b of boxes) {
      if (b.vertical) {
        // Rotated stage band: swap width and height around the center.
        const cx = X(b.x) + S(b.w) / 2;
        const cy = Y(b.y) + S(b.h) / 2;
        slide.addText(b.lines[0], {
          x: cx - S(b.h) / 2,
          y: cy - S(b.w) / 2,
          w: S(b.h),
          h: S(b.w),
          rotate: 270,
          shape: "rect",
          fill: { color: "F4F4F5" },
          line: { type: "none" },
          fontSize,
          bold: true,
          color: "18181B",
          align: "center",
          valign: "middle",
          fontFace: "Helvetica",
        });
        continue;
      }
      slide.addText(b.lines.join("\n"), {
        x: X(b.x),
        y: Y(b.y),
        w: S(b.w),
        h: S(b.h),
        shape: "rect",
        fill: { color: b.header ? "F4F4F5" : "FAFAFA" },
        line: b.header ? { type: "none" } : { color: "3F3F46", width: 1 },
        fontSize,
        bold: Boolean(b.header),
        color: "18181B",
        align: b.header ? "center" : "left",
        valign: b.header ? "middle" : "top",
        fontFace: "Helvetica",
        margin: 3,
      });
    }
    await pres.writeFile({ fileName: `${base}-prisma-diagram.pptx` });
  }

  function exportSvg() {
    const svg = svgRef.current;
    if (!svg) return;
    downloadFile(`${base}-prisma.svg`, svg.outerHTML, "image/svg+xml");
  }

  function exportPng() {
    const svg = svgRef.current;
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    const scale = 2;
    img.onload = () => {
      const vb = svg.viewBox.baseVal;
      const canvas = document.createElement("canvas");
      canvas.width = vb.width * scale;
      canvas.height = vb.height * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${base}-prisma.png`;
        a.click();
        URL.revokeObjectURL(url);
      }, "image/png");
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  }

  const reliability = data
    ? {
        ta: stageKappa(
          data.decisions.filter((d) => d.stage === "title_abstract")
        ),
        ft: stageKappa(data.decisions.filter((d) => d.stage === "full_text")),
      }
    : null;

  const pilotSentence = data
    ? pilotMethodsSentence(
        data.pilotRounds.map((r) => ({
          round: r,
          stats: pilotStats(
            r.sample_size,
            data.pilotDecisions.filter((d) => d.round_id === r.id)
          ),
        }))
      )
    : null;

  // Appraisal summary over the included set; blinding and mode
  // discipline live in buildAppraisalRows.
  const appraisalIndependent = project.appraisal_independent === true;
  const appraisalScored = isScored(project.appraisal_instrument);
  const appraisalRows =
    project.appraisal_enabled === true &&
    data &&
    counts &&
    data.appraisalQuestions.length > 0
      ? buildAppraisalRows({
          questions: data.appraisalQuestions,
          judgments: data.appraisalJudgments.filter((j) =>
            counts.ftRecordIds.has(j.record_id)
          ),
          independent: appraisalIndependent,
          memberCount: data.profiles.size,
        })
      : null;

  const factSheet =
    counts && data
      ? buildPrismaFactSheet({
          searchConfig: project.search_config,
          databases: data.databases,
          counts,
          memberCount: data.profiles.size,
          asOf: formatLongDate(stamp) ?? stamp,
          requiredTa: data.requiredTa,
          requiredFt: data.requiredFt,
          resolutionsCount: data.resolutions.size,
          prescreenModels: data.prescreenModels,
          inclusionCriteria: project.inclusion_criteria,
          reasonLabels: (data.reasons ?? []).map((r) => r.label),
          reliability: reliability ?? undefined,
          pilot: pilotSentence,
          researchObjective: project.research_objective,
          researchQuestion: project.research_question,
          registration: project.registration ?? null,
          protocolUrl: project.protocol_url ?? null,
          snowball: data.snowball
            ? {
                rule: snowballRuleOf(project),
                roundsRun: data.snowball.roundsRun ?? 0,
                complete: snowballProgress(data.snowball).pct >= 100,
              }
            : null,
          coding:
            data.conceptsCount > 0 || data.excerptsCount > 0
              ? { concepts: data.conceptsCount, excerpts: data.excerptsCount }
              : null,
          ai: data.ai,
          appraisal: appraisalRows
            ? {
                instrument: project.appraisal_instrument ?? null,
                independent: appraisalIndependent,
                scored: appraisalScored,
                questionCount: data.appraisalQuestions.length,
                appraised: appraisalRows.size,
                included: counts.ftIncluded,
              }
            : null,
        })
      : null;

  async function copyFacts() {
    if (!factSheet) return;
    try {
      await navigator.clipboard.writeText(factSheetText(factSheet));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable (e.g. insecure context); the text on the
      // page stays selectable, so there is nothing more to do here.
    }
  }

  // Document-style section: a ruled heading instead of a boxed card,
  // matching the manuscript character of this page.
  const section = "mb-8 border-t border-zinc-200 pt-6 dark:border-zinc-800";

  // Verbatim prompt disclosure, with THIS project's recorded research
  // question and criteria exactly as the AI features receive them.
  const rqT = project.research_question ?? null;
  const incT = project.inclusion_criteria ?? null;
  const excT = exclusionList(data?.reasons ?? []);
  const prescreenPrompts = prescreenPromptList(rqT, incT, excT);
  const aipassPrompts = aipassPromptList(rqT, incT);
  const usedPrescreen = counts
    ? counts.db.autoExcluded + counts.other.autoExcluded > 0 ||
      (data?.prescreenModels.length ?? 0) > 0
    : false;
  const usedSnowball = counts ? counts.other.identified > 0 : false;
  const usedSynthesis = (data?.conceptsCount ?? 0) > 0;
  const usedAiPass = (data?.suggestionsCount ?? 0) > 0;

    
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-8">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
          Report
        </h1>
        <button
          onClick={() => window.print()}
          className={`${exportBtn} print:hidden`}
          title="Prints the diagram, fact sheet, source table, and methodology as a clean document; use the print dialog's Save as PDF for a file"
        >
          Print / save as PDF
        </button>
      </div>
      <p className="mb-6 text-sm text-zinc-600 print:hidden dark:text-zinc-400">
        Everything the review produces, in one place: the PRISMA 2020 flow
        diagram, the reporting fact sheet, the exports, and a description
        of the methodology behind this tool for citing and reporting. Every
        number is computed live from the records and decisions; nothing is
        entered by hand.
      </p>

      {error && (
        <p className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {!counts || !data ? (
        <p className="text-zinc-600 dark:text-zinc-400">Computing...</p>
      ) : (
        <>
          {(counts.taUndecided > 0 || counts.taConflicts > 0 || counts.ftUndecided > 0) && (
            <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
              Screening is not finished: {counts.taUndecided} undecided and{" "}
              {counts.taConflicts} conflicting record(s) at title/abstract,{" "}
              {counts.ftUndecided} awaiting full text. The diagram is a live
              snapshot until those reach zero.
            </p>
          )}

          <section className={section}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                Flow diagram
              </h2>
              <div className="flex flex-wrap gap-2 print:hidden">
                <button
                  onClick={exportPptx}
                  className={exportBtn}
                  title="Every box and arrow as an editable PowerPoint shape: move elements, edit text, then use it directly or paste into Word"
                >
                  Editable PowerPoint
                </button>
                <button onClick={exportSvg} className={exportBtn}>
                  Download SVG
                </button>
                <button onClick={exportPng} className={exportBtn}>
                  Download PNG
                </button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-zinc-100 print:overflow-visible print:border-0 dark:border-zinc-800">
              <PrismaDiagram counts={counts} svgRef={svgRef} />
            </div>
          </section>

          {factSheet && (
            <section className={section}>
              <div className="mb-1 flex items-center justify-between gap-3">
                <h2 className="font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                  Reporting fact sheet
                </h2>
                <button
                  onClick={copyFacts}
                  className={`${exportBtn} print:hidden`}
                  title="Copy the fact sheet as plain text"
                >
                  {copied ? "Copied" : "Copy facts"}
                </button>
              </div>
              <p className="mb-4 text-sm text-zinc-600 print:hidden dark:text-zinc-400">
                The verified data behind the diagram, organized by PRISMA
                2020 checklist item. Draft your methods section in your own
                words from these facts; anything in [brackets] still needs
                recording in the app.
              </p>
              <div className="flex flex-col gap-5">
                {factSheet.map((s) => (
                  <div key={`${s.item}-${s.title}`}>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                      {s.item} · {s.title}
                    </p>
                    <dl className="flex flex-col gap-1">
                      {s.rows.map((r) => (
                        <div
                          key={r.label}
                          className="grid grid-cols-1 gap-x-4 gap-y-0.5 text-sm sm:grid-cols-[260px_1fr]"
                        >
                          <dt className="text-zinc-500 dark:text-zinc-400">
                            {r.label}
                          </dt>
                          <dd className="whitespace-pre-line tabular-nums text-zinc-800 dark:text-zinc-200">
                            {r.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {s.note && (
                      <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">
                        {s.note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
          <section className={section}>
            <h2 className="mb-3 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Identification per source
            </h2>
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  <th className="pb-2">Source</th>
                  <th className="pb-2 text-right">Hits reported</th>
                  <th className="pb-2 text-right">Imported</th>
                </tr>
              </thead>
              <tbody>
                {counts.perSource.map((s) => (
                  <tr key={s.name} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="py-2 text-zinc-800 dark:text-zinc-200">{s.name}</td>
                    <td className="py-2 text-right text-zinc-500">{s.rawHits ?? ""}</td>
                    <td className="py-2 text-right text-zinc-800 dark:text-zinc-200">{s.imported}</td>
                  </tr>
                ))}
                <tr className="border-t border-zinc-200 font-medium dark:border-zinc-700">
                  <td className="py-2 text-zinc-900 dark:text-zinc-50">Total</td>
                  <td />
                  <td className="py-2 text-right text-zinc-900 dark:text-zinc-50">
                    {counts.identified}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          {appraisalRows && appraisalRows.size > 0 && (
            <section className={section}>
              <h2 className="mb-1 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                Critical appraisal
              </h2>
              <p className="mb-3 text-sm text-zinc-600 print:hidden dark:text-zinc-400">
                {project.appraisal_instrument
                  ? `Instrument: ${project.appraisal_instrument}. `
                  : ""}
                Judgments per included study
                {appraisalIndependent
                  ? ", one appraisal per reviewer; cells with more than one verdict mark disagreement, and a study stays hidden until enough reviewers finished"
                  : ", one shared team appraisal"}
                . Appraisal is descriptive and never changes the
                selection counts above.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-zinc-300 text-left dark:border-zinc-700">
                      <th className="py-1.5 pr-3 font-medium text-zinc-500 dark:text-zinc-400">
                        Study
                      </th>
                      {data.appraisalQuestions.map((q, i) => (
                        <th
                          key={q.id}
                          title={q.label}
                          className="px-2 py-1.5 text-center font-medium text-zinc-500 dark:text-zinc-400"
                        >
                          Q{i + 1}
                        </th>
                      ))}
                      {appraisalScored && (
                        <th
                          title="Kitchenham and Charters score: Yes 1, Partly 0.5, No and Unclear 0, n/a left out"
                          className="px-2 py-1.5 text-center font-medium text-zinc-500 dark:text-zinc-400"
                        >
                          Score
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.records
                      .filter((r) => appraisalRows.has(r.id))
                      .sort((a, b) => a.title.localeCompare(b.title))
                      .map((r) => {
                        const row = appraisalRows.get(r.id)!;
                        return (
                          <tr
                            key={r.id}
                            className="border-b border-zinc-100 dark:border-zinc-800"
                          >
                            <td className="max-w-[26rem] truncate py-1.5 pr-3 text-zinc-800 dark:text-zinc-200">
                              {r.title}
                            </td>
                            {row.blinded ? (
                              <td
                                colSpan={
                                  data.appraisalQuestions.length +
                                  (appraisalScored ? 1 : 0)
                                }
                                className="px-2 py-1.5 text-center text-xs italic text-zinc-500 dark:text-zinc-400"
                              >
                                in progress ({row.completeSets} complete{" "}
                                {row.completeSets === 1
                                  ? "appraisal"
                                  : "appraisals"}
                                )
                              </td>
                            ) : (
                              row.cells.map((cell, i) => (
                                <td
                                  key={i}
                                  className={`px-2 py-1.5 text-center font-mono text-xs tabular-nums ${
                                    cell?.disagreement
                                      ? "bg-amber-50 font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                      : "text-zinc-700 dark:text-zinc-300"
                                  }`}
                                  title={
                                    cell?.disagreement
                                      ? "Reviewers disagree"
                                      : undefined
                                  }
                                >
                                  {cell
                                    ? cell.verdicts.map(verdictGlyph).join("/")
                                    : "—"}
                                </td>
                              ))
                            )}
                            {!row.blinded && appraisalScored && (
                              <td
                                className="px-2 py-1.5 text-center font-mono text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200"
                                title={
                                  row.score
                                    ? undefined
                                    : "Resolve reviewer disagreements to score"
                                }
                              >
                                {row.score ? formatScore(row.score) : "—"}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              <div className="mt-2 flex flex-col gap-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {data.appraisalQuestions.map((q, i) => (
                  <p key={q.id}>
                    Q{i + 1}: {q.label}
                  </p>
                ))}
                <p className="mt-1">
                  Y yes · P partly · N no · ? unclear · n/a not
                  applicable.
                  {appraisalScored &&
                    " Score follows Kitchenham and Charters (2007): Yes 1, Partly 0.5, No and Unclear 0, out of the questions that apply."}{" "}
                  Study notes are included in the CSV export below.
                </p>
              </div>
            </section>
          )}

          <section className={`${section} print:hidden`}>
            <h2 className="mb-1 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Exports
            </h2>
            <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
              The RIS and BibTeX files import directly into Zotero, Mendeley,
              or a LaTeX bibliography for full text reading and citing. The
              backup JSON contains the complete project; download one after
              every serious screening session.
              The concept matrix and excerpt CSVs live beside the matrix on
              the Synthesize page.
            </p>
            <div className="flex flex-wrap gap-2">
              <button onClick={exportBackup} className={exportBtn}>
                Full backup (JSON)
              </button>
              <button
                onClick={() => exportRis("ta")}
                disabled={counts.taIncluded === 0}
                className={exportBtn}
              >
                Included after title/abstract (RIS, {counts.taIncluded})
              </button>
              <button
                onClick={() => exportRis("ft")}
                disabled={counts.ftIncluded === 0}
                className={exportBtn}
              >
                Included after full text (RIS, {counts.ftIncluded})
              </button>
              <button
                onClick={() => exportBibtex("ta")}
                disabled={counts.taIncluded === 0}
                className={exportBtn}
              >
                Included after title/abstract (BibTeX, {counts.taIncluded})
              </button>
              <button
                onClick={() => exportBibtex("ft")}
                disabled={counts.ftIncluded === 0}
                className={exportBtn}
              >
                Included after full text (BibTeX, {counts.ftIncluded})
              </button>
              <button onClick={exportRecordsCsv} className={exportBtn}>
                All records (CSV)
              </button>
              <button onClick={exportLogCsv} className={exportBtn}>
                Screening log (CSV)
              </button>
              {appraisalRows && appraisalRows.size > 0 && (
                <button onClick={exportAppraisalCsv} className={exportBtn}>
                  Appraisal ({appraisalRows.size})
                </button>
              )}
            </div>
          </section>

          <section className={section}>
            <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                How SimpleSLR works
              </h2>
              <a
                href={`/references?from=report&project=${project.id}`}
                className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-800 print:hidden dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                Works cited
              </a>
            </div>
            <p className="mb-4 text-sm text-zinc-600 print:hidden dark:text-zinc-400">
              What this tool actually did in this review, so reviewers of
              your manuscript can verify the process. Only the procedures
              this review used are shown; cite SimpleSLR with the version
              date and reference the descriptions that apply. Each
              procedure follows published methodology; its sources are
              cited below and collected on the{" "}
              <a
                href={`/references?from=report&project=${project.id}`}
                className="underline underline-offset-2"
              >
                references page
              </a>
              .
            </p>
            <div className="flex flex-col gap-3 font-serif text-[14.5px] leading-7 text-zinc-700 dark:text-zinc-300">
              <div>
                <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                  Identification and deduplication
                </h3>
                <p>
                  Records enter from database exports (RIS, BibTeX, CSV),
                  citation searching, or manual entry, each carrying its
                  source. Duplicates are detected by DOI match or by
                  normalized title match corroborated by a shared author or
                  matching year, are reviewed by the team, and are merged
                  toward a single kept record.
                </p>
                <Sources projectId={project.id} ids={["rethlefsen2021"]} />
              </div>
              <div>
                <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                  Screening
                </h3>
                <p>
                  Two stages (title/abstract, then full text) against the
                  recorded inclusion criteria and the exclusion reasons
                  list. With independent screening on, each record requires
                  the configured number of independent opinions before a
                  team outcome exists; reviewers cannot see one another&apos;s
                  decisions until then, and disagreements are resolved after
                  discussion, with the resolution logged. Every opinion and
                  resolution is timestamped in the exportable screening log,
                  together with every later change or withdrawal of an
                  opinion, each AI prescreen removal and each human
                  overrule of one, recorded by database triggers that no
                  user can edit.
                  {(reliability?.ta || reliability?.ft) && (
                    <>
                      {" "}
                      Inter-rater reliability over the recorded independent
                      opinions appears in the selection process facts above,
                      as Cohen&apos;s kappa for two reviewers or Fleiss&apos;
                      kappa when more contributed; conflict resolutions never
                      enter the statistic.
                    </>
                  )}
                  {pilotSentence && (
                    <>
                      {" "}
                      {pilotSentence}
                    </>
                  )}
                </p>
                <Sources
                  projectId={project.id}
                  ids={[
                    "page2021",
                    "waffenschmidt2019",
                    ...(reliability?.ta || reliability?.ft || pilotSentence
                      ? ["cohen1960", "fleiss1971", "landiskoch1977"]
                      : []),
                    ...(pilotSentence ? ["kitchenham2007", "lefebvre2025"] : []),
                  ]}
                />
              </div>
              {usedPrescreen && (
                <div>
                  <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                    Automated prescreening
                  </h3>
                  <p>
                    Each unscreened title and abstract is judged by five
                    procedurally distinct prompts on fixed, prescribed
                    language models at temperature zero. A record is removed
                    only when all five votes conclude exclude, cite the same
                    criterion from the project&apos;s own list, and quote verbatim
                    evidence from the record&apos;s text, and a final adversarial
                    check finds no plausible eligible reading. Errors and
                    ambiguity default to human screening; removals are counted
                    on the PRISMA line for automation tools, remain visible
                    with their full vote record, and are restorable. A
                    validation mode replays the pipeline on human-screened
                    records to measure agreement before live use.
                  </p>
                  <Sources projectId={project.id} ids={["khraisha2024", "holst2025", "flemyng2025"]} />
                  <PromptDisclosure
                    title="the exact prompts"
                    intro={`Prompt version ${PRESCREEN_PROMPT_VERSION}, temperature 0${
                      (data?.prescreenModels.length ?? 0) > 0
                        ? `, models: ${data?.prescreenModels.join(", ")}`
                        : ""
                    }. These are the verbatim instruction texts sent to the models, with this project's research question and criteria exactly as recorded; bracketed placeholders mark where each record's own text is inserted.`}
                    prompts={prescreenPrompts}
                  />
                </div>
              )}
              {usedSnowball && (
                <div>
                  <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                    Citation searching
                  </h3>
                  <p>
                    Backward and forward snowballing from the included set
                    (Webster and Watson), via OpenAlex or database exports,
                    with per-seed provenance recorded. Papers already in the
                    corpus are consolidated onto their existing record rather
                    than duplicated, and identification counts follow the
                    PRISMA 2020 two-arm layout. Each paper&apos;s snowballing
                    round is tracked, and progress is measured against the
                    project&apos;s stopping rule: {ruleMethodsText(snowballRuleOf(project))}.
                  </p>
                  <Sources projectId={project.id} ids={["wohlin2014", "websterwatson2002"]} />
                </div>
              )}
              {usedSynthesis && (
                <div>
                  <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                    Synthesis
                  </h3>
                  <p>
                    Concept-centric coding in the Webster and Watson style:
                    passages are anchored verbatim to the source PDF, and the
                    concept matrix is built from those anchored excerpts.
                    {usedAiPass &&
                      " AI-suggested passages are quarantined until a researcher individually accepts or rejects each one, and suggested quotes are verified verbatim against the extracted text before they can appear."}
                  </p>
                  <Sources
                    projectId={project.id}
                    ids={[
                      "websterwatson2002",
                      "fain2025",
                      ...(usedAiPass ? ["holst2025", "flemyng2025"] : []),
                    ]}
                  />
                  {usedAiPass && (
                    <PromptDisclosure
                      title="the exact concept pass prompt"
                      intro="The verbatim system prompt of the optional AI concept pass, with this project's research question and criteria as recorded. The paper's extracted text, labeled by page, is sent as the user message alongside the vocabulary below."
                      prompts={aipassPrompts}
                    />
                  )}
                </div>
              )}
              {appraisalRows && appraisalRows.size > 0 && (
                <div>
                  <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                    Critical appraisal
                  </h3>
                  <p>
                    Following Kitchenham and Charters (2007, section
                    6.3), each study read in full is assessed against a
                    quality checklist
                    {project.appraisal_instrument
                      ? ` (${project.appraisal_instrument})`
                      : " defined by the team (name and cite the instrument it was adapted from)"}
                    , each question answered yes, partly, no, unclear or
                    not applicable.{" "}
                    {appraisalScored
                      ? "Answers are scored 1, 0.5 and 0 (unclear counts as 0, not applicable is left out) and reported as a score per study."
                      : "No overall score is computed, as the instrument advises; each criterion is reported."}{" "}
                    {appraisalIndependent
                      ? "Reviewers appraise independently; disagreements are shown side by side and resolved by discussion before a study is scored, and a study's judgments appear only once enough reviewers have finished."
                      : "The team records one shared appraisal per study."}{" "}
                    Quality is used to interpret and weigh the
                    findings, not to change which studies were
                    selected, so the selection counts above are
                    unaffected.
                  </p>
                  <Sources
                    projectId={project.id}
                    ids={[
                      "page2021",
                      ...(presetForInstrument(project.appraisal_instrument)
                        ?.refIds ?? ["kitchenham2007"]),
                    ]}
                  />
                </div>
              )}
              <div>
                <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                  Reporting
                </h3>
                <p>
                  The PRISMA 2020 flow diagram and the reporting fact sheet
                  above are computed from the recorded decisions, count only
                  settled team outcomes, and report optional features only
                  when they were actually used.
                </p>
                <Sources projectId={project.id} ids={["page2021", "page2021ee", "vombrocke2009"]} />
              </div>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
