import type { Metadata } from "next";
import { Cite } from "@/components/MethodSources";
import Link from "next/link";
import type { ReactNode } from "react";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import SectionNav from "@/components/SectionNav";
import FeatureIcon, { type FeatureIconName } from "@/components/FeatureIcons";

export const metadata: Metadata = {
  title: "Guide · SimpleSLR",
  description:
    "How a systematic literature review runs in SimpleSLR, from setting up a project to the PRISMA report.",
};

const link = "text-teal-700 underline underline-offset-2 dark:text-teal-400";

type Step = {
  id: string;
  title: string;
  icon: FeatureIconName;
  /** Where in the app the step happens. */
  where: string;
  summary: string;
  points: ReactNode[];
  /** Optional extra block under the bullets (e.g. the key legend). */
  extra?: ReactNode;
  /** Optional screenshot in /public, shown beside the bullets. */
  image?: { src: string; alt: string };
};

const KEYS: [string, string][] = [
  ["I", "Include"],
  ["E", "Exclude (title/abstract)"],
  ["1–9", "Exclude with a reason"],
  ["U", "Undo"],
  ["← →", "Previous / next"],
  ["N", "No access (full text)"],
];

const KeyLegend = (
  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
    {KEYS.map(([k, label]) => (
      <div
        key={k}
        className="flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 dark:border-zinc-800 dark:bg-zinc-950"
      >
        <kbd className="min-w-7 whitespace-nowrap rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-center font-mono text-[12px] text-zinc-800 shadow-[0_1px_0_rgba(0,0,0,0.08)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
          {k}
        </kbd>
        <span className="text-[13px] text-zinc-600 dark:text-zinc-400">{label}</span>
      </div>
    ))}
  </div>
);

const STEPS: Step[] = [
  {
    id: "setup",
    title: "Set up the review",
    icon: "setup",
    where: "Dashboard › New review",
    summary: "Name the review and decide how your team will work.",
    points: [
      "Name, short description and research objective.",
      <>
        <b>AI on or off.</b> With AI off, no record or PDF is sent to a model,
        and the report states that no stage used AI.
      </>,
      <>
        <b>Team.</b> Invite teammates by email and choose single or
        independent dual screening.
      </>,
      <>
        <b>Optional modules.</b> Turn on source quality appraisal if your
        protocol calls for it.
      </>,
      <>
        <b>Schedule.</b> Owners set a due date and assignee per stage in
        Project settings › Team › Schedule.
      </>,
      "Add the research questions on the project page. Team, screening options and API keys stay editable in Project settings.",
    ],
  },
  {
    id: "search",
    title: "Search and import",
    icon: "search",
    where: "Discovery",
    summary: "Build the search string once and run it in each database.",
    points: [
      "Concept groups are joined with AND, terms inside a group with OR.",
      "The string is translated into each database's query syntax.",
      "Record the raw hit count and the string as run, per database.",
      "Import each database's export as RIS, BibTeX, CSV or TSV, or import a Zotero collection or Mendeley folder.",
      "Duplicates are marked on import: same DOI, or same title with a shared author or the same year. Near matches can be reviewed under Records › Duplicates.",
      "Missing abstracts can be filled from OpenAlex, Semantic Scholar and Crossref, and open access PDFs fetched, from the Records page.",
    ],
  },
  {
    id: "screen",
    title: "Screen",
    icon: "dual",
    where: "Screen",
    summary: "Title and abstract, then full text, from the keyboard.",
    points: [
      <>
        <b>Pilot round (optional).</b> All reviewers screen the same random
        sample of 20 to 50 records blind, then compare decisions and
        agreement <Cite ids={["kitchenham2007"]} />. Pilot decisions do not
        count toward the PRISMA flow.
      </>,
      <>
        <b>Independent screening.</b> Each record gets the set number of
        decisions from reviewers who cannot see each other&apos;s calls.
        Disagreements become conflicts the team resolves, each resolution is
        logged, and the report gives agreement as Cohen&apos;s kappa (two
        reviewers) or Fleiss&apos; kappa (more).
      </>,
      <>
        <b>AI prescreen (optional, title and abstract).</b> Five differently
        framed AI passes check each record against your criteria; a record
        is removed only if all five find it ineligible. Removed records
        appear in the PRISMA diagram as marked ineligible by automation
        tools and can be restored. Validate mode replays the prescreen on
        records your team already screened and reports what it would have
        done.
      </>,
      <>
        <b>Exclusion reasons</b> are edited in Project settings › Review
        protocol, each with its own key.
      </>,
      <>
        <b>Highlight keywords.</b> In the screening room, include terms show
        green and exclude terms red. They can be suggested from the search
        string and never decide a record.
      </>,
    ],
    extra: KeyLegend,
  },
  {
    id: "snowball",
    title: "Snowball",
    icon: "snowball",
    where: "Snowball",
    summary: "Search the reference lists and citations of your included papers.",
    points: [
      <>
        <b>Seeds</b> are the papers included after full text screening.
      </>,
      <>
        <b>Backward and forward.</b> For each seed, SimpleSLR looks up its
        references (backward) and the papers citing it (forward) in OpenAlex
        and lists them as candidates to import.
      </>,
      <>
        <b>From a file.</b> For a seed&apos;s references or citations that
        OpenAlex misses, import a RIS, BibTeX, CSV or TSV file, such as a
        reference list or &ldquo;cited by&rdquo; export from Scopus or Web
        of Science.
      </>,
      <>
        <b>Already in the review.</b> A candidate with the same DOI, or the
        same title and a shared author or year, as an existing record is
        stored as a duplicate, and the existing record is linked to the new
        seed.
      </>,
      "Every other candidate becomes a new record and goes through title and abstract screening like any database result, linked to the seed and direction that found it.",
      "The citation map shows which seeds led to which papers.",
    ],
  },
  {
    id: "synthesize",
    title: "Synthesize",
    icon: "concepts",
    where: "Reading room · Concept matrix · Coding check",
    summary: "Code passages in the PDF, extract data and build the concept matrix.",
    points: [
      "Select a passage in the PDF and assign it to a concept.",
      "Excerpts become highlights the whole team sees.",
      <>
        The concept matrix collects excerpts by concept and paper{" "}
        <Cite ids={["websterwatson2002"]} />.
      </>,
      <>
        <b>Codebook.</b> Give each concept a definition and rules for
        assigning it, group concepts under parent concepts, and mark quotes
        as examples. Dated memos go on concepts, papers or a project diary,
        and concept changes are logged <Cite ids={["bandara2015"]} />.
      </>,
      <>
        <b>Coding check.</b> Two or more coders code the same random sample
        of papers on their own, and agreement is reported per concept. This
        coding does not enter the concept matrix.
      </>,
      <>
        <b>With AI on:</b> the AI proposes excerpts for your concepts. Each
        quote must appear verbatim in the paper&apos;s text or it is
        discarded, and a person accepts or rejects every suggestion.
      </>,
      <>
        <b>With appraisal on:</b> rate each included study against your
        checklist.
      </>,
      <>
        <b>With data extraction on:</b> fill in a form the team defines for
        each included study. A starter form holds the 14 dimensions of{" "}
        <Cite ids={["bandara2015"]} narrative location="Figure 2" /> and a
        notes field. One reviewer extracts, a second checks, or two or more
        extract independently and agree on a consensus.
      </>,
    ],
  },
  {
    id: "report",
    title: "Report",
    icon: "prisma",
    where: "Report",
    summary: "What the methods section needs, generated from your review.",
    points: [
      <>
        PRISMA 2020 flow diagram drawn from your counts{" "}
        <Cite ids={["page2021", "haddaway2022"]} />. Click a box to list its
        records.
      </>,
      "Diagram as editable PowerPoint, SVG, PNG, PDF or interactive HTML. The PRISMA2020 CSV opens in the PRISMA2020 R package and Shiny app, and can be imported back to add links and hover text.",
      "A methods summary of the procedures you used, with citations.",
      "With data extraction on: a table of study characteristics and a cross-tabulation of choice fields and concepts.",
      <>
        Exports: included studies (RIS, BibTeX), all records and the
        screening log (CSV), and a full backup. See{" "}
        <Link href="/guide/export" className={link}>
          Exporting to other tools
        </Link>
        .
      </>,
    ],
  },
];

/**
 * The public how-to: one card per stage of a review, in the order the
 * project page lists them. Describe only shipped behavior. A step can
 * carry a screenshot (Step.image) once one is available.
 */
export default function GuidePage() {
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-8">
        <div className="max-w-2xl">
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Guide
          </h1>
          <p className="mt-3 text-[15px] leading-7 text-zinc-600 dark:text-zinc-400">
            A review in six steps, from setup to the report. Each step names
            the page in the app where it happens; the{" "}
            <Link href="/references" className={link}>
              Methods
            </Link>{" "}
            page lists the literature each procedure follows.
          </p>
        </div>

        {/* Step navigation: a row of chips on small screens, a sticky
            list beside the cards on large ones. */}
        <div className="mt-8 lg:grid lg:grid-cols-[200px_1fr] lg:gap-10">
          <SectionNav
            label="Steps"
            numbered
            items={STEPS.map((s) => ({ id: s.id, label: s.title }))}
            footer={[{ id: "tools", label: "Connecting other tools" }]}
          />

          <div className="flex flex-col gap-5">
            {STEPS.map((s, i) => (
              <section
                key={s.id}
                id={s.id}
                className="scroll-mt-24 rounded-xl border border-zinc-200 bg-white p-5 sm:p-6 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div className="flex items-start gap-4">
                  <div className="shrink-0 [&>span]:mb-0">
                    <FeatureIcon name={s.icon} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400">
                      Step {i + 1} · {s.where}
                    </p>
                    <h2 className="mt-1 font-serif text-xl font-semibold text-zinc-900 dark:text-zinc-50">
                      {s.title}
                    </h2>
                    <p className="mt-1 text-[15px] text-zinc-600 dark:text-zinc-400">
                      {s.summary}
                    </p>
                  </div>
                </div>

                <div
                  className={
                    s.image
                      ? "mt-5 grid gap-6 md:grid-cols-[1fr_minmax(0,320px)]"
                      : "mt-5"
                  }
                >
                  <div>
                    <ul className="flex flex-col gap-2 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
                      {s.points.map((p, j) => (
                        <li key={j} className="flex gap-2.5">
                          <span
                            aria-hidden="true"
                            className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-teal-700/60 dark:bg-teal-400/60"
                          />
                          <span>{p}</span>
                        </li>
                      ))}
                    </ul>
                    {s.extra}
                  </div>
                  {s.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={s.image.src}
                      alt={s.image.alt}
                      className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800"
                    />
                  )}
                </div>
              </section>
            ))}

            <section id="tools" className="scroll-mt-24 pt-4">
              <h2 className="mb-3 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                Connecting other tools
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {(
                  [
                    {
                      href: "/guide/zotero",
                      icon: "zotero",
                      title: "Connecting Zotero",
                      body: "Import collections, read PDFs and notes, and send decisions back to a group library.",
                    },
                    {
                      href: "/guide/mendeley",
                      icon: "mendeley",
                      title: "Connecting Mendeley",
                      body: "The same as Zotero for Mendeley users: folders, PDFs, notes and decisions in a private group.",
                    },
                    {
                      href: "/guide/calendar",
                      icon: "calendar",
                      title: "Deadlines in your calendar",
                      body: "Subscribe once to see your stage deadlines in Outlook, Google or Apple Calendar.",
                    },
                    {
                      href: "/guide/openproject",
                      icon: "openproject",
                      title: "Connecting OpenProject",
                      body: "Link a review to a work package and keep its progress up to date.",
                    },
                    {
                      href: "/guide/export",
                      icon: "prisma",
                      title: "Exporting to other tools",
                      body: "Citations as RIS or BibTeX for EndNote, Citavi and others; decisions and extracted data as CSV.",
                    },
                  ] as const
                ).map((t) => (
                  <Link
                    key={t.href}
                    href={t.href}
                    className="group flex gap-4 rounded-xl border border-zinc-200 bg-white p-5 transition-colors hover:border-teal-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-teal-800"
                  >
                    <div className="shrink-0 [&>span]:mb-0">
                      <FeatureIcon name={t.icon} />
                    </div>
                    <div>
                      <h3 className="font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                        {t.title}
                      </h3>
                      <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                        {t.body}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
