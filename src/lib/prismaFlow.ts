/**
 * The PRISMA 2020 flow diagram as data, in the box set of the PRISMA2020
 * R package and Shiny app (Haddaway et al., 2022,
 * https://doi.org/10.1002/cl2.1230). The CSV template below follows the
 * package's inst/extdata/PRISMA.csv, so a team can open SimpleSLR's
 * numbers in that tool, or bring its links and hover text back here.
 *
 * The template structure is adapted from PRISMA2020
 * (https://github.com/prisma-flowdiagram/PRISMA2020), MIT License:
 *
 * Copyright 2026 Neal R Haddaway
 *
 * Permission is hereby granted, free of charge, to any person obtaining
 * a copy of this software and associated documentation files (the
 * "Software"), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to
 * the following conditions:
 *
 * The above copyright notice and this permission notice shall be
 * included in all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
 * EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 * IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
 * CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 * TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

import { parseCsv } from "./csv";
import { buildCsv } from "./export";

/** Counts behind one diagram, computed from the records. */
export type FlowInput = {
  /** Review updates only: what the previous version included. */
  previous: { studies: number; reports: number } | null;
  databases: { name: string; n: number }[];
  registers: { name: string; n: number }[];
  duplicates: number;
  automation: number;
  otherReasons: number;
  screened: number;
  screenedExcluded: number;
  dbSought: number;
  dbNotRetrieved: number;
  dbAssessed: number;
  dbExcluded: { label: string; count: number }[];
  websites: number;
  organizations: number;
  citations: number;
  otherSought: number;
  otherNotRetrieved: number;
  otherAssessed: number;
  otherExcluded: { label: string; count: number }[];
  newStudies: number;
  newReports: number;
};

export type BoxLinks = Record<string, { url?: string; tooltip?: string }>;

const sum = (xs: { n?: number; count?: number }[]) =>
  xs.reduce((a, x) => a + (x.n ?? x.count ?? 0), 0);

export function databaseTotal(f: FlowInput): number {
  return sum(f.databases);
}
export function registerTotal(f: FlowInput): number {
  return sum(f.registers);
}
export function dbExcludedTotal(f: FlowInput): number {
  return sum(f.dbExcluded);
}
export function otherExcludedTotal(f: FlowInput): number {
  return sum(f.otherExcluded);
}
export function otherIdentified(f: FlowInput): number {
  return f.websites + f.organizations + f.citations;
}
export function hasOtherArm(f: FlowInput): boolean {
  return otherIdentified(f) > 0;
}
export function totalStudies(f: FlowInput): number {
  return f.newStudies + (f.previous?.studies ?? 0);
}
export function totalReports(f: FlowInput): number {
  return f.newReports + (f.previous?.reports ?? 0);
}

/**
 * One row of the PRISMA2020 CSV template: `data` is the variable name
 * the R package reads, `box` the diagram box it belongs to. Rows with
 * `data` null are the title and stage boxes.
 */
type TemplateRow = {
  data: string | null;
  node: string | null;
  box: string;
  description: string;
  boxtext: string;
  tooltips: string | null;
};

export const PRISMA2020_TEMPLATE: TemplateRow[] = [
  { data: null, node: "node4", box: "prevstud", description: "Grey title box; Previous studies", boxtext: "Previous studies", tooltips: "Grey title box; Previous studies" },
  { data: "previous_studies", node: "node5", box: "box1", description: "Studies included in previous version of review", boxtext: "Studies included in previous version of review", tooltips: "Studies included in previous version of review" },
  { data: "previous_reports", node: null, box: "box1", description: "Reports of studies included in previous version of review", boxtext: "Reports of studies included in previous version of review", tooltips: null },
  { data: null, node: "node6", box: "newstud", description: "Yellow title box; Identification of new studies via databases and registers", boxtext: "Identification of new studies via databases and registers", tooltips: "Yellow title box; Identification of new studies via databases and registers" },
  { data: "database_results", node: "node7", box: "box2", description: "Records identified from: Databases", boxtext: "Databases", tooltips: "Records identified from: Databases and Registers" },
  { data: "database_specific_results", node: null, box: "box2", description: "Records identified from: specific databases", boxtext: "Specific Databases", tooltips: null },
  { data: "register_results", node: null, box: "box2", description: "Records identified from: Registers", boxtext: "Registers", tooltips: null },
  { data: "register_specific_results", node: null, box: "box2", description: "Records identified from: specific registers", boxtext: "Specific Registers", tooltips: null },
  { data: null, node: "node16", box: "othstud", description: "Grey title box; Identification of new studies via other methods", boxtext: "Identification of new studies via other methods", tooltips: "Grey title box; Identification of new studies via other methods" },
  { data: "website_results", node: "node17", box: "box11", description: "Records identified from: Websites", boxtext: "Websites", tooltips: "Records identified from: Websites, Organisations and Citation Searching" },
  { data: "organisation_results", node: null, box: "box11", description: "Records identified from: Organisations", boxtext: "Organisations", tooltips: null },
  { data: "citations_results", node: null, box: "box11", description: "Records identified from: Citation searching", boxtext: "Citation searching", tooltips: null },
  { data: "duplicates", node: "node8", box: "box3", description: "Duplicate records", boxtext: "Duplicate records", tooltips: "Duplicate records" },
  { data: "excluded_automatic", node: null, box: "box3", description: "Records marked as ineligible by automation tools", boxtext: "Records marked as ineligible by automation tools", tooltips: null },
  { data: "excluded_other", node: null, box: "box3", description: "Records removed for other reasons", boxtext: "Records removed for other reasons", tooltips: null },
  { data: "records_screened", node: "node9", box: "box4", description: "Records screened (databases and registers)", boxtext: "Records screened", tooltips: "Records screened (databases and registers)" },
  { data: "records_excluded", node: "node10", box: "box5", description: "Records excluded (databases and registers)", boxtext: "Records excluded", tooltips: "Records excluded (databases and registers)" },
  { data: "dbr_sought_reports", node: "node11", box: "box6", description: "Reports sought for retrieval (databases and registers)", boxtext: "Reports sought for retrieval", tooltips: "Reports sought for retrieval (databases and registers)" },
  { data: "dbr_notretrieved_reports", node: "node12", box: "box7", description: "Reports not retrieved (databases and registers)", boxtext: "Reports not retrieved", tooltips: "Reports not retrieved (databases and registers)" },
  { data: "other_sought_reports", node: "node18", box: "box12", description: "Reports sought for retrieval (other)", boxtext: "Reports sought for retrieval", tooltips: "Reports sought for retrieval (other)" },
  { data: "other_notretrieved_reports", node: "node19", box: "box13", description: "Reports not retrieved (other)", boxtext: "Reports not retrieved", tooltips: "Reports not retrieved (other)" },
  { data: "dbr_assessed", node: "node13", box: "box8", description: "Reports assessed for eligibility (databases and registers)", boxtext: "Reports assessed for eligibility", tooltips: "Reports assessed for eligibility (databases and registers)" },
  { data: "dbr_excluded", node: "node14", box: "box9", description: "Reports excluded (databases and registers): [separate reasons and numbers using ; e.g. Reason1, xxx; Reason2, xxx; Reason3, xxx]", boxtext: "Reports excluded", tooltips: "Reports excluded (databases and registers)" },
  { data: "other_assessed", node: "node20", box: "box14", description: "Reports assessed for eligibility (other)", boxtext: "Reports assessed for eligibility", tooltips: "Reports assessed for eligibility (other)" },
  { data: "other_excluded", node: "node21", box: "box15", description: "Reports excluded (other): [separate reasons and numbers using ; e.g. Reason1, xxx; Reason2, xxx; Reason3, xxx]", boxtext: "Reports excluded", tooltips: "Reports excluded (other)" },
  { data: "new_studies", node: "node15", box: "box10", description: "New studies included in review", boxtext: "New studies included in review", tooltips: "New studies included in review" },
  { data: "new_reports", node: null, box: "box10", description: "Reports of new included studies", boxtext: "Reports of new included studies", tooltips: null },
  { data: "total_studies", node: "node22", box: "box16", description: "Total studies included in review", boxtext: "Total studies included in review", tooltips: "Total studies included in review" },
  { data: "total_reports", node: null, box: "box16", description: "Reports of total included studies", boxtext: "Reports of total included studies", tooltips: null },
  { data: null, node: "node1", box: "identification", description: "Blue identification box", boxtext: "Identification", tooltips: "Blue identification box" },
  { data: null, node: "node2", box: "screening", description: "Blue screening box", boxtext: "Screening", tooltips: "Blue screening box" },
  { data: null, node: "node3", box: "included", description: "Blue included box", boxtext: "Included", tooltips: "Blue included box" },
];

/** The PRISMA2020 data name that keys each clickable box. */
export const BOX_KEY: Record<string, string> = Object.fromEntries(
  PRISMA2020_TEMPLATE.filter((r) => r.data && r.node).map((r) => [r.box, r.data!])
);

/** Default hover text for a box key, from the template. */
export function defaultTooltip(key: string): string {
  return PRISMA2020_TEMPLATE.find((r) => r.data === key)?.tooltips ?? "";
}

/** "Name, n; Name, n", the template's format for itemized counts. */
function itemized(xs: { label: string; n: number }[]): string {
  return xs.map((x) => `${x.label.replace(/[;,]/g, " ")}, ${x.n}`).join("; ");
}

/** The value of every template variable, as the CSV `n` column holds it. */
export function prisma2020Values(f: FlowInput): Record<string, string> {
  const n = (v: number) => String(v);
  return {
    previous_studies: n(f.previous?.studies ?? 0),
    previous_reports: n(f.previous?.reports ?? 0),
    database_results: n(databaseTotal(f)),
    database_specific_results: itemized(f.databases.map((d) => ({ label: d.name, n: d.n }))),
    register_results: n(registerTotal(f)),
    register_specific_results: itemized(f.registers.map((d) => ({ label: d.name, n: d.n }))),
    website_results: n(f.websites),
    organisation_results: n(f.organizations),
    citations_results: n(f.citations),
    duplicates: n(f.duplicates),
    excluded_automatic: n(f.automation),
    excluded_other: n(f.otherReasons),
    records_screened: n(f.screened),
    records_excluded: n(f.screenedExcluded),
    dbr_sought_reports: n(f.dbSought),
    dbr_notretrieved_reports: n(f.dbNotRetrieved),
    other_sought_reports: n(f.otherSought),
    other_notretrieved_reports: n(f.otherNotRetrieved),
    dbr_assessed: n(f.dbAssessed),
    dbr_excluded: itemized(f.dbExcluded.map((r) => ({ label: r.label, n: r.count }))),
    other_assessed: n(f.otherAssessed),
    other_excluded: itemized(f.otherExcluded.map((r) => ({ label: r.label, n: r.count }))),
    new_studies: n(f.newStudies),
    new_reports: n(f.newReports),
    total_studies: n(totalStudies(f)),
    total_reports: n(totalReports(f)),
  };
}

const CSV_HEADER = ["data", "node", "box", "description", "boxtext", "tooltips", "url", "n"];

/**
 * The filled PRISMA2020 CSV template. The R package's
 * read.csv(...) |> PRISMA_data() and the Shiny app's upload read it
 * as is.
 */
export function toPrisma2020Csv(f: FlowInput, links: BoxLinks = {}): string {
  const values = prisma2020Values(f);
  const rows = PRISMA2020_TEMPLATE.map((r) => {
    const link = r.data ? links[r.data] : undefined;
    return [
      r.data ?? "NA",
      r.node ?? "NA",
      r.box,
      r.description,
      r.boxtext,
      link?.tooltip ?? r.tooltips ?? "NA",
      link?.url ?? "NA",
      r.data ? (values[r.data] ?? "0") : "0",
    ];
  });
  return buildCsv(CSV_HEADER, rows);
}

export type CsvImport = {
  links: BoxLinks;
  previous: { studies: number; reports: number } | null;
  /** Template variables whose count differs from SimpleSLR's; kept as computed. */
  differing: string[];
};

const isNa = (v: string | undefined) => !v || v.trim() === "" || v.trim() === "NA";

/**
 * Read a PRISMA2020 CSV. Counts SimpleSLR computes from the records are
 * never overwritten; the file contributes box links, hover text and the
 * previous review's counts. Template placeholder links (e.g.
 * "database_results.html") are skipped: only http(s) URLs are kept.
 */
export function parsePrisma2020Csv(text: string, current: FlowInput): CsvImport {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("The file has no rows.");
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const iData = col("data");
  const iTip = col("tooltips");
  const iUrl = col("url");
  const iN = col("n");
  if (iData < 0 || iN < 0) {
    throw new Error(
      "This is not a PRISMA2020 CSV: it needs the template's data and n columns."
    );
  }
  const values = prisma2020Values(current);
  const links: BoxLinks = {};
  const differing: string[] = [];
  let prevStudies: number | null = null;
  let prevReports: number | null = null;
  for (const r of rows.slice(1)) {
    const key = r[iData]?.trim();
    if (isNa(key)) continue;
    const tpl = PRISMA2020_TEMPLATE.find((t) => t.data === key);
    if (!tpl) continue;
    const url = iUrl >= 0 ? r[iUrl]?.trim() : undefined;
    const tip = iTip >= 0 ? r[iTip]?.trim() : undefined;
    const entry: { url?: string; tooltip?: string } = {};
    if (url && /^https?:\/\//i.test(url)) entry.url = url;
    if (!isNa(tip) && tip !== (tpl.tooltips ?? "")) entry.tooltip = tip;
    if (entry.url || entry.tooltip) links[key!] = entry;

    const raw = r[iN]?.trim() ?? "";
    const num = /^\d[\d,]*$/.test(raw) ? parseInt(raw.replace(/,/g, ""), 10) : null;
    if (key === "previous_studies") prevStudies = num;
    else if (key === "previous_reports") prevReports = num;
    else if (key === "total_studies" || key === "total_reports") continue;
    else if (!isNa(raw) && raw !== values[key!]) differing.push(key!);
  }
  const previous =
    prevStudies && prevStudies > 0
      ? { studies: prevStudies, reports: prevReports && prevReports > 0 ? prevReports : prevStudies }
      : null;
  return { links, previous, differing };
}
