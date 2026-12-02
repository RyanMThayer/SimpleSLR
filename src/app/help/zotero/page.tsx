import type { Metadata } from "next";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Connecting Zotero · SimpleSLR",
  description: "Three steps to link a SimpleSLR review to a Zotero library.",
};

const code = "rounded bg-zinc-100 px-1 py-0.5 font-mono text-[12.5px] dark:bg-zinc-800";

export default function ZoteroHelpPage() {
  return (
    <LegalPage
      title="Connecting Zotero"
      updated="December 2, 2026"
      back={{ label: "Back", fallback: "/dashboard" }}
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
        <p>That&apos;s it. Only a project owner needs to do this; the whole team can then use it.</p>
      </LegalSection>

      <LegalSection heading="What it does">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>Import from a collection.</b> On the Discovery page, click <i>Import into</i> on a database, choose{" "}
            <i>From Zotero</i>, pick a collection and click <b>Load</b>. Records go through the same duplicate
            check as file imports and count toward that database in the PRISMA diagram.
          </li>
          <li>
            <b>Send included studies.</b> In <i>Project settings &gt; Zotero</i>, click{" "}
            <b>Send included studies to Zotero</b>. SimpleSLR fills a collection called{" "}
            <code className={code}>SimpleSLR – Included</code> with every study included after full-text
            screening, ready to cite from Word or LibreOffice. Studies imported from Zotero are reused, not
            copied; new ones are created as items tagged <code className={code}>SimpleSLR</code>.
          </li>
          <li>
            <b>Send again any time.</b> The collection is brought up to date: newly included studies are added,
            and studies no longer included are taken out of the collection (they stay in your library).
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
            Mendeley users can keep using RIS or BibTeX: export from Mendeley and import the file on the Discovery
            page.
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
