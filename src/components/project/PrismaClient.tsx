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
import { citeNarrative, refById } from "@/lib/references";
import { Cite } from "@/components/MethodSources";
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
      Sources: <Cite ids={ids} projectId={projectId} />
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
  Concept,
  ExclusionReason,
  ExtractionField,
  ExtractionLogEntry,
  ExtractionStatus,
  ExtractionValue,
  ImportBatch,
  Profile,
  Project,
  ProjectDatabase,
  RecordRow,
  ScreeningDecision,
  ScreeningResolution,
  SourceType,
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
import CrossTabSection from "@/components/project/CrossTabSection";
import {
  STARTER_FORM,
  extractionAgreement,
  formatValue,
  studyExtraction,
  studyLabel,
  MODE_LABELS,
  type StudyExtraction,
} from "@/lib/extraction";
import {
  parsePrisma2020Csv,
  toPrisma2020Csv,
  type BoxLinks,
  type FlowInput,
} from "@/lib/prismaFlow";
import { FONT_SIZE, boxStyle, cornerRadius, layoutDiagram } from "@/lib/prismaLayout";
import { diagramPdf, interactiveHtml, type BoxLists } from "@/lib/prismaExport";
import PrismaDiagram, {
  BOX_LIST_HEADINGS,
  BoxRecordList,
} from "@/components/project/PrismaDiagram";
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
  /** Data extraction (migration 0044); empty before it. */
  extractionFields: ExtractionField[];
  extractionValues: ExtractionValue[];
  extractionStatuses: ExtractionStatus[];
  extractionLog: ExtractionLogEntry[];
  /** Concepts and which studies hold them (ticked or excerpted), for
   * the cross-tabulation. */
  concepts: Concept[];
  conceptMembership: { record_id: string; concept_id: string }[];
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
  /** Source types (migration 0041): registers sit in the databases arm,
   * websites and organizations in the other methods arm. */
  registers: number;
  websites: number;
  organizations: number;
};

/** Records behind a clickable diagram box, keyed by PRISMA2020 name. */
type BoxRecordRefs = Record<string, { id: string; note?: string | null }[]>;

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
  /** Identified records per database or register, for the diagram. */
  identBySource: { name: string; type: SourceType; n: number }[];
  boxRecords: BoxRecordRefs;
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
  // Source type per batch (0041): websites and organizations belong
  // to the other methods arm with citation searching.
  const dbById = new Map(d.databases.map((x) => [x.id, x]));
  const batchById = new Map(d.batches.map((b) => [b.id, b]));
  const typeOf = (r: RecordRow): SourceType | "citation" => {
    if (r.batch_id && snowballBatchIds.has(r.batch_id)) return "citation";
    const b = r.batch_id ? batchById.get(r.batch_id) : undefined;
    const src = b?.database_id ? dbById.get(b.database_id) : undefined;
    return src?.source_type ?? "database";
  };
  const isSnow = (r: RecordRow) => {
    const t = typeOf(r);
    return t === "citation" || t === "website" || t === "organization";
  };
  const sourceName = (r: RecordRow): string => {
    const b = r.batch_id ? batchById.get(r.batch_id) : undefined;
    if (!b) return "Unlinked imports";
    return b.database_id
      ? (dbById.get(b.database_id)?.name ?? "Removed database")
      : (b.source_label ?? "Unlinked imports");
  };
  const identBySource = new Map<string, { type: SourceType; n: number }>();
  const boxRecords: BoxRecordRefs = {
    duplicates: [],
    records_excluded: [],
    dbr_notretrieved_reports: [],
    dbr_excluded: [],
    other_notretrieved_reports: [],
    other_excluded: [],
    new_studies: [],
  };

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
    registers: 0,
    websites: 0,
    organizations: 0,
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
    const type = typeOf(r);
    arm.identified++;
    if (type === "citation") {
      if (r.batch_id && backwardBatchIds.has(r.batch_id)) arm.backward++;
      else arm.forward++;
    } else if (type === "website") arm.websites++;
    else if (type === "organization") arm.organizations++;
    else {
      if (type === "register") arm.registers++;
      const name = sourceName(r);
      const e = identBySource.get(name) ?? { type, n: 0 };
      e.n++;
      identBySource.set(name, e);
    }
    if (r.status === "duplicate") {
      arm.duplicates++;
      if (arm === db) boxRecords.duplicates.push({ id: r.id, note: "Duplicate record" });
      continue;
    }
    if (r.status === "prescreen_excluded") {
      // PRISMA 2020: "records marked as ineligible by automation
      // tools", removed before screening.
      arm.autoExcluded++;
      if (arm === db) {
        boxRecords.duplicates.push({ id: r.id, note: "Marked as ineligible by automation tool" });
      }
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
      if (arm === db) boxRecords.records_excluded.push({ id: r.id });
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
      boxRecords[arm === other ? "other_notretrieved_reports" : "dbr_notretrieved_reports"].push({ id });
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
      boxRecords[arm === other ? "other_excluded" : "dbr_excluded"].push({ id, note: label });
    } else if (o === "included") {
      ftIncluded++;
      arm.ftIncluded++;
      ftRecordIds.add(id);
      boxRecords.new_studies.push({ id });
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
    identBySource: [...identBySource.entries()].map(([name, v]) => ({ name, ...v })),
    boxRecords,
  };
}

/** The diagram's counts, in the PRISMA2020 template's terms. */
function flowInput(c: Counts, project: Project): FlowInput {
  const prevStudies = project.previous_studies ?? 0;
  return {
    previous:
      prevStudies > 0
        ? { studies: prevStudies, reports: project.previous_reports ?? prevStudies }
        : null,
    databases: c.identBySource
      .filter((s) => s.type !== "register")
      .map((s) => ({ name: s.name, n: s.n })),
    registers: c.identBySource
      .filter((s) => s.type === "register")
      .map((s) => ({ name: s.name, n: s.n })),
    duplicates: c.db.duplicates,
    automation: c.db.autoExcluded,
    // SimpleSLR removes records before screening only as duplicates or
    // by the AI prescreen.
    otherReasons: 0,
    screened: c.db.screened,
    screenedExcluded: c.db.taExcluded,
    dbSought: c.db.sought,
    dbNotRetrieved: c.db.notRetrieved,
    dbAssessed: c.db.assessed,
    dbExcluded: c.db.ftExcludedByReason,
    websites: c.other.websites,
    organizations: c.other.organizations,
    citations: c.other.backward + c.other.forward,
    otherSought: c.other.sought,
    otherNotRetrieved: c.other.notRetrieved,
    otherAssessed: c.other.assessed,
    otherExcluded: c.other.ftExcludedByReason,
    // Each record is one report of one study: SimpleSLR does not link
    // several reports to one study.
    newStudies: c.ftIncluded,
    newReports: c.ftIncluded,
  };
}

export default function PrismaClient({ project }: { project: Project }) {
  const [data, setData] = useState<Data | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  // Per-box links and hover text (0041), from a PRISMA2020 CSV import.
  const [links, setLinks] = useState<BoxLinks>(project.prisma_links ?? {});
  const [previous, setPrevious] = useState({
    studies: project.previous_studies ?? null,
    reports: project.previous_reports ?? null,
  });
  const [selectedBox, setSelectedBox] = useState<string | null>(null);
  const [csvMsg, setCsvMsg] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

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
      // Concepts for the cross-tabulation: a study holds a concept when
      // it is ticked in the matrix or has an excerpt for it.
      const [conceptRows, tagPairs, excerptPairs] = await Promise.all([
        fetchOptional<Concept>((f, t) =>
          supabase.from("concepts").select("*").eq("project_id", project.id).order("position").range(f, t)
        ),
        fetchOptional<{ record_id: string; concept_id: string }>((f, t) =>
          supabase.from("concept_tags").select("record_id, concept_id").eq("project_id", project.id).range(f, t)
        ),
        fetchOptional<{ record_id: string; concept_id: string }>((f, t) =>
          supabase.from("concept_excerpts").select("record_id, concept_id").eq("project_id", project.id).range(f, t)
        ),
      ]);
      // Data extraction tables arrive with migration 0044.
      const [extractionFields, extractionValues, extractionStatuses, extractionLog] =
        await Promise.all([
          fetchOptional<ExtractionField>((f, t) =>
            supabase.from("extraction_fields").select("*").eq("project_id", project.id).order("position").order("created_at").range(f, t)
          ),
          fetchOptional<ExtractionValue>((f, t) =>
            supabase.from("extraction_values").select("*").eq("project_id", project.id).order("updated_at").range(f, t)
          ),
          fetchOptional<ExtractionStatus>((f, t) =>
            supabase.from("extraction_status").select("*").eq("project_id", project.id).order("created_at").range(f, t)
          ),
          fetchOptional<ExtractionLogEntry>((f, t) =>
            supabase.from("extraction_log").select("*").eq("project_id", project.id).order("changed_at").range(f, t)
          ),
        ]);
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
        extractionFields: extractionFields ?? [],
        extractionValues: extractionValues ?? [],
        extractionStatuses: extractionStatuses ?? [],
        extractionLog: extractionLog ?? [],
        concepts: conceptRows ?? [],
        conceptMembership: [...(tagPairs ?? []), ...(excerptPairs ?? [])],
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
  const flow = counts
    ? flowInput(counts, {
        ...project,
        previous_studies: previous.studies,
        previous_reports: previous.reports,
      })
    : null;
  const diagram = flow ? layoutDiagram(flow) : null;
  const clickableBoxes = new Set(
    counts
      ? Object.entries(counts.boxRecords)
          .filter(([, refs]) => refs.length > 0)
          .map(([k]) => k)
      : []
  );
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
          extraction_fields: data.extractionFields,
          extraction_values: data.extractionValues,
          extraction_status: data.extractionStatuses,
          extraction_log: data.extractionLog,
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

  /** Each study's final extracted data as one line, for RIS N1 and BibTeX note. */
  function extractionNotes(): Map<string, string> {
    const out = new Map<string, string>();
    if (!data || !extractionStudies) return out;
    for (const { record, ex } of extractionStudies) {
      if (ex.state !== "final") continue;
      const parts = data.extractionFields
        .map((f, i) => [f.label, formatValue(ex.cells[i])] as const)
        .filter(([, v]) => v)
        .map(([l, v]) => `${l}: ${v}`);
      if (parts.length) out.set(record.id, `SimpleSLR extracted data. ${parts.join(". ")}`);
    }
    return out;
  }

  function exportRis(which: "ta" | "ft") {
    if (!data || !counts) return;
    const ids = which === "ta" ? counts.taRecordIds : counts.ftRecordIds;
    const recs = data.records.filter((r) => ids.has(r.id));
    downloadFile(
      `${base}-included-${which === "ta" ? "title-abstract" : "full-text"}.ris`,
      buildRis(recs, extractionNotes()),
      "application/x-research-info-systems"
    );
  }

  function exportBibtex(which: "ta" | "ft") {
    if (!data || !counts) return;
    const ids = which === "ta" ? counts.taRecordIds : counts.ftRecordIds;
    const recs = data.records.filter((r) => ids.has(r.id));
    downloadFile(
      `${base}-included-${which === "ta" ? "title-abstract" : "full-text"}.bib`,
      buildBibtex(recs, extractionNotes()),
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

  function exportExtractionCsv() {
    if (!data || !extractionStudies) return;
    const name = (uid: string) =>
      data.profiles.get(uid)?.display_name ??
      data.profiles.get(uid)?.email ??
      "Deleted user";
    const rows = extractionStudies.map(({ record: r, ex }) => [
      studyLabel(r.authors, r.year, r.title),
      r.title,
      r.authors,
      r.year,
      r.doi,
      ...(ex.state === "final"
        ? ex.cells.map((c) => formatValue(c))
        : data.extractionFields.map(() => "")),
      ex.state === "final" ? "final" : ex.state === "in_progress" ? "in progress" : "not extracted",
      ex.extractedBy.map(name).join("; "),
      ex.checkedBy.map(name).join("; "),
      ex.resolvedBy.map(name).join("; "),
    ]);
    downloadFile(
      `${base}-study-characteristics.csv`,
      buildCsv(
        [
          "study",
          "title",
          "authors",
          "year",
          "doi",
          ...data.extractionFields.map((f) => f.label),
          "status",
          "extracted by",
          "checked by",
          "resolved by",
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
    if (!diagram) return;
    const { boxes, arrows, width, height } = diagram;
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
    const fontSize = Math.max(6, Math.round(FONT_SIZE * 0.75 * scale * 10) / 10);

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
            color: "000000",
            width: 0.75,
            // Arrowhead only on the final segment of a polyline.
            endArrowType: i === pts.length - 2 ? "triangle" : "none",
          },
        });
      }
    }
    for (const b of boxes) {
      const st = boxStyle(b.kind);
      const hex = (c: string) => c.replace("#", "").toUpperCase();
      // Pill shapes for the titles and stage labels, as in PRISMA2020.
      const shape = st.round > 0 ? "roundRect" : "rect";
      const rectRadius = st.round > 0 ? S(cornerRadius(b)) : undefined;
      if (b.kind === "stage") {
        // Rotated stage band: swap width and height around the center.
        const cx = X(b.x) + S(b.w) / 2;
        const cy = Y(b.y) + S(b.h) / 2;
        slide.addText(b.lines[0], {
          x: cx - S(b.h) / 2,
          y: cy - S(b.w) / 2,
          w: S(b.h),
          h: S(b.w),
          rotate: 270,
          shape,
          rectRadius,
          fill: { color: hex(st.fill) },
          line: { type: "none" },
          fontSize,
          color: "000000",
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
        shape,
        rectRadius,
        fill: { color: hex(st.fill) },
        line: st.stroke ? { color: hex(st.stroke), width: 0.75 } : { type: "none" },
        fontSize,
        color: "000000",
        align: "center",
        valign: "middle",
        fontFace: "Helvetica",
        margin: 3,
      });
    }
    await pres.writeFile({ fileName: `${base}-prisma-diagram.pptx` });
  }

  /** The records behind each clickable box, for the lists and HTML. */
  function boxLists(): BoxLists {
    if (!counts || !data) return {};
    const byId = new Map(data.records.map((r) => [r.id, r]));
    const out: BoxLists = {};
    for (const [key, refs] of Object.entries(counts.boxRecords)) {
      out[key] = {
        heading: BOX_LIST_HEADINGS[key] ?? key,
        records: refs.flatMap(({ id, note }) => {
          const r = byId.get(id);
          return r
            ? [{ title: r.title, authors: r.authors, year: r.year, doi: r.doi, note }]
            : [];
        }),
      };
    }
    return out;
  }

  function exportPrismaCsv() {
    if (!flow) return;
    downloadFile(`${base}-PRISMA2020.csv`, toPrisma2020Csv(flow, links), "text/csv");
  }

  async function importPrismaCsv(file: File) {
    if (!flow) return;
    setCsvMsg(null);
    let parsed;
    try {
      parsed = parsePrisma2020Csv(await file.text(), flow);
    } catch (e) {
      setCsvMsg(e instanceof Error ? e.message : String(e));
      return;
    }
    const patch: Record<string, unknown> = { prisma_links: parsed.links };
    if (parsed.previous) {
      patch.previous_studies = parsed.previous.studies;
      patch.previous_reports = parsed.previous.reports;
    }
    const { error: upErr } = await createClient()
      .from("projects")
      .update(patch)
      .eq("id", project.id);
    if (upErr) {
      setCsvMsg(
        upErr.message.includes("prisma_links") || upErr.message.includes("previous_")
          ? "Run supabase/migrations/0041_prisma2020.sql in the Supabase SQL Editor first, then import again."
          : upErr.message
      );
      return;
    }
    setLinks(parsed.links);
    if (parsed.previous) setPrevious(parsed.previous);
    const n = Object.keys(parsed.links).length;
    const parts = [`Imported links or hover text for ${n} ${n === 1 ? "box" : "boxes"}.`];
    if (parsed.previous) {
      parts.push(`Previous review: ${parsed.previous.studies} studies.`);
    }
    if (parsed.differing.length > 0) {
      parts.push(
        `${parsed.differing.length} counts in the file differ from the records; the diagram keeps the counts computed from the records.`
      );
    }
    setCsvMsg(parts.join(" "));
  }

  function exportHtml() {
    if (!diagram) return;
    downloadFile(
      `${base}-prisma.html`,
      interactiveHtml({
        title: project.name,
        diagram,
        links,
        lists: boxLists(),
        date: stamp,
      }),
      "text/html"
    );
  }

  function exportPdf() {
    if (!diagram) return;
    const blob = new Blob([diagramPdf(diagram) as BlobPart], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${base}-prisma.pdf`;
    a.click();
    URL.revokeObjectURL(url);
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

  // Data extraction over the included set: final values only (the
  // team's, or the consensus after independent extraction).
  const extractionMode = project.extraction_mode ?? "single";
  const extractionStudies: { record: RecordRow; ex: StudyExtraction }[] | null =
    project.extraction_enabled === true &&
    data &&
    counts &&
    data.extractionFields.length > 0
      ? data.records
          .filter((r) => counts.ftRecordIds.has(r.id))
          .map((r) => ({
            record: r,
            ex: studyExtraction({
              mode: extractionMode,
              fields: data.extractionFields,
              values: data.extractionValues,
              statuses: data.extractionStatuses,
              recordId: r.id,
            }),
          }))
          .sort((a, b) =>
            studyLabel(a.record.authors, a.record.year, a.record.title).localeCompare(
              studyLabel(b.record.authors, b.record.year, b.record.title)
            )
          )
      : null;
  const extractionFinal = extractionStudies
    ? extractionStudies.filter((s) => s.ex.state === "final")
    : [];
  const extractionFinals = new Map<string, ExtractionValue>();
  for (const v of data?.extractionValues ?? []) {
    if (v.extractor_id === null) extractionFinals.set(`${v.record_id}:${v.field_id}`, v);
  }
  const extractionSummary =
    extractionStudies && data && counts
      ? {
          mode: extractionMode,
          fields: data.extractionFields.length,
          extracted: extractionFinal.length,
          included: counts.ftIncluded,
          checked: extractionFinal.filter((s) => s.ex.checkedBy.length > 0).length,
          pilotStudies: project.extraction_pilot_closed_at
            ? (project.extraction_pilot_studies ?? null)
            : null,
          corrections: data.extractionLog.filter(
            (l) => l.kind === "correction" && counts.ftRecordIds.has(l.record_id)
          ).length,
          resolutions: data.extractionLog.filter(
            (l) => l.kind === "resolution" && counts.ftRecordIds.has(l.record_id)
          ).length,
          agreement:
            extractionMode === "independent"
              ? extractionAgreement({
                  fields: data.extractionFields,
                  values: data.extractionValues,
                  statuses: data.extractionStatuses,
                  // Resolved studies only: everyone can read their
                  // values, so every reader computes the same figure.
                  recordIds: new Set(
                    extractionFinal.map((s) => s.record.id)
                  ),
                })
              : null,
        }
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
          extraction: extractionSummary
            ? { summary: extractionSummary, fields: data.extractionFields }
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
        number is computed live from the records and decisions, except a
        review update&apos;s previous-version counts, which are entered in
        Settings.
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
                <button onClick={exportPdf} className={exportBtn}>
                  Download PDF
                </button>
                <button
                  onClick={exportHtml}
                  className={exportBtn}
                  title="A standalone web page: hover over a box for its description, click it to list its records or open its link. Suitable for depositing with the paper, e.g. on OSF."
                >
                  Interactive HTML
                </button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-zinc-100 print:overflow-visible print:border-0 dark:border-zinc-800">
              {diagram && (
                <PrismaDiagram
                  diagram={diagram}
                  svgRef={svgRef}
                  links={links}
                  clickable={clickableBoxes}
                  selected={selectedBox}
                  onSelect={(k) => setSelectedBox(selectedBox === k ? null : k)}
                />
              )}
            </div>
            <p className="mt-2 text-sm text-zinc-600 print:hidden dark:text-zinc-400">
              Click a box to list its records. The PRISMA2020 CSV opens in the
              PRISMA2020 R package and Shiny app; importing one adds its links,
              hover text and previous-review counts to the diagram and keeps the
              counts computed from the records.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 print:hidden">
              <button onClick={exportPrismaCsv} className={exportBtn}>
                PRISMA2020 CSV
              </button>
              <button
                onClick={() => csvInputRef.current?.click()}
                className={exportBtn}
              >
                Import PRISMA2020 CSV
              </button>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) importPrismaCsv(f);
                }}
              />
              {csvMsg && (
                <span className="text-sm text-zinc-600 dark:text-zinc-400">{csvMsg}</span>
              )}
            </div>
            <Sources ids={["page2021", "haddaway2022"]} projectId={project.id} />
            {selectedBox && counts.boxRecords[selectedBox] && (
              <BoxRecordList
                heading={BOX_LIST_HEADINGS[selectedBox] ?? selectedBox}
                refs={counts.boxRecords[selectedBox]}
                records={data.records}
                onClose={() => setSelectedBox(null)}
              />
            )}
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
                    ` Score follows ${citeNarrative(refById("kitchenham2007"))}: Yes 1, Partly 0.5, No and Unclear 0, out of the questions that apply.`}{" "}
                  Study notes are included in the CSV export below.
                </p>
              </div>
            </section>
          )}


          {extractionStudies && extractionStudies.length > 0 && (
            <section className={section}>
              <h2 className="mb-1 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                Characteristics of included studies
              </h2>
              <p className="mb-3 text-sm text-zinc-600 print:hidden dark:text-zinc-400">
                Final extracted values per included study (
                {MODE_LABELS[extractionMode].toLowerCase()}).
                {extractionMode === "independent"
                  ? " A study appears once the team has resolved the independent extractions."
                  : ""}{" "}
                {extractionFinal.length} of {extractionStudies.length}{" "}
                {extractionStudies.length === 1 ? "study" : "studies"}{" "}
                extracted. The CSV export below holds the same table.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-zinc-300 text-left dark:border-zinc-700">
                      <th className="py-1.5 pr-3 font-medium text-zinc-500 dark:text-zinc-400">
                        Study
                      </th>
                      {data.extractionFields.map((f) => (
                        <th
                          key={f.id}
                          title={f.definition ?? undefined}
                          className="px-2 py-1.5 font-medium text-zinc-500 dark:text-zinc-400"
                        >
                          {f.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {extractionStudies.map(({ record: r, ex }) => (
                      <tr
                        key={r.id}
                        className="border-b border-zinc-100 align-top dark:border-zinc-800"
                      >
                        <td
                          className="whitespace-nowrap py-1.5 pr-3 text-zinc-800 dark:text-zinc-200"
                          title={r.title}
                        >
                          {studyLabel(r.authors, r.year, r.title)}
                        </td>
                        {ex.state === "final" ? (
                          ex.cells.map((c, i) => (
                            <td
                              key={i}
                              className={`px-2 py-1.5 text-zinc-700 dark:text-zinc-300 ${
                                data.extractionFields[i].kind === "long_text"
                                  ? "min-w-[16rem]"
                                  : ""
                              }`}
                            >
                              {formatValue(c) || "—"}
                            </td>
                          ))
                        ) : (
                          <td
                            colSpan={data.extractionFields.length}
                            className="px-2 py-1.5 text-xs italic text-zinc-500 dark:text-zinc-400"
                          >
                            {ex.state === "in_progress"
                              ? "extraction in progress"
                              : "not extracted yet"}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {extractionStudies && extractionFinal.length > 0 && (
            <CrossTabSection
              className={section}
              projectId={project.id}
              fields={data.extractionFields}
              finals={extractionFinals}
              concepts={data.concepts}
              membership={data.conceptMembership}
              studies={extractionFinal.map((s) => ({
                id: s.record.id,
                label: studyLabel(s.record.authors, s.record.year, s.record.title),
              }))}
              onDownload={(name, csv) => downloadFile(`${base}-${name}`, csv, "text/csv")}
            />
          )}

          <section className={`${section} print:hidden`}>
            <h2 className="mb-1 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Exports
            </h2>
            <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
              The RIS and BibTeX files import directly into Zotero, Mendeley,
              or a LaTeX bibliography for full text reading and citing. Each
              study&apos;s final extracted data goes with it as a note. The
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
              {extractionStudies && extractionFinal.length > 0 && (
                <button onClick={exportExtractionCsv} className={exportBtn}>
                  Study characteristics (CSV, {extractionFinal.length})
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
              {extractionSummary && extractionSummary.extracted > 0 && (
                <div>
                  <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                    Data extraction
                  </h3>
                  <p>
                    Following{" "}
                    <Cite
                      ids={["kitchenham2007"]}
                      narrative
                      location="section 6.4"
                      projectId={project.id}
                    />
                    , data are extracted from each included study on a
                    form the team defines around its review questions,
                    with a written definition for every field; information
                    a report does not give is recorded as not reported
                    rather than inferred.{" "}
                    {extractionSummary.pilotStudies
                      ? `The form was piloted on ${extractionSummary.pilotStudies} ${extractionSummary.pilotStudies === 1 ? "study" : "studies"} and refined before the remaining studies were extracted. `
                      : ""}
                    {extractionMode === "single"
                      ? "One reviewer extracts the data from each study."
                      : extractionMode === "checker"
                        ? "One reviewer extracts the data and a second reviewer checks it; every value the checker changes is logged as a correction."
                        : "Two or more reviewers extract the data independently and cannot see each other's values until they finish; the team then settles a consensus value for each disagreement, every settlement is logged, and agreement before consensus is reported (percentage agreement, and Cohen's or Fleiss' kappa for categorical fields)."}{" "}
                    The final values form the characteristics table of
                    the included studies.
                  </p>
                  <Sources
                    projectId={project.id}
                    ids={[
                      "kitchenham2007",
                      "page2021",
                      ...(data.extractionFields.some((f) =>
                        STARTER_FORM.some(
                          (p) => p.source.id === "bandara2015" && p.label === f.label
                        )
                      )
                        ? ["bandara2015"]
                        : []),
                      ...(extractionMode === "independent"
                        ? ["cohen1960", "fleiss1971", "landiskoch1977"]
                        : []),
                    ]}
                  />
                </div>
              )}
              {appraisalRows && appraisalRows.size > 0 && (
                <div>
                  <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                    Critical appraisal
                  </h3>
                  <p>
                    Following{" "}
                    <Cite
                      ids={["kitchenham2007"]}
                      narrative
                      location="section 6.3"
                      projectId={project.id}
                    />
                    , each study read in full is assessed against a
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
