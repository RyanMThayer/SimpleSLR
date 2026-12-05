import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Connecting Zotero · SimpleSLR",
  description: "Three steps to link a SimpleSLR review to a Zotero library.",
};

const code = "break-all rounded bg-zinc-100 px-1 py-0.5 font-mono text-[12.5px] dark:bg-zinc-800";

export default function ZoteroHelpPage() {
  return (
    <LegalPage
      title="Connecting Zotero"
      updated="December 2, 2026"
      back={{ label: "Back", fallback: "/guide" }}
    >
      <LegalSection heading="Quick start (about 3 minutes)">
        <ol className="list-decimal space-y-3 pl-5">
          <li>
            <b>Create an API key.</b> Sign in at zotero.org, open{" "}
            <a
              href="https://www.zotero.org/settings/security"
              target="_blank"
              rel="noreferrer"
              className="text-teal-700 underline underline-offset-2 dark:text-teal-400"
            >
              <i>Settings &gt; Security</i>
            </a>{" "}
            and, under <i>Applications</i>, click <i>Create new private key</i>. Name it &ldquo;SimpleSLR&rdquo;.
          </li>
          <li>
            <b>Give it access.</b> Tick <i>Allow library access</i> and <i>Allow write access</i>. For a team
            review, set <i>Default Group Permissions</i> to <i>Read/Write</i> (or pick the group under{" "}
            <i>Specific Groups</i>). Click <i>Save Key</i> and copy the key.
          </li>
          <li>
            <b>Connect it in SimpleSLR.</b> Open <i>Project settings &gt; Zotero</i>, paste the key, click{" "}
            <b>Next: choose library</b>, pick <i>My Library</i> or your group, and click <b>Connect</b>.
          </li>
        </ol>
        <p>
          That&apos;s it. Only a project owner needs to do this; the whole team can then use it. Then import a
          collection in Discovery (see below).
        </p>
      </LegalSection>

      <LegalSection heading="From Zotero to SimpleSLR">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>Import a collection.</b> On the Discovery page, click <i>Import into</i> on a database, choose{" "}
            <i>From Zotero</i>, pick a collection and click <b>Load</b>, then <b>Import</b>. Records go through the
            same duplicate check as file imports and count toward that database in the PRISMA diagram.
          </li>
          <li>
            <b>Keep it in sync.</b> Leave <i>Keep this collection in sync</i> ticked and items your team adds to
            that collection later are imported automatically, as their own dated import for that database.
          </li>
          <li>
            <b>PDFs.</b> PDFs stored in Zotero are copied into the reading room for every study that passes title
            and abstract screening, so nobody uploads them twice. Only files stored in Zotero (or a group&apos;s
            Zotero storage) can be copied; linked files on someone&apos;s own computer cannot.
          </li>
          <li>
            <b>Tags and notes.</b> Each record shows its Zotero tags and notes in the screening room and the
            reading room, read only.
          </li>
          <li>
            This runs by itself every few minutes while someone has the review open. To run it now, click{" "}
            <b>Get updates from Zotero now</b> in <i>Project settings &gt; Zotero</i>.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="From SimpleSLR to Zotero">
        <p>
          In <i>Project settings &gt; Zotero</i>, click <b>Send to Zotero</b>. Nothing is written to Zotero until
          someone clicks it.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>Collections.</b> A <code className={code}>SimpleSLR</code> collection whose subcollections follow the
            PRISMA 2020 flow diagram, each holding the records of the next. <i>2 Full texts assessed</i> holds every
            study that passed title and abstract screening, your full-text reading list. <i>3 Studies included</i>{" "}
            holds the included studies, ready to cite from Word or LibreOffice. <i>1 Records screened</i> holds every
            screened record, including those excluded at title and abstract. An owner can leave it out by unticking{" "}
            <i>Also send records excluded at title and abstract</i>, for example to keep a large search out of a
            shared library. Exclusion reasons are kept as tags.
          </li>
          <li>
            <b>Tags.</b> Decisions (<code className={code}>SLR: included</code>,{" "}
            <code className={code}>SLR: excluded at full text</code>, <code className={code}>SLR: conflict</code>
            ...), the exclusion reason (<code className={code}>SLR reason: ...</code>) and concept codes (
            <code className={code}>SLR concept: ...</code>), so you can filter by them in Zotero.
          </li>
          <li>
            <b>PDFs.</b> Full texts you uploaded or found in SimpleSLR are attached to the matching Zotero item,
            unless it already has a PDF there. They count toward your Zotero storage (300 MB free).
          </li>
          <li>
            <b>A note</b> on each extracted or coded study with its final extracted data, its concept codes and the
            excerpts quoted in the reading room.
          </li>
          <li>
            Screened records (or, with that option off, only studies that passed title and abstract screening) that
            are not in Zotero yet, such as papers found by snowballing, are created there, tagged{" "}
            <code className={code}>SimpleSLR</code>. Studies imported from Zotero are reused, never copied.
          </li>
          <li>
            SimpleSLR only changes tags that start with &ldquo;SLR&rdquo;, its own collections and its own note.
            Your other tags, notes, collections and files are never touched, and nothing is deleted.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="For teams">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Use a <b>group library</b> so everyone cites from the same collection. Create one at{" "}
            <i>zotero.org &gt; Groups &gt; Create a New Group</i> and invite your teammates there.
          </li>
          <li>
            Mendeley users can connect Mendeley instead; see{" "}
            <Link href="/guide/mendeley" className="text-teal-700 underline underline-offset-2 dark:text-teal-400">
              Connecting Mendeley
            </Link>
            . A review links to one of the two.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Security">
        <p>
          The key is encrypted on the SimpleSLR server and never shown again. Browsers never hold it. Disconnecting
          deletes the key; nothing in Zotero is deleted. You can also revoke the key on zotero.org at any time.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
