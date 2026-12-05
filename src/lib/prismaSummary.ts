import type { ProjectDatabase, SearchConfig } from "./types";
import { generateQuery, hydrateConfig } from "./searchQuery";
import { modelLabel } from "./aiModels";
import { kappaPhrase, type KappaResult } from "./kappa";
import { ruleLabel, ruleMethodsText, type SnowballRule } from "./snowballRule";
import {
  KIND_LABELS,
  extractionProcessText,
  kappaText,
  percent,
  type ExtractionSummary,
} from "./extraction";
import type { ExtractionFieldKind } from "./types";

/**
 * The PRISMA reporting fact sheet: the verified numbers, dates,
 * strings, and settings behind the flow diagram, organized by PRISMA
 * 2020 checklist item. Deliberately NOT prose: researchers draft the
 * methods section in their own words from these facts, so the writing
 * stays theirs while the data stays exact. Gaps the team still has to
 * fill (a missing search date, an unrecorded search string) appear in
 * [brackets] so they are impossible to miss.
 */

/** Structural subset of the PRISMA page's per arm counters. */
export type SummaryArm = {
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
  /** Other methods besides citation searching (migration 0041 source
   * types); absent or zero when every other-methods record is a
   * snowballing hit. */
  websites?: number;
  organizations?: number;
};

export type SummaryCounts = {
  identified: number;
  db: SummaryArm;
  other: SummaryArm;
  perSource: {
    name: string;
    imported: number;
    rawHits: number | null;
    snowball: boolean;
  }[];
  taUndecided: number;
  taConflicts: number;
  ftUndecided: number;
  ftIncluded: number;
};

export type FactSheetInput = {
  searchConfig: Partial<SearchConfig> | null;
  databases: ProjectDatabase[];
  counts: SummaryCounts;
  memberCount: number;
  /** Preformatted date for the work-in-progress note. */
  asOf: string;
  /** Opinions required per record at each stage (1 = single screening). */
  requiredTa?: number;
  requiredFt?: number;
  /** Conflict resolutions recorded. */
  resolutionsCount?: number;
  /** Model ids used by the AI prescreen, when it removed anything. */
  prescreenModels?: string[];
  /** The recorded inclusion criteria text. */
  inclusionCriteria?: string | null;
  /** The exclusion reasons list, in position order. */
  reasonLabels?: string[];
  /** Inter-rater reliability per stage, when anything was dual screened. */
  reliability?: {
    ta: KappaResult | null;
    ft: KappaResult | null;
  };
  /** Methods sentence for the closed pilot screening rounds (0038). */
  pilot?: string | null;
  /** Research objective and question as recorded (Item 4). */
  researchObjective?: string | null;
  researchQuestion?: string | null;
  /** Registration and protocol (Item 24, migration 0029). */
  registration?: string | null;
  protocolUrl?: string | null;
  /** Snowballing stopping rule and how far the team got under it. */
  snowball?: { rule: SnowballRule; roundsRun: number; complete: boolean } | null;
  /** Synthesis coding usage (Item 9): concepts and excerpts recorded. */
  coding?: { concepts: number; excerpts: number } | null;
  /** Every AI step this review used, for disclosure. */
  ai?: AiUsage | null;
  /** Critical appraisal usage, when the review appraised anything. */
  appraisal?: {
    instrument: string | null;
    independent: boolean;
    /** Kitchenham and Charters scoring shown per study. */
    scored?: boolean;
    questionCount: number;
    appraised: number;
    included: number;
  } | null;
  /** Structured data extraction, when the review defined a form. */
  extraction?: {
    summary: ExtractionSummary;
    fields: {
      id: string;
      label: string;
      definition: string | null;
      kind: ExtractionFieldKind;
      options: string[];
    }[];
  } | null;
};

/**
 * What the tool's AI features actually did in this review, assembled
 * from the stored ledgers (prescreen votes and runs, concept
 * suggestions, the audit history). Null parts mean "never used".
 */
export type AiUsage = {
  prescreen: {
    /** Model ids as configured, and the versions the APIs reported. */
    models: string[];
    modelVersions: string[];
    promptVersions: string[];
    /** ISO dates of the first and last stored AI judgment. */
    firstDate: string | null;
    lastDate: string | null;
    /** Records currently removed by the prescreen. */
    removedNow: number;
    /** Records it removed that a person returned to screening (known
     * from the audit history, so only since migration 0029). */
    overruled: number | null;
    /** The most recent validation run, if one was recorded. */
    validation: {
      date: string;
      evaluated: number;
      humanIncluded: number;
      humanIncludedRemoved: number;
      wouldRemove: number;
    } | null;
  } | null;
  conceptPass: {
    models: string[];
    firstDate: string | null;
    lastDate: string | null;
    suggested: number;
    accepted: number;
    rejected: number;
    pending: number;
  } | null;
};

export type FactRow = { label: string; value: string };
export type FactSection = {
  /** PRISMA 2020 checklist item, e.g. "Item 6". */
  item: string;
  title: string;
  rows: FactRow[];
  note?: string;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-06-17" to "June 17, 2026", with no timezone surprises. */
export function formatLongDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return iso;
  const month = MONTHS[parseInt(m[2], 10) - 1];
  const day = parseInt(m[3], 10);
  if (!month || !day) return iso;
  return `${month} ${day}, ${m[1]}`;
}

/** Oxford comma join: "A", "A and B", "A, B, and C". */
export function listJoin(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

/** "1 record" / "3 records"; pass the irregular plural when needed. */
export function plural(
  count: number,
  singular: string,
  pluralForm?: string
): string {
  return `${count} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

function fieldsPhrase(cfg: SearchConfig): string {
  if (cfg.fields.fullRecord) return "all searchable fields of each record";
  const sel: string[] = [];
  if (cfg.fields.title) sel.push("title");
  if (cfg.fields.abstract) sel.push("abstract");
  if (cfg.fields.keywords) sel.push("keywords");
  if (sel.length === 0 || sel.length === 3) {
    return "title, abstract, and keywords";
  }
  return listJoin(sel);
}

function reasonsBreakdown(byReason: { label: string; count: number }[]): string {
  return byReason.map((r) => `${r.label}, n = ${r.count}`).join("; ");
}

function armRows(a: SummaryArm, auto: boolean): FactRow[] {
  const rows: FactRow[] = [{ label: "Records identified", value: String(a.identified) }];
  if (auto && a.autoExcluded > 0) {
    rows.push({
      label: "Removed before screening by the automated prescreen",
      value: String(a.autoExcluded),
    });
  }
  rows.push(
    { label: "Duplicate records removed", value: String(a.duplicates) },
    { label: "Records screened (title and abstract)", value: String(a.screened) },
    { label: "Records excluded at title and abstract", value: String(a.taExcluded) },
    { label: "Reports sought for retrieval", value: String(a.sought) },
    { label: "Reports not retrieved", value: String(a.notRetrieved) },
    { label: "Reports assessed for eligibility", value: String(a.assessed) },
    {
      label: "Reports excluded at full text",
      value:
        a.ftExcluded > 0 && a.ftExcludedByReason.length > 0
          ? `${a.ftExcluded} (${reasonsBreakdown(a.ftExcludedByReason)})`
          : String(a.ftExcluded),
    },
    { label: "Studies included", value: String(a.ftIncluded) }
  );
  return rows;
}

/** "citation searching", or "other methods" once websites or
 * organizations were searched too (PRISMA 2020 wording). */
function otherArmLabel(c: SummaryCounts): string {
  return (c.other.websites ?? 0) + (c.other.organizations ?? 0) > 0
    ? "other methods"
    : "citation searching";
}

export function buildPrismaFactSheet(input: FactSheetInput): FactSection[] {
  const c = input.counts;
  const cfg = hydrateConfig(input.searchConfig);
  const sections: FactSection[] = [];

  // ------------------------------------------------------------------
  // Item 4: objectives, only when recorded.
  // ------------------------------------------------------------------
  const objRows: FactRow[] = [];
  if (input.researchObjective?.trim()) {
    objRows.push({ label: "Research objective", value: input.researchObjective.trim() });
  }
  if (input.researchQuestion?.trim()) {
    objRows.push({ label: "Research question(s)", value: input.researchQuestion.trim() });
  }
  if (objRows.length > 0) {
    sections.push({ item: "Item 4", title: "Objectives", rows: objRows });
  }

  // ------------------------------------------------------------------
  // Item 5: eligibility criteria.
  // ------------------------------------------------------------------
  const critRows: FactRow[] = [];
  critRows.push(
    {
      label: "Inclusion criteria",
      value: input.inclusionCriteria?.trim() || "[not recorded yet]",
    },
    {
      label: "Exclusion criteria",
      value:
        (input.reasonLabels ?? []).length > 0
          ? (input.reasonLabels ?? [])
              .map((l, i) => `E${i + 1}: ${l}`)
              .join("; ")
          : "[no exclusion reasons recorded yet]",
    }
  );
  sections.push({
    item: "Item 5",
    title: "Eligibility criteria",
    rows: critRows,
  });

  // ------------------------------------------------------------------
  // Item 6: information sources.
  // ------------------------------------------------------------------
  const dbByName = new Map(input.databases.map((d) => [d.name, d]));
  const sources = c.perSource.filter((s) => !s.snowball);
  const searchedOnly = input.databases.filter(
    (d) => d.searched_on !== null && !sources.some((s) => s.name === d.name)
  );
  const srcRows: FactRow[] = [
    ...sources.map((s) => {
      const when = formatLongDate(dbByName.get(s.name)?.searched_on);
      const datePart = when ? `searched ${when}` : "[search date not recorded]";
      const countPart =
        s.rawHits !== null && s.rawHits !== s.imported
          ? `${plural(s.rawHits, "hit")}, ${s.imported} imported`
          : `${plural(s.imported, "record")} imported`;
      const platform = dbByName.get(s.name)?.platform?.trim();
      return {
        label: s.name,
        value: `${platform ? `via ${platform} · ` : ""}${datePart} · ${countPart}`,
      };
    }),
    ...searchedOnly.map((d) => ({
      label: d.name,
      value: `${d.platform?.trim() ? `via ${d.platform.trim()} · ` : ""}searched ${formatLongDate(d.searched_on)} · ${
        d.raw_hit_count !== null
          ? `${plural(d.raw_hit_count, "hit")}, none imported yet`
          : "no records imported yet"
      }`,
    })),
  ];
  const citations = c.other.backward + c.other.forward;
  if (citations > 0) {
    srcRows.push({
      label: "Citation searching",
      value: `backward and forward snowballing of included studies · ${plural(
        citations,
        "record"
      )} (${c.other.backward} from reference lists, ${c.other.forward} from citing works)`,
    });
  }
  if (input.snowball && (citations > 0 || input.snowball.roundsRun > 0)) {
    const s = input.snowball;
    const ran = `${s.roundsRun} ${s.roundsRun === 1 ? "round" : "rounds"} run`;
    srcRows.push({
      label: "Snowballing stopping rule",
      value: `${ruleLabel(s.rule)}: ${ruleMethodsText(s.rule)} · ${ran}${
        s.complete ? "" : ` · [snowballing not finished under this rule as of ${input.asOf}]`
      }`,
    });
  }
  if (srcRows.length === 0) {
    srcRows.push({
      label: "Sources",
      value: "[no searches or imports recorded yet]",
    });
  }
  sections.push({
    item: "Item 6",
    title: "Information sources",
    rows: srcRows,
  });

  // ------------------------------------------------------------------
  // Item 7: search strategy.
  // ------------------------------------------------------------------
  const searchString = generateQuery("custom", cfg);
  const stratRows: FactRow[] = [
    {
      label: "Search string",
      value:
        searchString ||
        "[not recorded yet; enter the search terms in the Discovery view]",
    },
    { label: "Fields searched", value: fieldsPhrase(cfg) },
  ];
  // PRISMA-S item 8: the exact string per database. A string pasted
  // after the search wins; otherwise the generated database syntax is
  // shown and flagged so the team confirms it is what they ran.
  for (const d of input.databases) {
    if (d.searched_on === null && !sources.some((x) => x.name === d.name)) {
      continue;
    }
    const asRun = d.search_string?.trim();
    const generated = searchString ? generateQuery(d.kind, cfg) : "";
    if (!asRun && !generated) continue;
    stratRows.push({
      label: `Search string as run in ${d.name}`,
      value: asRun
        ? asRun
        : `${generated} [generated by SimpleSLR; paste the string as run in Discovery if it was changed]`,
    });
  }
  const l = cfg.limits;
  if (l.yearFrom !== null || l.yearTo !== null) {
    stratRows.push({
      label: "Publication years",
      value:
        l.yearFrom !== null && l.yearTo !== null
          ? `${l.yearFrom} to ${l.yearTo}`
          : l.yearFrom !== null
            ? `${l.yearFrom} or later`
            : `${l.yearTo} or earlier`,
    });
  }
  if (l.languages.trim()) {
    stratRows.push({ label: "Languages", value: l.languages.trim() });
  }
  if (l.pubTypes.trim()) {
    stratRows.push({ label: "Publication types", value: l.pubTypes.trim() });
  }
  sections.push({ item: "Item 7", title: "Search strategy", rows: stratRows });

  // ------------------------------------------------------------------
  // Item 8: selection process.
  // ------------------------------------------------------------------
  const kTa = input.requiredTa ?? 1;
  const kFt = input.requiredFt ?? 1;
  const selRows: FactRow[] = [
    {
      label: "Review team",
      value: plural(input.memberCount, "reviewer"),
    },
    {
      label: "Independent opinions per record",
      value: `${kTa} at title and abstract · ${kFt} at full text`,
    },
  ];
  if (kTa > 1 || kFt > 1) {
    selRows.push({
      label: "Blinding",
      value:
        "individual decisions concealed until each record reached its required number of assessments",
    });
  }
  if (input.pilot) {
    selRows.push({ label: "Pilot of eligibility criteria", value: input.pilot });
  }
  if (input.reliability?.ta) {
    selRows.push({
      label: "Inter-rater reliability (title and abstract)",
      value: kappaPhrase(input.reliability.ta),
    });
  }
  if (input.reliability?.ft) {
    selRows.push({
      label: "Inter-rater reliability (full text)",
      value: kappaPhrase(input.reliability.ft),
    });
  }
  if ((input.resolutionsCount ?? 0) > 0) {
    selRows.push({
      label: "Conflicts resolved by discussion",
      value: String(input.resolutionsCount),
    });
  }
  const totalAuto = c.db.autoExcluded + c.other.autoExcluded;
  const ps = input.ai?.prescreen ?? null;
  if (totalAuto > 0 || ps) {
    const modelIds =
      ps && ps.models.length > 0 ? ps.models : (input.prescreenModels ?? []);
    const models =
      modelIds.length > 0
        ? listJoin(modelIds.map(modelLabel))
        : "large language models";
    const versions =
      ps && ps.modelVersions.length > 0
        ? ` (API-reported versions: ${ps.modelVersions.join(", ")})`
        : "";
    selRows.push({
      label: "Automation tool (AI prescreen)",
      value: `${plural(totalAuto, "record")} removed before human screening · ${models}${versions}, temperature 0${
        ps && ps.promptVersions.length > 0
          ? `, prompt version ${ps.promptVersions.join(", ")}`
          : ""
      } · removal requires unanimous votes citing the same recorded criterion with verbatim evidence, then a final plausibility check · the exact prompts are disclosed under How SimpleSLR works below`,
    });
    if (ps?.firstDate) {
      selRows.push({
        label: "AI prescreen used",
        value:
          ps.lastDate && ps.lastDate !== ps.firstDate
            ? `${formatLongDate(ps.firstDate)} to ${formatLongDate(ps.lastDate)}`
            : (formatLongDate(ps.firstDate) ?? ps.firstDate),
      });
    }
    selRows.push({
      label: "Human oversight of AI removals",
      value: `removed records are not screened by a person unless restored; every removal is listed with its votes in the records view${
        ps && ps.overruled !== null
          ? ` · ${plural(ps.overruled, "removal")} overruled by a reviewer and returned to human screening`
          : ""
      }`,
    });
    const v = ps?.validation;
    selRows.push({
      label: "AI prescreen validation",
      value: v
        ? `${formatLongDate(v.date)}: replayed on ${plural(v.evaluated, "human-screened record")}; it would have removed ${v.wouldRemove}, including ${v.humanIncludedRemoved} of the ${plural(v.humanIncluded, "record")} the team included`
        : "[no validation run recorded; run Validate on screened records in the AI prescreen before relying on it]",
    });
  }
  sections.push({
    item: "Item 8",
    title: "Selection process",
    rows: selRows,
  });

  // ------------------------------------------------------------------
  // Item 9: data collection process, when the team coded anything.
  // ------------------------------------------------------------------
  const cp = input.ai?.conceptPass ?? null;
  const ex = input.extraction ?? null;
  const exUsed = ex !== null && ex.fields.length > 0 && ex.summary.extracted > 0;
  if ((input.coding && input.coding.excerpts > 0) || cp || exUsed) {
    const dcRows: FactRow[] = [];
    if (exUsed && ex) {
      const sm = ex.summary;
      dcRows.push({
        label: "Data extraction",
        value: `${extractionProcessText(sm)} · ${sm.extracted} of ${plural(
          sm.included,
          "included study",
          "included studies"
        )} extracted on a form of ${plural(ex.fields.length, "field")}`,
      });
      const ag = sm.agreement;
      if (sm.mode === "independent" && ag && ag.overall !== null) {
        const kappas = ag.fields
          .filter((f) => f.kappa)
          .map((f) => {
            const label = ex.fields.find((x) => x.id === f.fieldId)?.label ?? "";
            const name = f.kappa!.statistic === "cohen" ? "Cohen's" : "Fleiss'";
            return `${label}: ${name} kappa ${kappaText(f.kappa)}`;
          });
        dcRows.push({
          label: "Agreement between extractors",
          value: `${percent(ag.overall)} of compared values matched before consensus, over ${plural(
            ag.studies,
            "study",
            "studies"
          )} extracted by ${ag.raters} reviewers${
            kappas.length > 0 ? ` · ${kappas.join("; ")} (Landis and Koch bands)` : ""
          }`,
        });
      }
    }
    if (input.coding) {
      dcRows.push({
        label: "Concept coding",
        value: `${plural(input.coding.concepts, "concept")}, ${plural(
          input.coding.excerpts,
          "verbatim excerpt"
        )} anchored to the source PDFs by the review team`,
      });
    }
    if (cp) {
      dcRows.push({
        label: "Automation tool (AI concept pass)",
        value: `${cp.models.length > 0 ? listJoin(cp.models.map(modelLabel)) : "a large language model"} suggested ${plural(
          cp.suggested,
          "passage"
        )}${
          cp.firstDate
            ? ` (${formatLongDate(cp.firstDate)}${
                cp.lastDate && cp.lastDate !== cp.firstDate
                  ? ` to ${formatLongDate(cp.lastDate)}`
                  : ""
              })`
            : ""
        } · each reviewed by a person: ${cp.accepted} accepted, ${cp.rejected} rejected, ${cp.pending} still pending · quotes verified verbatim against the PDF text; nothing enters the matrix unaccepted`,
      });
    }
    sections.push({
      item: "Item 9",
      title: "Data collection process",
      rows: dcRows,
    });
  }

  // ------------------------------------------------------------------
  // Item 10b: data items, when the review extracted structured data.
  // ------------------------------------------------------------------
  if (exUsed && ex) {
    sections.push({
      item: "Item 10b",
      title: "Data items",
      rows: [
        ...ex.fields.map((f) => ({
          label: f.label,
          value: `${f.definition?.trim() || "[no definition recorded]"} (${KIND_LABELS[
            f.kind
          ].toLowerCase()}${f.options.length > 0 ? `: ${f.options.join(", ")}` : ""})`,
        })),
        {
          label: "Missing or unclear information",
          value:
            "recorded as Not reported when a report did not give it; no values were imputed",
        },
      ],
    });
  }

  // ------------------------------------------------------------------
  // Item 11: critical appraisal, only when the review used it.
  // ------------------------------------------------------------------
  const ap = input.appraisal;
  if (ap && ap.questionCount > 0 && ap.appraised > 0) {
    sections.push({
      item: "Item 11",
      title: "Critical appraisal",
      rows: [
        {
          label: "Instrument",
          value: ap.instrument?.trim() || "team-defined question list",
        },
        {
          label: "Mode",
          value: ap.independent
            ? "independent, one appraisal per reviewer"
            : "one shared team appraisal per study",
        },
        { label: "Questions", value: String(ap.questionCount) },
        ...(ap.scored
          ? [
              {
                label: "Scoring",
                value:
                  "yes 1, partly 0.5, no and unclear 0 (Kitchenham and Charters 2007)",
              },
            ]
          : []),
        {
          label: "Studies appraised",
          value: `${ap.appraised} of ${plural(ap.included, "included study", "included studies")}`,
        },
      ],
    });
  }

  // ------------------------------------------------------------------
  // Item 16a: study selection results, per arm.
  // ------------------------------------------------------------------
  sections.push({
    item: "Item 16a",
    title: "Study selection · identified via databases",
    rows: armRows(c.db, true),
  });
  if (c.other.identified > 0) {
    sections.push({
      item: "Item 16a",
      title: `Study selection · identified via ${otherArmLabel(c)}`,
      rows: armRows(c.other, true),
    });
  }
  const totalRows: FactRow[] = [
    {
      label: "Studies included in the review",
      value:
        c.other.identified > 0
          ? `${c.ftIncluded} (${c.db.ftIncluded} via databases, ${c.other.ftIncluded} via ${otherArmLabel(c)})`
          : String(c.ftIncluded),
    },
  ];
  const unfinished = c.taUndecided + c.taConflicts + c.ftUndecided;
  sections.push({
    item: "Item 16a",
    title: "Total",
    rows: totalRows,
    note:
      unfinished > 0
        ? `[Screening is still in progress as of ${input.asOf}: ${plural(
            c.taUndecided,
            "record"
          )} undecided and ${c.taConflicts} in conflict at title and abstract, ${
            c.ftUndecided
          } awaiting a full text decision. These numbers are a live snapshot.]`
        : undefined,
  });

  // Item 17: study characteristics, when the review extracted data.
  if (exUsed && ex) {
    sections.push({
      item: "Item 17",
      title: "Study characteristics",
      rows: [
        {
          label: "Characteristics table",
          value: `${ex.summary.extracted} of ${plural(
            ex.summary.included,
            "included study",
            "included studies"
          )}, each cited, in the characteristics table on this page and its CSV export`,
        },
      ],
    });
  }

  // ------------------------------------------------------------------
  // Item 24: registration and protocol.
  // ------------------------------------------------------------------
  sections.push({
    item: "Item 24",
    title: "Registration and protocol",
    rows: [
      {
        label: "Registration",
        value:
          input.registration?.trim() ||
          "[not recorded; give the registry and number, or state that the review was not registered (Project settings)]",
      },
      {
        label: "Protocol",
        value:
          input.protocolUrl?.trim() ||
          "[not recorded; link the protocol, or state that none was prepared (Project settings)]",
      },
    ],
  });

  sections.push(aiUseSection(input));

  return sections;
}

/**
 * One row per review stage saying whether AI made or suggested
 * judgments there, as PRISMA-trAIce (Holst et al. 2025) and the
 * Cochrane, Campbell, JBI and CEE position statement on AI in evidence
 * synthesis (Flemyng et al. 2025, after RAISE) ask authors to report.
 * "No" rows are stated explicitly so the absence of AI is on record
 * too. Covers SimpleSLR's own features only.
 */
export function aiUseSection(input: FactSheetInput): FactSection {
  const ps = input.ai?.prescreen ?? null;
  const cp = input.ai?.conceptPass ?? null;
  const totalAuto = input.counts.db.autoExcluded + input.counts.other.autoExcluded;
  const usedPrescreen = ps !== null || totalAuto > 0;
  const psModels = ps?.models.length
    ? listJoin(ps.models.map(modelLabel))
    : "language models";
  const rows: FactRow[] = [
    {
      label: "Searching and identification",
      value: "no AI; searches run by the team, records imported from database exports or OpenAlex",
    },
    {
      label: "Deduplication",
      value: "no AI; rule-based DOI and normalized-title matching, confirmed by the team",
    },
    {
      label: "Title and abstract screening",
      value: usedPrescreen
        ? `AI used before human screening: the AI prescreen (${psModels}) removed ${plural(totalAuto, "record")} judged clearly ineligible; every remaining record was screened by people`
        : "no AI; every record screened by people",
    },
    {
      label: "Full text screening",
      value: "no AI; every report assessed by people",
    },
    {
      label: "Data extraction and coding",
      value: cp
        ? `AI suggested, people decided: the AI concept pass (${
            cp.models.length ? listJoin(cp.models.map(modelLabel)) : "a language model"
          }) proposed ${plural(cp.suggested, "passage")}; ${cp.accepted} accepted by a reviewer and marked as AI-suggested in the quotes export`
        : "no AI; all excerpts coded by people",
    },
    {
      label: "Quality appraisal",
      value: "no AI; judgments recorded by people",
    },
    {
      label: "Synthesis and writing",
      value: "no AI in SimpleSLR; the fact sheet is computed, not generated",
    },
  ];
  return {
    item: "AI use",
    title: "Use of AI in this review (PRISMA-trAIce, RAISE)",
    rows,
    note:
      usedPrescreen || cp
        ? "Covers SimpleSLR's own features only. Declare any AI used outside the tool (for example for writing or translation) yourself. Report limitations of the AI steps in the discussion (PRISMA-trAIce item D1)."
        : "Covers SimpleSLR's own features only. Declare any AI used outside the tool (for example for writing or translation) yourself.",
  };
}

/** Plain text rendering of the fact sheet, for the copy button. */
export function factSheetText(sections: FactSection[]): string {
  return sections
    .map((s) =>
      [
        `${s.item} · ${s.title}`,
        ...s.rows.map((r) => `  ${r.label}: ${r.value}`),
        ...(s.note ? [`  ${s.note}`] : []),
      ].join("\n")
    )
    .join("\n\n");
}
