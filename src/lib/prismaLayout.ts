/**
 * Geometry of the PRISMA 2020 flow diagram. One layout feeds the
 * on-screen SVG, the PowerPoint, PDF and interactive HTML exports, so
 * every format shows the same boxes. Column order and arrows follow the
 * PRISMA2020 R package (Haddaway et al., 2022): previous studies on the
 * left, databases and registers in the middle, other methods on the
 * right; a review update's previous studies join the new studies in a
 * "Total studies" box below them.
 */

import {
  databaseTotal,
  dbExcludedTotal,
  hasOtherArm,
  otherExcludedTotal,
  registerTotal,
  totalReports,
  totalStudies,
  type FlowInput,
} from "./prismaFlow";

export type Box = {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
  /** Render as a column header: shaded, centered, no border. */
  header?: boolean;
  /** Rotated stage band label (Identification / Screening / Included). */
  vertical?: boolean;
  /** PRISMA2020 data name of the box, for links, hover text and lists. */
  key?: string;
};

/** Polyline points; the arrowhead sits on the final point. */
export type Arrow = [number, number][];

export type Diagram = { boxes: Box[]; arrows: Arrow[]; width: number; height: number };

const LINE = 16;
const PAD = 10;
const GAP = 26;
const LANE_X = 14;
const LANE_W = 26;
const HEAD_H = 30;
const TOP = 16;
const MAX_LIST = 12;

export function wrapLine(line: string, maxChars: number): string[] {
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

type Unplaced = Omit<Box, "y">;

function mkBox(x: number, w: number, lines: string[], key?: string): Unplaced {
  // Word-wrap to the box width so long reason labels or source names
  // can never spill into a neighboring column.
  const maxChars = Math.max(12, Math.floor((w - PAD * 2) / 6.6));
  const wrapped = lines.flatMap((l) => wrapLine(l, maxChars));
  return { x, w, h: wrapped.length * LINE + PAD * 2, lines: wrapped, key };
}

/** Itemized lines under a total, capped so a box stays readable. */
function listLines(items: { label: string; n: number }[], more: string): string[] {
  const lines = items.slice(0, MAX_LIST).map((s) => `${s.label} (n = ${s.n})`);
  if (items.length > MAX_LIST) lines.push(more);
  return lines;
}

/**
 * The "Reports excluded" side box. A genuine zero reads as an explicit
 * n = 0 rather than a placeholder: all full text reports passing, or
 * none reaching the stage at all, are real reportable outcomes.
 */
function reportsExcludedLines(reasons: { label: string; count: number }[], total: number): string[] {
  if (total === 0) return ["Reports excluded (n = 0)"];
  return [
    `Reports excluded (n = ${total}):`,
    ...listLines(
      reasons.map((r) => ({ label: r.label, n: r.count })),
      "and more reasons"
    ),
  ];
}

function midX(b: { x: number; w: number }): number {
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

export function layoutDiagram(f: FlowInput): Diagram {
  const prev = f.previous;
  const other = hasOtherArm(f);
  // Widths shrink as columns are added so the diagram stays printable.
  const cols = 1 + (other ? 1 : 0) + (prev ? 0.75 : 0);
  const MAIN_W = cols > 1 ? 300 : 330;
  const SIDE_W = cols > 1 ? 240 : 300;
  const SPACE = cols > 1 ? 36 : 50;

  let x = LANE_X + LANE_W + 14;
  let PREV_X = 0;
  const PREV_W = 220;
  if (prev) {
    PREV_X = x;
    x += PREV_W + SPACE;
  }
  const MAIN_X = x;
  const S1_X = MAIN_X + MAIN_W + SPACE;
  x = S1_X + SIDE_W;
  let OTH_X = 0;
  let S2_X = 0;
  if (other) {
    OTH_X = x + SPACE;
    S2_X = OTH_X + MAIN_W + SPACE;
    x = S2_X + SIDE_W;
  }
  const width = x + 20;

  const newWord = prev ? "new " : "";
  const headers: Box[] = [
    {
      x: MAIN_X,
      y: TOP,
      w: S1_X + SIDE_W - MAIN_X,
      h: HEAD_H,
      lines: [`Identification of ${newWord}studies via databases and registers`],
      header: true,
    },
  ];
  if (prev) {
    headers.push({ x: PREV_X, y: TOP, w: PREV_W, h: HEAD_H, lines: ["Previous studies"], header: true });
  }
  if (other) {
    headers.push({
      x: OTH_X,
      y: TOP,
      w: S2_X + SIDE_W - OTH_X,
      h: HEAD_H,
      lines: [`Identification of ${newWord}studies via other methods`],
      header: true,
    });
  }

  const regs = registerTotal(f);
  const identRow: Unplaced[] = [
    mkBox(
      MAIN_X,
      MAIN_W,
      [
        "Records identified from:",
        `Databases (n = ${databaseTotal(f)})`,
        ...listLines(
          f.databases.map((d) => ({ label: d.name, n: d.n })),
          "and more databases"
        ),
        `Registers (n = ${regs})`,
        ...listLines(
          f.registers.map((d) => ({ label: d.name, n: d.n })),
          "and more registers"
        ),
      ],
      "database_results"
    ),
    mkBox(
      S1_X,
      SIDE_W,
      [
        "Records removed before screening:",
        `Duplicate records removed (n = ${f.duplicates})`,
        `Records marked as ineligible by automation tools (n = ${f.automation})`,
        `Records removed for other reasons (n = ${f.otherReasons})`,
      ],
      "duplicates"
    ),
  ];
  if (prev) {
    identRow.push(
      mkBox(
        PREV_X,
        PREV_W,
        [
          `Studies included in previous version of review (n = ${prev.studies})`,
          "",
          `Reports of studies included in previous version of review (n = ${prev.reports})`,
        ],
        "previous_studies"
      )
    );
  }
  if (other) {
    identRow.push(
      mkBox(
        OTH_X,
        MAIN_W,
        [
          "Records identified from:",
          `Websites (n = ${f.websites})`,
          `Organizations (n = ${f.organizations})`,
          `Citation searching (n = ${f.citations})`,
        ],
        "website_results"
      )
    );
  }

  const soughtRow: Unplaced[] = [
    mkBox(MAIN_X, MAIN_W, ["Reports sought for retrieval", `(n = ${f.dbSought})`], "dbr_sought_reports"),
    mkBox(S1_X, SIDE_W, ["Reports not retrieved", `(n = ${f.dbNotRetrieved})`], "dbr_notretrieved_reports"),
  ];
  const assessedRow: Unplaced[] = [
    mkBox(MAIN_X, MAIN_W, ["Reports assessed for eligibility", `(n = ${f.dbAssessed})`], "dbr_assessed"),
    mkBox(S1_X, SIDE_W, reportsExcludedLines(f.dbExcluded, dbExcludedTotal(f)), "dbr_excluded"),
  ];
  if (other) {
    soughtRow.push(
      mkBox(OTH_X, MAIN_W, ["Reports sought for retrieval", `(n = ${f.otherSought})`], "other_sought_reports"),
      mkBox(S2_X, SIDE_W, ["Reports not retrieved", `(n = ${f.otherNotRetrieved})`], "other_notretrieved_reports")
    );
    assessedRow.push(
      mkBox(OTH_X, MAIN_W, ["Reports assessed for eligibility", `(n = ${f.otherAssessed})`], "other_assessed"),
      mkBox(S2_X, SIDE_W, reportsExcludedLines(f.otherExcluded, otherExcludedTotal(f)), "other_excluded")
    );
  }

  // Without a previous version, the new studies are all studies.
  const incLines = prev
    ? [
        `New studies included in review (n = ${f.newStudies})`,
        `Reports of new included studies (n = ${f.newReports})`,
      ]
    : [
        `Studies included in review (n = ${f.newStudies})`,
        `Reports of included studies (n = ${f.newReports})`,
      ];
  const rows: Unplaced[][] = [
    identRow,
    [
      mkBox(MAIN_X, MAIN_W, [`Records screened (n = ${f.screened})`], "records_screened"),
      mkBox(S1_X, SIDE_W, [`Records excluded (n = ${f.screenedExcluded})`], "records_excluded"),
    ],
    soughtRow,
    assessedRow,
    [mkBox(MAIN_X, MAIN_W, incLines, "new_studies")],
  ];
  if (prev) {
    rows.push([
      mkBox(
        MAIN_X,
        MAIN_W,
        [
          `Total studies included in review (n = ${totalStudies(f)})`,
          `Reports of total included studies (n = ${totalReports(f)})`,
        ],
        "total_studies"
      ),
    ]);
  }

  // Row engine: each row's height accounts for EVERY box in it, so
  // nothing can overlap; boxes are vertically centered within a row.
  const placed: Box[][] = [];
  let y = TOP + HEAD_H + 18;
  for (const row of rows) {
    const rowH = Math.max(...row.map((b) => b.h));
    placed.push(row.map((b) => ({ ...b, y: y + (rowH - b.h) / 2 })));
    y += rowH + GAP;
  }
  const height = y - GAP + 20;

  const at = (row: number, bx: number): Box | undefined =>
    placed[row]?.find((b) => b.x === bx);
  const arrows: Arrow[] = [];
  const down = (a?: Box, b?: Box) => {
    if (a && b) arrows.push([[midX(a), a.y + a.h], [midX(b), b.y]]);
  };
  const right = (row: number, fromX: number, toX: number) => {
    const side = at(row, toX);
    if (side) arrows.push([[fromX, side.y + side.h / 2], [toX, side.y + side.h / 2]]);
  };
  for (let r = 0; r < 4; r++) down(at(r, MAIN_X), at(r + 1, MAIN_X));
  for (let r = 0; r < 4; r++) right(r, MAIN_X + MAIN_W, S1_X);
  if (other) {
    // Per the template, other methods have no screening boxes:
    // identified records go straight to retrieval.
    down(at(0, OTH_X), at(2, OTH_X));
    down(at(2, OTH_X), at(3, OTH_X));
    right(2, OTH_X + MAIN_W, S2_X);
    right(3, OTH_X + MAIN_W, S2_X);
    // The other methods arm merges into the included box.
    const oa = at(3, OTH_X);
    const inc = at(4, MAIN_X);
    if (oa && inc) {
      const my = inc.y + inc.h / 2;
      arrows.push([[midX(oa), oa.y + oa.h], [midX(oa), my], [inc.x + inc.w, my]]);
    }
  }
  if (prev) {
    down(at(4, MAIN_X), at(5, MAIN_X));
    const pb = at(0, PREV_X);
    const total = at(5, MAIN_X);
    if (pb && total) {
      const ty = total.y + total.h / 2;
      arrows.push([[midX(pb), pb.y + pb.h], [midX(pb), ty], [total.x, ty]]);
    }
  }

  const identBottom = Math.max(...placed[0].map((b) => b.y + b.h));
  const bands = stageBands(TOP, identBottom, placed[4][0].y - GAP / 2, height - 20);

  return {
    boxes: [...headers, ...bands, ...placed.flat()],
    arrows,
    width,
    height,
  };
}
