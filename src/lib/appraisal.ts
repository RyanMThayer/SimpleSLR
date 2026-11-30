import type {
  AppraisalJudgment,
  AppraisalQuestion,
  AppraisalVerdict,
} from "./types";

/**
 * Critical appraisal summaries for the Report page. Descriptive only:
 * nothing here feeds back into screening outcomes or PRISMA counts.
 * Shared mode holds one team appraisal per study (appraiser_id null);
 * independent mode holds one row set per reviewer, and a study's
 * judgments stay blinded until enough reviewers finished, so early
 * readers of a live Report do not see half-formed disagreements.
 */

export const VERDICT_ORDER: AppraisalVerdict[] = ["yes", "no", "unclear", "na"];

export function verdictGlyph(v: AppraisalVerdict): string {
  switch (v) {
    case "yes":
      return "Y";
    case "no":
      return "N";
    case "unclear":
      return "?";
    case "na":
      return "n/a";
  }
}

export type AppraisalCell = {
  /** Unique verdicts in fixed order; never empty. */
  verdicts: AppraisalVerdict[];
  /** More than one distinct verdict among reviewers. */
  disagreement: boolean;
};

export type AppraisalRow = {
  recordId: string;
  /** Distinct reviewers who answered at least one question (0 = shared mode). */
  appraisers: number;
  /** Reviewers whose set is complete (every question answered). */
  completeSets: number;
  /** Independent mode only: hidden until enough complete sets exist. */
  blinded: boolean;
  /** One cell per question, null when unanswered. */
  cells: (AppraisalCell | null)[];
};

/**
 * How many complete appraisals unblind a study: two, or everyone the
 * project has when the team is smaller.
 */
export function unblindThreshold(memberCount: number): number {
  return Math.max(1, Math.min(2, memberCount));
}

/**
 * Build one report row per record that has any judgment. Questions
 * define the column order; records with no judgments produce no row.
 */
export function buildAppraisalRows(input: {
  questions: AppraisalQuestion[];
  judgments: AppraisalJudgment[];
  independent: boolean;
  memberCount: number;
}): Map<string, AppraisalRow> {
  const { questions, judgments, independent, memberCount } = input;
  const qIndex = new Map(questions.map((q, i) => [q.id, i]));
  const byRecord = new Map<string, AppraisalJudgment[]>();
  for (const j of judgments) {
    if (!qIndex.has(j.question_id)) continue;
    // Mode discipline: shared rows count in shared mode, reviewer
    // rows in independent mode; stale rows from a mode switch are
    // ignored rather than mixed.
    if (independent ? j.appraiser_id === null : j.appraiser_id !== null) {
      continue;
    }
    const list = byRecord.get(j.record_id) ?? [];
    list.push(j);
    byRecord.set(j.record_id, list);
  }

  const rows = new Map<string, AppraisalRow>();
  for (const [recordId, list] of byRecord) {
    const cells: (AppraisalCell | null)[] = questions.map(() => null);
    const byAppraiser = new Map<string, Set<string>>();
    for (const j of list) {
      const qi = qIndex.get(j.question_id)!;
      const cell = cells[qi] ?? { verdicts: [], disagreement: false };
      if (!cell.verdicts.includes(j.verdict)) cell.verdicts.push(j.verdict);
      cells[qi] = cell;
      if (j.appraiser_id) {
        const set = byAppraiser.get(j.appraiser_id) ?? new Set<string>();
        set.add(j.question_id);
        byAppraiser.set(j.appraiser_id, set);
      }
    }
    for (const cell of cells) {
      if (cell) {
        cell.verdicts.sort(
          (a, b) => VERDICT_ORDER.indexOf(a) - VERDICT_ORDER.indexOf(b)
        );
        cell.disagreement = cell.verdicts.length > 1;
      }
    }
    const completeSets = independent
      ? [...byAppraiser.values()].filter((s) => s.size === questions.length)
          .length
      : cells.every((c) => c !== null)
        ? 1
        : 0;
    rows.set(recordId, {
      recordId,
      appraisers: byAppraiser.size,
      completeSets,
      blinded: independent && completeSets < unblindThreshold(memberCount),
      cells,
    });
  }
  return rows;
}

/**
 * Starter checklists an owner can load in one click and then edit.
 * Both suit information systems and eGovernment reviews, where most
 * included studies are case studies, surveys, design science or
 * mixed methods rather than clinical trials. Each preset names the
 * instrument so the Report can cite it.
 */
export type AppraisalPreset = {
  id: string;
  name: string;
  /** Stored as the project's instrument and shown on the Report. */
  instrument: string;
  /** Reference ids (see references.ts) to cite in the manuscript. */
  refIds: string[];
  summary: string;
  questions: { label: string; guidance: string }[];
};

export const APPRAISAL_PRESETS: AppraisalPreset[] = [
  {
    id: "dyba2008",
    name: "IS / eGovernment empirical studies",
    instrument:
      "Dybå and Dingsøyr (2008) quality criteria, following Kitchenham and Charters (2007)",
    refIds: ["dyba2008", "kitchenham2007"],
    summary:
      "The 11 criteria widely reused in software engineering and IS reviews. Covers rigour, credibility and relevance for case studies, surveys, interviews and experiments.",
    questions: [
      {
        label:
          "Is the paper based on research, rather than a lessons-learned report based on expert opinion?",
        guidance:
          "Screening criterion. Position papers, opinion pieces and vendor reports usually answer No.",
      },
      {
        label: "Is there a clear statement of the aims of the research?",
        guidance:
          "Screening criterion. Look for explicit research questions, objectives or hypotheses.",
      },
      {
        label:
          "Is there an adequate description of the context in which the research was carried out?",
        guidance:
          "For eGovernment: country, level of government, agency, service, users and the technology involved.",
      },
      {
        label:
          "Was the research design appropriate to address the aims of the research?",
        guidance:
          "Does the method (case study, survey, design science, experiment, mixed methods) fit the question asked?",
      },
      {
        label:
          "Was the recruitment strategy appropriate to the aims of the research?",
        guidance:
          "How were organisations, cases, respondents or interviewees selected, and is that justified?",
      },
      {
        label:
          "Was there a control group or comparison with which to compare treatments?",
        guidance:
          "Mark n/a for designs where a comparison does not apply, such as most qualitative case studies.",
      },
      {
        label:
          "Was the data collected in a way that addressed the research issue?",
        guidance:
          "Data sources, instruments and procedures are described and suit the question.",
      },
      {
        label: "Was the data analysis sufficiently rigorous?",
        guidance:
          "Analysis steps are described; qualitative coding or statistical tests are explained and justified.",
      },
      {
        label:
          "Has the relationship between researcher and participants been adequately considered?",
        guidance:
          "Researcher role, bias and any involvement with the agency or vendor are acknowledged.",
      },
      {
        label: "Is there a clear statement of findings?",
        guidance:
          "Findings are explicit, linked to the aims, and their credibility and limitations are discussed.",
      },
      {
        label: "Is the study of value for research or practice?",
        guidance:
          "Contribution to theory, to policy or to practitioners in public administration is stated.",
      },
    ],
  },
  {
    id: "mmat2018",
    name: "Mixed methods studies (MMAT 2018)",
    instrument: "Mixed Methods Appraisal Tool (MMAT) version 2018, mixed methods category",
    refIds: ["hong2018"],
    summary:
      "The two MMAT screening questions plus the five criteria for mixed methods studies. MMAT advises against an overall score; report each criterion.",
    questions: [
      {
        label: "S1. Are there clear research questions?",
        guidance: "MMAT screening question.",
      },
      {
        label:
          "S2. Do the collected data allow the research questions to be addressed?",
        guidance:
          "MMAT screening question. If S1 or S2 is No or Unclear, MMAT says further appraisal may not be feasible.",
      },
      {
        label:
          "Is there an adequate rationale for using a mixed methods design to address the research question?",
        guidance: "MMAT 5.1",
      },
      {
        label:
          "Are the different components of the study effectively integrated to answer the research question?",
        guidance: "MMAT 5.2",
      },
      {
        label:
          "Are the outputs of the integration of qualitative and quantitative components adequately interpreted?",
        guidance: "MMAT 5.3",
      },
      {
        label:
          "Are divergences and inconsistencies between quantitative and qualitative results adequately addressed?",
        guidance: "MMAT 5.4",
      },
      {
        label:
          "Do the different components of the study adhere to the quality criteria of each tradition of the methods involved?",
        guidance: "MMAT 5.5",
      },
    ],
  },
];
