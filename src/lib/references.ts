/**
 * The methodological literature SimpleSLR is built on. One source of
 * truth: the public /references page renders these groups, and the
 * Report page's methodology blocks cite them by id so a review team
 * can carry the citations into their manuscript.
 */

export type Reference = {
  /** Anchor on /references and the citation key used by the Report. */
  id: string;
  /** Short in-text label, e.g. "Webster and Watson 2002". */
  cite: string;
  authors: string;
  year: number;
  title: string;
  venue: string;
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
        cite: "Page et al. 2021",
        authors:
          "Page MJ, McKenzie JE, Bossuyt PM, Boutron I, Hoffmann TC, Mulrow CD, et al.",
        year: 2021,
        title:
          "The PRISMA 2020 statement: an updated guideline for reporting systematic reviews",
        venue: "BMJ 372:n71",
        doi: "10.1136/bmj.n71",
        note: "The reporting standard behind the flow diagram, the fact sheet's checklist items, and the two-stage screening structure.",
      },
      {
        id: "page2021ee",
        cite: "Page et al. 2021 (E&E)",
        authors:
          "Page MJ, Moher D, Bossuyt PM, Boutron I, Hoffmann TC, Mulrow CD, et al.",
        year: 2021,
        title:
          "PRISMA 2020 explanation and elaboration: updated guidance and exemplars for reporting systematic reviews",
        venue: "BMJ 372:n160",
        doi: "10.1136/bmj.n160",
        note: "Item-by-item guidance the Report page's fact sheet rows follow.",
      },
      {
        id: "haddaway2022",
        cite: "Haddaway et al. 2022",
        authors: "Haddaway NR, Page MJ, Pritchard CC, McGuinness LA",
        year: 2022,
        title:
          "PRISMA2020: An R package and Shiny app for producing PRISMA 2020-compliant flow diagrams, with interactivity for optimised digital transparency and Open Synthesis",
        venue: "Campbell Systematic Reviews 18(2):e1230",
        doi: "10.1002/cl2.1230",
        note: "The box set, CSV template and interactive export of the flow diagram follow the PRISMA2020 R package and Shiny app (MIT license), so a team can move its numbers between SimpleSLR and that tool.",
      },
      {
        id: "rethlefsen2021",
        cite: "Rethlefsen et al. 2021",
        authors:
          "Rethlefsen ML, Kirtley S, Waffenschmidt S, Ayala AP, Moher D, Page MJ, Koffel JB",
        year: 2021,
        title:
          "PRISMA-S: an extension to the PRISMA statement for reporting literature searches in systematic reviews",
        venue: "Systematic Reviews 10:39",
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
        cite: "Webster and Watson 2002",
        authors: "Webster J, Watson RT",
        year: 2002,
        title:
          "Analyzing the past to prepare for the future: writing a literature review",
        venue: "MIS Quarterly 26(2):xiii–xxiii",
        note: "Source of the concept matrix used on the Synthesize page, and of backward and forward citation searching.",
      },
      {
        id: "vombrocke2009",
        cite: "vom Brocke et al. 2009",
        authors:
          "vom Brocke J, Simons A, Niehaves B, Riemer K, Plattfaut R, Cleven A",
        year: 2009,
        title:
          "Reconstructing the giant: on the importance of rigour in documenting the literature search process",
        venue:
          "Proceedings of the 17th European Conference on Information Systems (ECIS), 2206–2217",
        url: "https://aisel.aisnet.org/ecis2009/161/",
        note: "Argues that the literature search should be documented so that it can be reconstructed; basis for logging and exporting each search.",
      },
    ],
  },
  {
    title: "Writing the review",
    refs: [
      {
        id: "fain2025",
        cite: "Fain 2025",
        authors: "Fain JA",
        year: 2025,
        title: "How to write a systematic literature review",
        venue: "Sage Perspectives, April 3, 2025",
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
        cite: "Wohlin 2014",
        authors: "Wohlin C",
        year: 2014,
        title:
          "Guidelines for snowballing in systematic literature studies and a replication in software engineering",
        venue:
          "Proceedings of the 18th International Conference on Evaluation and Assessment in Software Engineering (EASE)",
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
        cite: "Waffenschmidt et al. 2019",
        authors: "Waffenschmidt S, Knelangen M, Sieben W, Bühn S, Pieper D",
        year: 2019,
        title:
          "Single screening versus conventional double screening for study selection in systematic reviews: a methodological systematic review",
        venue: "BMC Medical Research Methodology 19:132",
        doi: "10.1186/s12874-019-0782-0",
        note: "Reports evidence that single-reviewer screening misses eligible studies, which motivates independent dual screening.",
      },
      {
        id: "cohen1960",
        cite: "Cohen 1960",
        authors: "Cohen J",
        year: 1960,
        title: "A coefficient of agreement for nominal scales",
        venue: "Educational and Psychological Measurement 20(1):37–46",
        doi: "10.1177/001316446002000104",
        note: "Cohen's kappa, reported for two-reviewer screening.",
      },
      {
        id: "fleiss1971",
        cite: "Fleiss 1971",
        authors: "Fleiss JL",
        year: 1971,
        title: "Measuring nominal scale agreement among many raters",
        venue: "Psychological Bulletin 76(5):378–382",
        doi: "10.1037/h0031619",
        note: "Fleiss' kappa, reported when more than two reviewers screen.",
      },
      {
        id: "landiskoch1977",
        cite: "Landis and Koch 1977",
        authors: "Landis JR, Koch GG",
        year: 1977,
        title: "The measurement of observer agreement for categorical data",
        venue: "Biometrics 33(1):159–174",
        doi: "10.2307/2529310",
        note: "The interpretation bands (slight to almost perfect) shown beside kappa values.",
      },
      {
        id: "lefebvre2025",
        cite: "Lefebvre et al. 2025",
        authors:
          "Lefebvre C, Glanville J, Briscoe S, Featherstone R, Littlewood A, Metzendorf M-I, Noel-Storr A, Paynter R, Rader T, Thomas J, Wieland LS",
        year: 2025,
        title: "Chapter 4: Searching for and selecting studies",
        venue:
          "In: Higgins JPT, Thomas J, et al. (eds), Cochrane Handbook for Systematic Reviews of Interventions, version 6.5.1, Cochrane",
        url: "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-04#section-4-6-4",
        note: "Section 4.6.4: pilot test the eligibility criteria on a sample of reports to refine them, train the screeners and check that more than one person applies them consistently. The basis of the pilot screening round.",
      },
    ],
  },
  {
    title: "Quality appraisal",
    refs: [
      {
        id: "kitchenham2007",
        cite: "Kitchenham and Charters 2007",
        authors: "Kitchenham B, Charters S",
        year: 2007,
        title:
          "Guidelines for performing systematic literature reviews in software engineering",
        venue:
          "EBSE Technical Report EBSE-2007-01, Keele University and Durham University",
        url: "https://legacyfileshare.elsevier.com/promis_misc/525444systematicreviewsguide.pdf",
        note: "The SLR guideline used across software engineering and IS. Quality appraisal follows its section 6.3: a quality checklist per study, answered Yes / Partly / No and scored 1 / 0.5 / 0, used to interpret and weigh findings rather than to change which studies were selected. The pilot screening round follows sections 6.2.1 and 6.2.3: pilot the inclusion and exclusion criteria so they can be reliably interpreted, and measure agreement between reviewers with Cohen's kappa.",
      },
      {
        id: "dyba2008",
        cite: "Dybå and Dingsøyr 2008",
        authors: "Dybå T, Dingsøyr T",
        year: 2008,
        title:
          "Empirical studies of agile software development: a systematic review",
        venue: "Information and Software Technology 50(9–10):833–859",
        doi: "10.1016/j.infsof.2008.01.006",
        note: "The 11 quality criteria behind the IS / eGovernment appraisal preset.",
      },
      {
        id: "hong2018",
        cite: "Hong et al. 2018",
        authors:
          "Hong QN, Fàbregues S, Bartlett G, Boardman F, Cargo M, Dagenais P, et al.",
        year: 2018,
        title:
          "The Mixed Methods Appraisal Tool (MMAT) version 2018 for information professionals and researchers",
        venue: "Education for Information 34(4):285–291",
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
        cite: "Khraisha et al. 2024",
        authors: "Khraisha Q, Put S, Kappenberg J, Warraitch A, Hadfield K",
        year: 2024,
        title:
          "Can large language models replace humans in systematic reviews? Evaluating GPT-4's efficacy in screening and extracting data from peer-reviewed and grey literature in multiple languages",
        venue: "Research Synthesis Methods 15(4)",
        doi: "10.1002/jrsm.1715",
        note: "Reports that LLM screening is feasible but error-prone. Accordingly, the prescreen removes records only on unanimous, evidence-cited votes and leaves all other decisions to human reviewers.",
      },
      {
        id: "holst2025",
        cite: "Holst et al. 2025",
        authors: "Holst D, Moenck K, Koch J, Schmedemann O, Schüppstuhl T",
        year: 2025,
        title:
          "Transparent reporting of AI in systematic literature reviews: development of the PRISMA-trAIce checklist",
        venue: "JMIR AI 4:e80247",
        doi: "10.2196/80247",
        note: "The PRISMA 2020 extension for reporting AI use that the Report's Use of AI section follows: tool, version and dates, stage and task, prompts and parameters, human oversight, validation results, and AI-versus-human decisions in the flow diagram.",
      },
      {
        id: "flemyng2025",
        cite: "Flemyng et al. 2025",
        authors:
          "Flemyng E, Noel-Storr A, Macura B, Gartlehner G, Thomas J, Meerpohl JJ, et al.",
        year: 2025,
        title:
          "Position statement on artificial intelligence (AI) use in evidence synthesis across Cochrane, the Campbell Collaboration, JBI, and the Collaboration for Environmental Evidence 2025",
        venue: "JBI Evidence Synthesis 23(11):2162–2166",
        doi: "10.11124/JBIES-25-00480",
        note: "Joint position statement, based on the RAISE recommendations, that any AI use which makes or suggests judgments be reported with names, versions and dates, the steps affected, how outputs were verified, and limitations. The Report therefore states for each stage whether AI was used.",
      },
    ],
  },
];

const byId = new Map(
  REFERENCE_GROUPS.flatMap((g) => g.refs).map((r) => [r.id, r])
);

/** Look up a reference by id; throws in dev if the id is unknown. */
export function refById(id: string): Reference {
  const r = byId.get(id);
  if (!r) throw new Error(`Unknown reference id: ${id}`);
  return r;
}

/** Full formatted reference line, used by the page and for copying. */
export function formatReference(r: Reference): string {
  const doi = r.doi ? ` doi:${r.doi}` : "";
  return `${r.authors} (${r.year}). ${r.title}. ${r.venue}.${doi}`;
}

/**
 * One author as APA 7 writes it: "Page MJ" becomes "Page, M. J.",
 * "Metzendorf M-I" becomes "Metzendorf, M.-I.", "vom Brocke J" keeps
 * its particle.
 */
function apaAuthor(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name.trim();
  const initials = parts.pop() as string;
  const surname = parts.join(" ");
  const formatted = initials
    .split("-")
    .map((chunk) => chunk.split("").map((c) => `${c}.`).join(" "))
    .join("-");
  return `${surname}, ${formatted}`;
}

/** The author list in APA 7 form, with "&" before the last name. */
export function apaAuthors(authors: string): string {
  const names = authors.split(/,\s*/).filter(Boolean);
  const etAl = names[names.length - 1] === "et al.";
  const people = (etAl ? names.slice(0, -1) : names).map(apaAuthor);
  if (etAl) return `${people.join(", ")}, et al.`;
  if (people.length === 1) return people[0];
  if (people.length === 2) return `${people[0]}, & ${people[1]}`;
  return `${people.slice(0, -1).join(", ")}, & ${people[people.length - 1]}`;
}

export type ApaParts = {
  authors: string;
  year: number;
  title: string;
  /** Journal articles: the journal and volume are set in italics. */
  journal?: { name: string; volume: string; issue?: string; pages?: string };
  /** Everything else (reports, proceedings, chapters): the venue as written. */
  venue?: string;
  /** https://doi.org/... when there is a DOI, else the URL. */
  link?: string;
};

/** A reference split into the pieces of an APA 7 entry. */
export function apaParts(r: Reference): ApaParts {
  const m = r.venue.match(/^([^:]+?) (\d+)(?:\(([^)]+)\))?(?::(.+))?$/);
  const isJournal = Boolean(m) && !/^(In:|Proceedings)/.test(r.venue);
  return {
    authors: apaAuthors(r.authors),
    year: r.year,
    title: r.title,
    journal:
      isJournal && m
        ? { name: m[1], volume: m[2], issue: m[3], pages: m[4] }
        : undefined,
    venue: isJournal ? undefined : r.venue,
    link: r.doi ? `https://doi.org/${r.doi}` : r.url,
  };
}

/** The APA 7 entry as plain text, for copying. */
export function formatApa(r: Reference): string {
  const p = apaParts(r);
  const where = p.journal
    ? `${p.journal.name}, ${p.journal.volume}${p.journal.issue ? `(${p.journal.issue})` : ""}${p.journal.pages ? `, ${p.journal.pages}` : ""}.`
    : `${p.venue}.`;
  return `${p.authors} (${p.year}). ${p.title}. ${where}${p.link ? ` ${p.link}` : ""}`;
}
