/**
 * The methodological literature SimpleSLR is built on. One source of
 * truth: the public /references page renders these groups, and the
 * Report page's methodology blocks cite them by id so a review team
 * can carry the citations into their manuscript.
 */

export type Reference = {
  /** Anchor on /references and the key features cite it by. */
  id: string;
  /**
   * What kind of work this is; it decides which parts of the APA 7
   * entry are set in italics.
   */
  kind: "article" | "conference" | "chapter" | "report" | "blog";
  /**
   * Every author in byline order, as "Surname Initials" (e.g.
   * "Page MJ", "Metzendorf M-I", "vom Brocke J"). The APA formatter
   * writes the list out and shortens it past 20 names.
   */
  authors: string[];
  /** A group author listed after the people, e.g. "PRISMA-S Group". */
  groupAuthor?: string;
  /**
   * Surnames for the in-text citation when the default "First et al."
   * would be ambiguous (APA 7, section 8.18), e.g. ["Page", "McKenzie"].
   */
  citeNames?: string[];
  year: number;
  /** Month and day for blog posts, e.g. "April 3". */
  date?: string;
  /** Sentence case, as APA 7 writes titles of works. */
  title: string;
  /** Text in parentheses after the title, e.g. "Version 2.3". */
  titleNote?: string;
  /** Journal (article), proceedings (conference), book (chapter) or blog name. */
  container?: string;
  volume?: string;
  issue?: string;
  /** Page range or article number, e.g. "37–46" or "e1230". */
  pages?: string;
  /** Editors of a book chapter, as "Surname Initials". */
  editors?: string[];
  publisher?: string;
  doi?: string;
  url?: string;
  /** What this source grounds inside SimpleSLR. */
  note: string;
};

export type ReferenceGroup = { title: string; refs: Reference[] };

export const REFERENCE_GROUPS: ReferenceGroup[] = [
  {
    title: "Reporting and process guidelines",
    refs: [
      {
        id: "page2021",
        kind: "article",
        authors: [
          "Page MJ", "McKenzie JE", "Bossuyt PM", "Boutron I", "Hoffmann TC",
          "Mulrow CD", "Shamseer L", "Tetzlaff JM", "Akl EA", "Brennan SE",
          "Chou R", "Glanville J", "Grimshaw JM", "Hróbjartsson A", "Lalu MM",
          "Li T", "Loder EW", "Mayo-Wilson E", "McDonald S", "McGuinness LA",
          "Stewart LA", "Thomas J", "Tricco AC", "Welch VA", "Whiting P",
          "Moher D",
        ],
        citeNames: ["Page", "McKenzie"],
        year: 2021,
        title:
          "The PRISMA 2020 statement: An updated guideline for reporting systematic reviews",
        container: "BMJ",
        volume: "372",
        pages: "n71",
        doi: "10.1136/bmj.n71",
        note: "The reporting standard behind the flow diagram, the fact sheet's checklist items, and the two-stage screening structure.",
      },
      {
        id: "page2021ee",
        kind: "article",
        authors: [
          "Page MJ", "Moher D", "Bossuyt PM", "Boutron I", "Hoffmann TC",
          "Mulrow CD", "Shamseer L", "Tetzlaff JM", "Akl EA", "Brennan SE",
          "Chou R", "Glanville J", "Grimshaw JM", "Hróbjartsson A", "Lalu MM",
          "Li T", "Loder EW", "Mayo-Wilson E", "McDonald S", "McGuinness LA",
          "Stewart LA", "Thomas J", "Tricco AC", "Welch VA", "Whiting P",
          "McKenzie JE",
        ],
        citeNames: ["Page", "Moher"],
        year: 2021,
        title:
          "PRISMA 2020 explanation and elaboration: Updated guidance and exemplars for reporting systematic reviews",
        container: "BMJ",
        volume: "372",
        pages: "n160",
        doi: "10.1136/bmj.n160",
        note: "Item-by-item guidance the Report page's fact sheet rows follow.",
      },
      {
        // Cited exactly as the PRISMA2020 authors ask
        // (https://prisma-flowdiagram.github.io/): no issue number.
        id: "haddaway2022",
        kind: "article",
        authors: ["Haddaway NR", "Page MJ", "Pritchard CC", "McGuinness LA"],
        year: 2022,
        title:
          "PRISMA2020: An R package and Shiny app for producing PRISMA 2020-compliant flow diagrams, with interactivity for optimised digital transparency and Open Synthesis",
        container: "Campbell Systematic Reviews",
        volume: "18",
        pages: "e1230",
        doi: "10.1002/cl2.1230",
        note: "The box set, CSV template and interactive export of the flow diagram follow the PRISMA2020 R package and Shiny app (MIT license), so a team can move its numbers between SimpleSLR and that tool.",
      },
      {
        id: "rethlefsen2021",
        kind: "article",
        authors: [
          "Rethlefsen ML", "Kirtley S", "Waffenschmidt S", "Ayala AP",
          "Moher D", "Page MJ", "Koffel JB",
        ],
        groupAuthor: "PRISMA-S Group",
        year: 2021,
        title:
          "PRISMA-S: An extension to the PRISMA statement for reporting literature searches in systematic reviews",
        container: "Systematic Reviews",
        volume: "10",
        pages: "Article 39",
        doi: "10.1186/s13643-020-01542-z",
        note: "Basis for recording the exact search string, fields, limits, per-database dates and hit counts on the Discovery page.",
      },
    ],
  },
  {
    title: "Literature reviews in information systems",
    refs: [
      {
        id: "websterwatson2002",
        kind: "article",
        authors: ["Webster J", "Watson RT"],
        year: 2002,
        title:
          "Analyzing the past to prepare for the future: Writing a literature review",
        container: "MIS Quarterly",
        volume: "26",
        issue: "2",
        pages: "xiii–xxiii",
        url: "https://aisel.aisnet.org/misq/vol26/iss2/3",
        note: "Source of the concept matrix used on the Synthesize page, and of backward and forward citation searching.",
      },
      {
        id: "vombrocke2009",
        kind: "conference",
        authors: [
          "vom Brocke J", "Simons A", "Niehaves B", "Riemer K", "Plattfaut R",
          "Cleven A",
        ],
        year: 2009,
        title:
          "Reconstructing the giant: On the importance of rigour in documenting the literature search process",
        container:
          "Proceedings of the 17th European Conference on Information Systems (ECIS 2009)",
        pages: "2206–2217",
        publisher: "Association for Information Systems",
        url: "https://aisel.aisnet.org/ecis2009/161/",
        note: "Argues that the literature search should be documented so that it can be reconstructed; basis for logging and exporting each search.",
      },
      {
        id: "bandara2015",
        kind: "article",
        authors: [
          "Bandara W", "Furtmueller E", "Gorbacheva E", "Miskon S",
          "Beekhuyzen J",
        ],
        year: 2015,
        title:
          "Achieving rigor in literature reviews: Insights from qualitative data analysis and tool-support",
        container: "Communications of the Association for Information Systems",
        volume: "37",
        pages: "Article 8",
        doi: "10.17705/1CAIS.03708",
        note: "Treats an IS literature review as qualitative analysis of the papers as data. The starter data extraction form reproduces its pre-coding scheme (Figure 2, p. 167): 14 dimensions the authors present as a base for most IS literature reviews, to be adapted, with each field defined as the authors describe it (pp. 168–169) and the categories they list for research methodology and epistemology (p. 168). Its call for coding checks between at least two researchers (p. 165) backs independent dual extraction. The concept matrix follows its guidance on coding: parent and child categories built in axial coding (p. 170), a codebook of category names, definitions or rules for assigning codes, and examples, tested by two or more coders for inter-coder agreement before full coding and revised until coding is consistent (p. 177), and dated memos, standalone as a project diary or linked to a concept or a paper (Appendix C, p. 201).",
      },
    ],
  },
  {
    title: "Writing the review",
    refs: [
      {
        id: "fain2025",
        kind: "blog",
        authors: ["Fain JA"],
        year: 2025,
        date: "April 3",
        title: "How to write a systematic literature review",
        container: "Sage Perspectives",
        url: "https://www.sagepub.com/explore-our-content/blogs/posts/sage-perspectives/2025/04/03/how-to-write-a-systematic-literature-review",
        note: "A current walkthrough recommending a priori criteria and matrix tables for extraction.",
      },
    ],
  },
  {
    title: "Citation searching",
    refs: [
      {
        id: "wohlin2014",
        kind: "conference",
        authors: ["Wohlin C"],
        year: 2014,
        title:
          "Guidelines for snowballing in systematic literature studies and a replication in software engineering",
        container:
          "Proceedings of the 18th International Conference on Evaluation and Assessment in Software Engineering (EASE 2014)",
        pages: "1–10",
        publisher: "ACM",
        doi: "10.1145/2601248.2601268",
        note: "The backward/forward snowballing procedure the Snowball page records seed by seed with provenance. Wohlin iterates until no new papers surface; the tool records each round and leaves the stopping decision to the review team.",
      },
    ],
  },
  {
    title: "Screening and reliability",
    refs: [
      {
        id: "waffenschmidt2019",
        kind: "article",
        authors: [
          "Waffenschmidt S", "Knelangen M", "Sieben W", "Bühn S", "Pieper D",
        ],
        year: 2019,
        title:
          "Single screening versus conventional double screening for study selection in systematic reviews: A methodological systematic review",
        container: "BMC Medical Research Methodology",
        volume: "19",
        pages: "Article 132",
        doi: "10.1186/s12874-019-0782-0",
        note: "Reports evidence that single-reviewer screening misses eligible studies, which motivates independent dual screening.",
      },
      {
        id: "cohen1960",
        kind: "article",
        authors: ["Cohen J"],
        year: 1960,
        title: "A coefficient of agreement for nominal scales",
        container: "Educational and Psychological Measurement",
        volume: "20",
        issue: "1",
        pages: "37–46",
        doi: "10.1177/001316446002000104",
        note: "Cohen's kappa, reported for two-reviewer screening.",
      },
      {
        id: "fleiss1971",
        kind: "article",
        authors: ["Fleiss JL"],
        year: 1971,
        title: "Measuring nominal scale agreement among many raters",
        container: "Psychological Bulletin",
        volume: "76",
        issue: "5",
        pages: "378–382",
        doi: "10.1037/h0031619",
        note: "Fleiss' kappa, reported when more than two reviewers screen.",
      },
      {
        id: "landiskoch1977",
        kind: "article",
        authors: ["Landis JR", "Koch GG"],
        year: 1977,
        title: "The measurement of observer agreement for categorical data",
        container: "Biometrics",
        volume: "33",
        issue: "1",
        pages: "159–174",
        doi: "10.2307/2529310",
        note: "The interpretation bands (slight to almost perfect) shown beside kappa values.",
      },
      {
        id: "lefebvre2025",
        kind: "chapter",
        authors: [
          "Lefebvre C", "Glanville J", "Briscoe S", "Featherstone R",
          "Littlewood A", "Metzendorf M-I", "Noel-Storr A", "Paynter R",
          "Rader T", "Thomas J", "Wieland LS",
        ],
        year: 2025,
        title: "Chapter 4: Searching for and selecting studies",
        titleNote: "last updated March 2025",
        editors: [
          "Higgins JPT", "Thomas J", "Chandler J", "Cumpston M", "Li T",
          "Page MJ", "Welch VA",
        ],
        container: "Cochrane handbook for systematic reviews of interventions",
        volume: "Version 6.5.1",
        publisher: "Cochrane",
        url: "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-04#section-4-6-4",
        note: "Section 4.6.4: pilot test the eligibility criteria on a sample of reports to refine them, train the screeners and check that more than one person applies them consistently. The basis of the pilot screening round.",
      },
    ],
  },
  {
    title: "Quality appraisal and data extraction",
    refs: [
      {
        id: "kitchenham2007",
        kind: "report",
        authors: ["Kitchenham B", "Charters S"],
        year: 2007,
        title:
          "Guidelines for performing systematic literature reviews in software engineering",
        titleNote: "Version 2.3; EBSE Technical Report EBSE-2007-01",
        publisher: "Keele University and Durham University",
        url: "https://legacyfileshare.elsevier.com/promis_misc/525444systematicreviewsguide.pdf",
        note: "The SLR guideline used across software engineering and IS. Quality appraisal follows its section 6.3: a quality checklist per study, answered Yes / Partly / No and scored 1 / 0.5 / 0, used to interpret and weigh findings rather than to change which studies were selected. The starter exclusion reasons follow sections 6.2.1 and 6.2.2: criteria based on the research question, and the practical criteria of language, date of publication and research design. The pilot screening round follows sections 6.2.1 and 6.2.3: pilot the inclusion and exclusion criteria so they can be reliably interpreted, and measure agreement between reviewers with Cohen's kappa. Data extraction follows section 6.4: a form designed around the review questions, with a space for notes among its standard information (6.4.2), piloted on a sample of studies, extraction by one reviewer, by an extractor and a checker, or independently by two or more reviewers with disagreements resolved by consensus and recorded, and the extracted data tabulated (section 6.5.1).",
      },
      {
        id: "dyba2008",
        kind: "article",
        authors: ["Dybå T", "Dingsøyr T"],
        year: 2008,
        title:
          "Empirical studies of agile software development: A systematic review",
        container: "Information and Software Technology",
        volume: "50",
        issue: "9–10",
        pages: "833–859",
        doi: "10.1016/j.infsof.2008.01.006",
        note: "The 11 quality criteria behind the IS / eGovernment appraisal preset.",
      },
      {
        id: "hong2018",
        kind: "article",
        authors: [
          "Hong QN", "Fàbregues S", "Bartlett G", "Boardman F", "Cargo M",
          "Dagenais P", "Gagnon M-P", "Griffiths F", "Nicolau B",
          "O'Cathain A", "Rousseau M-C", "Vedel I", "Pluye P",
        ],
        year: 2018,
        title:
          "The Mixed Methods Appraisal Tool (MMAT) version 2018 for information professionals and researchers",
        container: "Education for Information",
        volume: "34",
        issue: "4",
        pages: "285–291",
        doi: "10.3233/EFI-180221",
        note: "The MMAT criteria behind the mixed methods appraisal preset, and its advice to report criteria rather than one overall score.",
      },
    ],
  },
  {
    title: "Automated screening",
    refs: [
      {
        id: "khraisha2024",
        kind: "article",
        authors: [
          "Khraisha Q", "Put S", "Kappenberg J", "Warraitch A", "Hadfield K",
        ],
        year: 2024,
        title:
          "Can large language models replace humans in systematic reviews? Evaluating GPT-4's efficacy in screening and extracting data from peer-reviewed and grey literature in multiple languages",
        container: "Research Synthesis Methods",
        volume: "15",
        issue: "4",
        pages: "616–626",
        doi: "10.1002/jrsm.1715",
        note: "Reports that LLM screening is feasible but error-prone. Accordingly, the prescreen removes records only on unanimous, evidence-cited votes and leaves all other decisions to human reviewers.",
      },
      {
        id: "holst2025",
        kind: "article",
        authors: [
          "Holst D", "Moenck K", "Koch J", "Schmedemann O", "Schüppstuhl T",
        ],
        year: 2025,
        title:
          "Transparent reporting of AI in systematic literature reviews: Development of the PRISMA-trAIce checklist",
        container: "JMIR AI",
        volume: "4",
        pages: "e80247",
        doi: "10.2196/80247",
        note: "The PRISMA 2020 extension for reporting AI use that the Report's Use of AI section follows: tool, version and dates, stage and task, prompts and parameters, human oversight, validation results, and AI-versus-human decisions in the flow diagram.",
      },
      {
        id: "flemyng2025",
        kind: "article",
        authors: [
          "Flemyng E", "Noel-Storr A", "Macura B", "Gartlehner G", "Thomas J",
          "Meerpohl JJ", "Jordan Z", "Minx J", "Eisele-Metzger A", "Hamel C",
          "Jemioło P", "Porritt K", "Grainger M",
        ],
        year: 2025,
        title:
          "Position statement on artificial intelligence (AI) use in evidence synthesis across Cochrane, the Campbell Collaboration, JBI, and the Collaboration for Environmental Evidence 2025",
        container: "JBI Evidence Synthesis",
        volume: "23",
        issue: "11",
        pages: "2162–2166",
        doi: "10.11124/JBIES-25-00480",
        note: "Joint position statement, based on the RAISE recommendations, that any AI use which makes or suggests judgments be reported with names, versions and dates, the steps affected, how outputs were verified, and limitations. The Report therefore states for each stage whether AI was used.",
      },
    ],
  },
];

const byId = new Map(
  REFERENCE_GROUPS.flatMap((g) => g.refs).map((r) => [r.id, r])
);

/** Look up a reference by id; throws if the id is unknown. */
export function refById(id: string): Reference {
  const r = byId.get(id);
  if (!r) throw new Error(`Unknown reference id: ${id}`);
  return r;
}

/* ------------------------------------------------------------------ */
/* APA 7 formatting. Every citation in SimpleSLR goes through these    */
/* functions, so the reference list, the Sources under features and    */
/* the in-text citations always agree.                                  */
/* ------------------------------------------------------------------ */

function surname(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length < 2 ? name.trim() : parts.slice(0, -1).join(" ");
}

/** "Page MJ" -> "Page, M. J."; "Metzendorf M-I" -> "Metzendorf, M.-I." */
export function apaName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name.trim();
  const initials = parts.pop() as string;
  const formatted = initials
    .split("-")
    .map((chunk) => chunk.split("").map((c) => `${c}.`).join(" "))
    .join("-");
  return `${parts.join(" ")}, ${formatted}`;
}

/** "Higgins JPT" -> "J. P. T. Higgins", as APA writes editors. */
function apaEditorName(name: string): string {
  const [last, initials] = apaName(name).split(", ");
  return initials ? `${initials} ${last}` : last;
}

/**
 * The author list of a reference entry (APA 7, section 9.8): up to 20
 * names with "&" before the last; from 21 on, the first 19, an
 * ellipsis, and the final name.
 */
export function apaAuthorList(r: Pick<Reference, "authors" | "groupAuthor">): string {
  const names = r.authors.map(apaName);
  if (r.groupAuthor) names.push(r.groupAuthor);
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]}, & ${names[1]}`;
  if (names.length <= 20) {
    return `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
  }
  return `${names.slice(0, 19).join(", ")}, . . . ${names[names.length - 1]}`;
}

function editorList(editors: string[]): string {
  const names = editors.map(apaEditorName);
  const list =
    names.length === 1
      ? names[0]
      : names.length === 2
        ? `${names[0]} & ${names[1]}`
        : `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
  return `${list} (${names.length === 1 ? "Ed." : "Eds."})`;
}

/** The link printed at the end of the entry: the DOI as a URL, else the URL. */
export function referenceLink(r: Reference): string | undefined {
  return r.doi ? `https://doi.org/${r.doi}` : r.url;
}

/** A run of entry text; italic runs are set in italics, link runs are links. */
export type ApaSegment = { text: string; italic?: boolean; link?: boolean };

function endWithPeriod(text: string): string {
  return /[.?!]$/.test(text) ? text : `${text}.`;
}

/**
 * A reference as an APA 7 entry, split into runs so the plain-text and
 * the rendered versions come from the same code.
 */
export function apaSegments(r: Reference): ApaSegment[] {
  const out: ApaSegment[] = [];
  const add = (text: string, italic = false) => out.push({ text, italic });
  const date = r.date ? `${r.year}, ${r.date}` : `${r.year}`;
  add(`${endWithPeriod(apaAuthorList(r))} (${date}). `);
  const note = r.titleNote ? ` (${r.titleNote})` : "";

  switch (r.kind) {
    case "article": {
      add(`${endWithPeriod(r.title)} `);
      add(`${r.container}${r.volume ? `, ${r.volume}` : ""}`, true);
      add(`${r.issue ? `(${r.issue})` : ""}${r.pages ? `, ${r.pages}` : ""}.`);
      break;
    }
    case "conference": {
      add(`${r.title}${note}. In `);
      add(r.container ?? "", true);
      add(`${r.pages ? ` (pp. ${r.pages})` : ""}.${r.publisher ? ` ${r.publisher}.` : ""}`);
      break;
    }
    case "chapter": {
      add(`${r.title}${note}. In ${r.editors ? `${editorList(r.editors)}, ` : ""}`);
      add(r.container ?? "", true);
      add(`${r.volume ? ` (${r.volume})` : ""}.${r.publisher ? ` ${r.publisher}.` : ""}`);
      break;
    }
    case "report": {
      add(r.title, true);
      add(`${note}.${r.publisher ? ` ${r.publisher}.` : ""}`);
      break;
    }
    case "blog": {
      add(`${endWithPeriod(r.title)} `);
      add(r.container ?? "", true);
      add(".");
      break;
    }
  }
  const link = referenceLink(r);
  if (link) {
    add(" ");
    out.push({ text: link, link: true });
  }
  return out;
}

/** The APA 7 entry as plain text, for copying and exports. */
export function formatApa(r: Reference): string {
  return apaSegments(r)
    .map((s) => s.text)
    .join("");
}

/**
 * The author part of an in-text citation (APA 7, section 8.17): one
 * name, two names joined by "&" (parenthetical) or "and" (narrative),
 * or the first name and "et al." for three or more.
 */
function citeAuthors(r: Reference, joiner: "&" | "and"): string {
  if (r.citeNames) return `${r.citeNames.join(", ")}, et al.`;
  const names = r.authors.map(surname);
  if (r.groupAuthor) names.push(r.groupAuthor);
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} ${joiner} ${names[1]}`;
  return `${names[0]} et al.`;
}

/** Parenthetical citation without the parentheses: "Wohlin, 2014". */
export function citeParenthetical(r: Reference): string {
  return `${citeAuthors(r, "&")}, ${r.year}`;
}

/**
 * Narrative citation: "Webster and Watson (2002)", or with a location,
 * "Kitchenham and Charters (2007, section 6.3)".
 */
export function citeNarrative(r: Reference, location?: string): string {
  return `${citeAuthors(r, "and")} (${r.year}${location ? `, ${location}` : ""})`;
}

/** Several sources in one parenthetical citation: "(Cohen, 1960; Fleiss, 1971)". */
export function citeGroup(ids: string[]): string {
  return `(${ids.map((id) => citeParenthetical(refById(id))).join("; ")})`;
}
