import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Connecting Mendeley · SimpleSLR",
  description: "Link a SimpleSLR review to a Mendeley library or private group.",
};

const code = "rounded bg-zinc-100 px-1 py-0.5 font-mono text-[12.5px] dark:bg-zinc-800";
const link = "text-teal-700 underline underline-offset-2 dark:text-teal-400";

export default function MendeleyHelpPage() {
  return (
    <LegalPage title="Connecting Mendeley" updated="December 4, 2026" back={{ label: "Back", fallback: "/guide" }}>
      <LegalSection heading="Quick start (about 1 minute)">
        <ol className="list-decimal space-y-3 pl-5">
          <li>
            Open <i>Project settings &gt; Integrations</i> and click <b>Connect Mendeley</b>.
          </li>
          <li>
            Sign in at Mendeley and click <i>Allow</i>. You come back to SimpleSLR, connected to your personal
            library.
          </li>
          <li>
            For a team review, click <b>Change library</b> and pick the team&apos;s private group.
          </li>
        </ol>
        <p>
          Only a project owner needs to do this; the whole team can then use it. Then import a collection in Discovery
          (see below). A review links to Zotero or Mendeley, not both.
        </p>
      </LegalSection>

      <LegalSection heading="From Mendeley to SimpleSLR">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>Import a collection.</b> On the Discovery page, click <i>Import into</i> on a database, choose{" "}
            <i>From Mendeley</i>, pick a collection and click <b>Load</b>, then <b>Import</b>. Records go through the
            same duplicate check as file imports and count toward that database in the PRISMA diagram.
          </li>
          <li>
            <b>Keep it in sync.</b> Leave <i>Keep this collection in sync</i> ticked and documents your team adds to that
            collection later are imported automatically.
          </li>
          <li>
            <b>PDFs.</b> PDFs attached in Mendeley are copied into the reading room for every study that passes
            title and abstract screening.
          </li>
          <li>
            <b>Tags and notes.</b> Each record shows its Mendeley tags and notes in the screening room and the
            reading room, read only.
          </li>
          <li>This runs by itself every few minutes while someone has the review open.</li>
        </ul>
      </LegalSection>

      <LegalSection heading="From SimpleSLR to Mendeley">
        <p>
          In <i>Project settings &gt; Integrations</i>, click <b>Send to Mendeley</b>. Nothing is written to
          Mendeley until someone clicks it.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>Collections.</b> A <code className={code}>SimpleSLR</code> collection with sub-collections that follow the
            PRISMA 2020 flow diagram, each holding the records of the next: <i>2 Full texts assessed</i> (passed title
            and abstract) and <i>3 Studies included</i>. <i>1 Records screened</i> holds every screened record;
            an owner can leave it out by unticking <i>Also send records excluded at title and abstract</i>. Exclusion
            reasons are kept as tags.
          </li>
          <li>
            <b>Tags.</b> Decisions (<code className={code}>SLR: included</code> ...), the exclusion reason (
            <code className={code}>SLR reason: ...</code>) and concept codes (
            <code className={code}>SLR concept: ...</code>), the same labels as for Zotero.
          </li>
          <li>
            <b>PDFs</b> found or uploaded in SimpleSLR are attached when Mendeley has none, and <b>a note</b> on each
            extracted or coded study holds its final extracted data, concept codes and excerpts.
          </li>
          <li>
            SimpleSLR only changes tags that start with &ldquo;SLR&rdquo;, its own collections and its own note. Nothing
            else is touched, and nothing is deleted.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Security">
        <p>
          Your Mendeley password never reaches SimpleSLR. The sign-in is stored encrypted on the server and only
          used for this review. Disconnecting deletes it; it is also deleted when the owner who connected leaves the
          review. Mendeley is a service of Elsevier; see the{" "}
          <Link href="/privacy" className={link}>
            privacy policy
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
