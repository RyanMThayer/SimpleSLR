import type { Metadata } from "next";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Connecting OpenProject · SimpleSLR",
  description: "Setup guide for linking a SimpleSLR review to an OpenProject work package.",
};

const code = "rounded bg-zinc-100 px-1 py-0.5 font-mono text-[12.5px] dark:bg-zinc-800";

export default function OpenProjectHelpPage() {
  return (
    <LegalPage
      title="Connecting OpenProject"
      updated="December 1, 2026"
      back={{ label: "Back", fallback: "/dashboard" }}
    >
      <LegalSection heading="What the link does">
        <p>
          A systematic literature review is often one part of a bigger plan, such as a thesis or a funded
          research project. SimpleSLR links to <b>one</b> work package in OpenProject that stands for the
          review, for example &ldquo;Literature review&rdquo;, and to the stage subtasks under it. Everything
          else in the OpenProject project stays invisible to SimpleSLR and untouched.
        </p>
        <ul className="list-disc pl-5">
          <li>
            <b>OpenProject owns the schedule:</b> start and due dates, assignees and the SLR deadline. Changes
            there show up in SimpleSLR.
          </li>
          <li>
            <b>SimpleSLR owns the progress:</b> % complete, the stage status and short progress comments such as
            &ldquo;412 of 980 screened&rdquo;. Changes there show up in OpenProject.
          </li>
          <li>Neither side overwrites the other&apos;s fields.</li>
        </ul>
        <p>
          SimpleSLR only creates subtasks for the stages the review actually uses (no appraisal subtask when
          quality appraisal is off), and can match subtasks your team already made instead of creating new
          ones. In OpenProject, the project manager sees one SLR line whose % complete rolls up automatically,
          and can expand it into the stages.
        </p>
      </LegalSection>

      <LegalSection heading="For the project manager (about 10 minutes)">
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            <b>Create the SLR task.</b> In the research project, add a work package such as &ldquo;Literature
            review&rdquo; (a Phase or Epic type works well) and set its start and due dates. Note its ID, the
            number in its URL.
          </li>
          <li>
            <b>Add a sync user.</b> Ask an admin to create a user such as &ldquo;SimpleSLR Bot&rdquo; and add it to
            the project with a role that can only view, add and edit work packages, manage work package
            hierarchies (subtasks), and add comments. Edits then show up as the bot&apos;s, not a person&apos;s, and it cannot touch anything
            else. If the role can also view users&apos; email addresses, SimpleSLR can match teammates
            automatically.
          </li>
          <li>
            <b>Create a token.</b> Signed in as the bot, open <i>My account &gt; Access tokens</i> and create an
            API token.
          </li>
          <li>
            <b>Turn on the webhook (admin).</b> Open <i>Administration &gt; API and webhooks &gt; Webhooks</i>,
            add a webhook with the payload URL and secret that SimpleSLR shows in Project settings, enable it
            for work package events, and limit it to this project only. This is optional: without it, dates
            refresh whenever someone opens the review in SimpleSLR.
          </li>
          <li>
            <b>Check the progress setting.</b> Under <i>Administration &gt; Work packages &gt; Progress
            tracking</i>, use <b>work-based</b> mode so % complete can be set directly. In status-based mode,
            OpenProject derives % complete from the status, so SimpleSLR still moves statuses and posts
            comments but cannot set % complete; it says so in Project settings.
          </li>
          <li>
            <b>Connect it in SimpleSLR.</b> The review owner opens <i>Project settings &gt; OpenProject</i> and
            pastes the OpenProject address, the token and the SLR task&apos;s ID, then picks which stages to
            track and whether to create or match their subtasks.
          </li>
        </ol>
        <p>After that, the project manager plans dates and assignees in OpenProject as usual.</p>
      </LegalSection>

      <LegalSection heading="Stages and how progress is measured">
        <ul className="list-disc pl-5">
          <li><b>Search and import:</b> planned databases with a search date or hit count recorded.</li>
          <li><b>Title and abstract screening:</b> active records with a settled team decision.</li>
          <li><b>Full-text screening:</b> retrievable title/abstract includes with a settled full-text decision.</li>
          <li><b>Quality appraisal</b> (only when on): included studies with every appraisal question answered.</li>
          <li><b>Data extraction and synthesis:</b> included studies coded in the concept matrix.</li>
          <li><b>Snowballing</b> and <b>Reporting:</b> no count to measure, so an owner marks them done.</li>
        </ul>
        <p>
          An owner can also mark any stage done by hand. The SLR task&apos;s own % complete is the average of
          its tracked stages. Stage statuses change only when a stage moves between not started, in progress and
          done, so a status someone sets by hand, such as &ldquo;On hold&rdquo;, stays until then. Progress
          comments are posted when a stage starts, every 10 points, and when it finishes.
        </p>
      </LegalSection>

      <LegalSection heading="Team mapping (optional)">
        <p>
          SimpleSLR matches teammates to OpenProject users by email. Anyone it cannot match, the owner pairs by
          hand in <i>Project settings &gt; OpenProject &gt; Team mapping</i>. Once linked, an assignee set in
          OpenProject shows as that teammate on the stage, and each teammate sees their own deadlines on the
          review&apos;s home page, such as &ldquo;Your title/abstract screening is due Dec 15&rdquo;. The mapping
          never adds or removes anyone on either side.
        </p>
      </LegalSection>

      <LegalSection heading="Security">
        <p>
          The token is encrypted on the SimpleSLR server and is never shown again, not even to owners. All
          OpenProject calls come from the server; browsers never hold the token. Webhook calls are accepted only
          with a valid signature (<code className={code}>X-OP-Signature</code>) for that review&apos;s secret,
          and only the linked SLR task and its tracked subtasks are read from them. Disconnecting deletes the
          token and the mapping; nothing in OpenProject is deleted.
        </p>
      </LegalSection>

      <LegalSection heading="For the site operator">
        <p>
          The integration needs database migration <code className={code}>0031_openproject.sql</code> and an{" "}
          <code className={code}>OPENPROJECT_SECRET_KEY</code> environment variable (a long random string; it
          encrypts tokens and derives webhook secrets, so changing it means reconnecting every link). Webhooks
          additionally need <code className={code}>SUPABASE_SERVICE_ROLE_KEY</code>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
