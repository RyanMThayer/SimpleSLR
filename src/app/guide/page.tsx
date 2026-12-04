import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Guide · SimpleSLR",
  description:
    "How a systematic literature review runs in SimpleSLR, from setting up a project to the PRISMA report.",
};

const link = "text-teal-700 underline underline-offset-2 dark:text-teal-400";
const key =
  "rounded border border-zinc-300 bg-white px-1.5 py-0.5 font-mono text-[12px] dark:border-zinc-700 dark:bg-zinc-900";

const STEPS = [
  { id: "setup", title: "Set up the review" },
  { id: "search", title: "Search and import" },
  { id: "screen", title: "Screen" },
  { id: "snowball", title: "Snowball" },
  { id: "synthesize", title: "Synthesize" },
  { id: "report", title: "Report" },
];

/**
 * The public how-to: one section per stage of a review, in the order
 * the app's project page lists them. Describe only shipped behavior;
 * keep it short and point to the page in the app where each step
 * happens.
 */
export default function GuidePage() {
  return (
    <LegalPage title="Guide">
      <p className="-mt-3 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
        How a review runs in SimpleSLR, from setting up a project to the
        report. Each step names the page in the app where it happens. The{" "}
        <Link href="/references" className={link}>
          Methods
        </Link>{" "}
        page lists the literature each procedure follows.
      </p>

      <nav aria-label="Steps">
        <ol className="grid gap-x-6 gap-y-1 text-sm sm:grid-flow-col sm:grid-rows-3">
          {STEPS.map((s, i) => (
            <li key={s.id} className="flex gap-2">
              <span className="w-4 shrink-0 text-right tabular-nums text-zinc-400 dark:text-zinc-500">
                {i + 1}.
              </span>
              <a href={`#${s.id}`} className={link}>
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <LegalSection id="setup" heading="1. Set up the review">
        <p>
          From the dashboard, start a new review. Give it a name, a short
          description and the research objective, then make three choices:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>AI assistance on or off.</b> With AI off, no record or PDF is
            ever sent to a model, and the report says so. With AI on, each
            member uses their own Anthropic or OpenAI API key, which stays
            in their browser.
          </li>
          <li>
            <b>Team and screening.</b> Invite teammates by email, and choose
            single screening or independent dual screening, where two
            reviewers decide each record without seeing each other&apos;s
            call.
          </li>
          <li>
            <b>Optional modules.</b> Turn on source quality appraisal if your
            protocol calls for it.
          </li>
        </ul>
        <p>
          Add the research questions on the project page. Team, screening
          quotas and API keys can be changed later in <i>Project settings</i>.
        </p>
      </LegalSection>

      <LegalSection id="search" heading="2. Search and import">
        <p>
          On the <i>Discovery</i> page, build the search string from concept
          groups: groups are combined with AND, terms inside a group with
          OR. Add each database you search; SimpleSLR translates the string
          into that database&apos;s query syntax, and you record the raw hit
          count and the string as run.
        </p>
        <p>
          Import each database&apos;s export (RIS, BibTeX, CSV) into it, or
          import a Zotero collection. Duplicates are flagged on arrival;
          check them under <i>Records &gt; Duplicates</i>.
        </p>
      </LegalSection>

      <LegalSection id="screen" heading="3. Screen">
        <p>
          The <i>Screen</i> page runs title and abstract screening, then full
          text screening, against your exclusion reasons. It is built for
          the keyboard: <kbd className={key}>I</kbd> includes,{" "}
          <kbd className={key}>E</kbd> excludes, each exclusion reason has its
          own key, <kbd className={key}>U</kbd> undoes, and the arrow keys
          move between records. At full text, <kbd className={key}>N</kbd>{" "}
          marks a paper you could not obtain.
        </p>
        <p>
          With independent screening, disagreements become conflicts that
          the team settles together, and each resolution is logged. The
          report gives agreement as Cohen&apos;s kappa for two reviewers or
          Fleiss&apos; kappa for more.
        </p>
        <p>
          With AI on, the optional <i>AI prescreen</i> removes only records
          that are unmistakably ineligible; anything less certain stays with
          your team. Removed records are counted in the PRISMA diagram as
          marked ineligible by automation tools and can be restored with one click. Its
          validate mode replays the prescreen on records your team already
          screened, so you can check it before you rely on it.
        </p>
      </LegalSection>

      <LegalSection id="snowball" heading="4. Snowball">
        <p>
          Once papers are included after full text, the <i>Snowball</i> page
          uses them as seeds for backward (their references) and forward
          (papers citing them) searching. Candidates come from OpenAlex, or
          from a file exported from Scopus or Web of Science. Papers already
          in the corpus are recognized, new ones go through screening like
          any other record, and each one keeps the seed it came from. The
          citation map shows how the corpus connects.
        </p>
      </LegalSection>

      <LegalSection id="synthesize" heading="5. Synthesize">
        <p>
          In the <i>Reading room</i> (under <i>Synthesize</i>), open an included
          paper&apos;s PDF, select a passage and assign it to a concept. The
          excerpt becomes a highlight the whole team sees. The <i>Concept matrix</i>
          collects every excerpt by concept and paper, following Webster and
          Watson (2002), and exports per concept.
        </p>
        <p>
          With AI on, the AI can suggest concepts with quotes that are
          checked against the paper&apos;s text; a person accepts or rejects
          each one. With quality appraisal on, rate each included study
          against your checklist in the reading room.
        </p>
      </LegalSection>

      <LegalSection id="report" heading="6. Report">
        <p>
          The <i>Report</i> page draws the PRISMA 2020 flow diagram from
          your counts and writes a methods summary of the procedures your
          review used, with citations. It exports the diagram, the screening
          log, the included studies as BibTeX and a full backup of the
          review.
        </p>
      </LegalSection>

      <LegalSection heading="Connecting other tools">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <Link href="/guide/zotero" className={link}>
              Connecting Zotero
            </Link>
            : import collections, read PDFs and notes, and send decisions back
            to a group library.
          </li>
          <li>
            <Link href="/guide/openproject" className={link}>
              Connecting OpenProject
            </Link>
            : link a review to a work package and keep its progress up to date.
          </li>
        </ul>
      </LegalSection>
    </LegalPage>
  );
}
