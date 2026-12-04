import type { Metadata } from "next";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Connecting OpenProject · SimpleSLR",
  description: "Three steps to link a SimpleSLR review to an OpenProject work package.",
};

const code = "rounded bg-zinc-100 px-1 py-0.5 font-mono text-[12.5px] dark:bg-zinc-800";

export default function OpenProjectHelpPage() {
  return (
    <LegalPage
      title="Connecting OpenProject"
      updated="December 4, 2026"
      back={{ label: "Back", fallback: "/guide" }}
    >
      <LegalSection heading="Quick start (about 5 minutes)">
        <ol className="list-decimal space-y-3 pl-5">
          <li>
            <b>Create a work package for the review.</b> In your OpenProject project, add a work package for
            the review (any name works, for example &ldquo;Literature review&rdquo;) and note its ID number. It is
            the number shown next to the work package, and the number at the end of its URL, such as{" "}
            <code className={code}>.../work_packages/1234</code>.
          </li>
          <li>
            <b>Create an API token.</b> In OpenProject, open <i>My account &gt; Access tokens</i>, click{" "}
            <i>+ API token</i>, and copy the token.
          </li>
          <li>
            <b>Connect it in SimpleSLR.</b> Open <i>Project settings &gt; OpenProject</i> and paste three things:
            your OpenProject address (for example{" "}
            <code className={code}>https://organization.openproject.com/projects/project</code>), the token, and
            the work package ID number. Click <b>Connect</b>, then pick which stages to track.
          </li>
        </ol>
        <p>That&apos;s it. Plan dates and assignees in OpenProject as usual; SimpleSLR keeps the progress up to date.</p>
      </LegalSection>

      <LegalSection heading="What it does">
        <ul className="list-disc pl-5">
          <li>SimpleSLR only touches the review&apos;s work package and the stage subtasks under it.</li>
          <li>
            <b>OpenProject keeps the schedule:</b> dates, assignees and the deadline show up in SimpleSLR.
          </li>
          <li>
            <b>SimpleSLR keeps the progress:</b> % complete, status and short comments such as &ldquo;412 of 980
            screened&rdquo; show up in OpenProject.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Teammates">
        <p>
          Assign stages to people in OpenProject as usual. SimpleSLR then shows each assignee by their SimpleSLR
          name, and each teammate sees their own deadlines on the review overview (Figure 1).
        </p>
        <TeammatesFigure />
        <p>
          To link people, a project owner clicks <b>Match by email</b> under{" "}
          <i>Project settings &gt; OpenProject &gt; Team mapping</i>. Pair anyone with a different email by hand
          in the same list. Nobody is added, removed or assigned on either side.
        </p>
      </LegalSection>

      <LegalSection heading="Optional extras">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>Bot user.</b> Every progress update, status change and comment SimpleSLR makes in OpenProject
            appears under the name of whoever created the token. To keep these separate from your own activity,
            create the token as a separate user, such as &ldquo;SimpleSLR Bot&rdquo;, with a role that can only
            edit work packages, manage subtasks and comment.
          </li>
          <li>
            <b>Instant updates.</b> Changes to dates or assignees in OpenProject appear in SimpleSLR right away
            instead of the next time someone opens the review. To set it up, an OpenProject admin adds a webhook
            under <i>Administration &gt; API and webhooks &gt; Webhooks</i> with the URL and secret shown in{" "}
            <i>Project settings &gt; OpenProject</i>.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Troubleshooting">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>% complete does not change in OpenProject.</b> OpenProject is in status-based progress mode, which
            does not let other tools set % complete; the status and progress comments still update. An admin can
            switch <i>Administration &gt; Work packages &gt; Progress tracking</i> to work-based.
          </li>
          <li>
            <b>Match by email finds nobody.</b> OpenProject is not sharing email addresses with the token&apos;s
            user. Pair people by hand, or give that user&apos;s role permission to view users&apos; email
            addresses.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="How progress is measured">
        <ul className="list-disc pl-5">
          <li><b>Search and import:</b> databases with a search date or hit count recorded.</li>
          <li><b>Title and abstract screening:</b> records with a final team decision.</li>
          <li><b>Full-text screening:</b> retrievable includes with a final full-text decision.</li>
          <li><b>Quality appraisal</b> (only when on): included studies with every question answered.</li>
          <li><b>Data extraction and synthesis:</b> included studies coded in the concept matrix.</li>
          <li>
            <b>Snowballing:</b> half for seeds searched (included studies with a backward or forward search done,
            a file import, or marked searched), half for found papers with a final screening decision, measured
            against the stopping rule chosen on the Snowballing page: a fixed number of rounds, until saturation
            (a round adds no new included papers), or when the team marks it done.
          </li>
          <li><b>Reporting:</b> an owner marks it done.</li>
        </ul>
        <p>The review&apos;s own % complete is the average of its tracked stages.</p>
      </LegalSection>

      <LegalSection heading="Security">
        <p>
          The token is encrypted on the SimpleSLR server and never shown again. Browsers never hold it. Webhook
          calls need a valid signature (<code className={code}>X-OP-Signature</code>). Disconnecting deletes the
          token; nothing in OpenProject is deleted.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

const panel = "overflow-hidden rounded-lg border border-zinc-200 bg-white text-sm dark:border-zinc-800 dark:bg-zinc-900";
const panelHead =
  "border-b border-zinc-200 bg-zinc-100/70 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/40 dark:text-zinc-400";

/** Static example of team mapping and the schedule it feeds. Names and dates are illustrative. */
function TeammatesFigure() {
  return (
    <figure className="flex flex-col gap-2">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className={panel}>
          <div className={panelHead}>(a) Team mapping in Project settings</div>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            <div className="flex justify-between px-3 py-1 text-xs text-zinc-500 dark:text-zinc-400">
              <span>SimpleSLR member</span>
              <span>OpenProject user</span>
            </div>
            {[
              ["Maria Schmidt", "Maria Schmidt", "matched by email"],
              ["Jonas Weber", "J. Weber", "paired by hand"],
            ].map(([slr, op, how]) => (
              <div key={slr} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-zinc-800 dark:text-zinc-200">{slr}</span>
                <span className="text-right text-zinc-600 dark:text-zinc-400">
                  {op}
                  <span className="block text-xs text-zinc-400 dark:text-zinc-500">{how}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className={panel}>
          <div className={panelHead}>(b) Review overview, as Maria sees it</div>
          <div className="flex flex-col gap-2 px-3 py-2">
            <p className="rounded border border-zinc-200 bg-zinc-50 px-2 py-1 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-200">
              Your title/abstract screening is due <b>Jan 15</b> (in 12 days).
            </p>
            <div>
              <div className="flex justify-between text-zinc-900 dark:text-zinc-50">
                <span>Title/abstract screening</span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">due Jan 15</span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">42% · you</p>
            </div>
            <div>
              <div className="flex justify-between text-zinc-900 dark:text-zinc-50">
                <span>Full-text screening</span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">due Feb 20</span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">0% · Jonas Weber</p>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="text-xs text-zinc-500 dark:text-zinc-400">
        <i>Figure 1.</i> Example with two teammates. Names and dates are illustrative.
      </figcaption>
    </figure>
  );
}
