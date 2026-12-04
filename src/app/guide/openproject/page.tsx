import type { Metadata } from "next";
import LegalPage, { LegalSection } from "@/components/LegalPage";
import ScheduleView from "@/components/project/ScheduleView";
import TeamMapping from "@/components/project/TeamMapping";
import type { OpLinkRow, OpMemberRow, OpStageRow } from "@/lib/openproject/stages";
import type { ProjectMember } from "@/lib/types";

export const metadata: Metadata = {
  title: "Connecting OpenProject · SimpleSLR",
  description: "Three steps to link a SimpleSLR review to an OpenProject work package.",
};

const code = "break-all rounded bg-zinc-100 px-1 py-0.5 font-mono text-[12.5px] dark:bg-zinc-800";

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
          name, and each teammate sees their own deadlines on the review overview.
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

// Sample data for the Teammates example. The guide renders the app's own
// TeamMapping and ScheduleView components with it, so the example always
// matches the real screens.
const EX_TODAY = "2027-01-03";
const exProfile = (name: string) => ({ id: name, display_name: name, email: null });
const EX_MEMBERS = [
  { project_id: "example", user_id: "john", role: "owner", joined_at: EX_TODAY, profiles: exProfile("John Smith") },
  { project_id: "example", user_id: "max", role: "member", joined_at: EX_TODAY, profiles: exProfile("Max Mustermann") },
] as unknown as ProjectMember[];
const EX_PAIRS: OpMemberRow[] = [
  { project_id: "example", user_id: "john", op_user_id: 7, op_name: "John Smith", matched_by: "email" },
  { project_id: "example", user_id: "max", op_user_id: 9, op_name: "M. Mustermann", matched_by: "manual" },
];
const exStage = (
  stage: OpStageRow["stage"],
  wp_id: number,
  start: string,
  due: string,
  pct: number,
  op: number,
  name: string,
  summary: string | null
): OpStageRow => ({
  project_id: "example",
  stage,
  wp_id,
  subject: null,
  start_date: start,
  due_date: due,
  assignee_op_id: op,
  assignee_name: name,
  op_status_name: null,
  manual_done: false,
  last_pct: pct,
  last_status: null,
  last_comment_pct: null,
  last_summary: summary,
  synced_at: null,
});
const EX_STAGES: OpStageRow[] = [
  exStage("title_abstract", 1235, "2026-12-01", "2027-01-15", 75, 7, "John Smith", "735 of 980 screened"),
  exStage("full_text", 1236, "2027-01-16", "2027-02-20", 0, 9, "M. Mustermann", null),
];
const EX_LINK = {
  project_id: "example",
  base_url: "https://organization.openproject.com",
  parent_wp_id: 1234,
  parent_subject: "Literature review",
  parent_start: "2026-12-01",
  parent_due: "2027-03-31",
} as OpLinkRow;

function TeammatesFigure() {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="flex flex-col gap-2">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">In Project settings &gt; OpenProject:</p>
        <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 [&>div]:border-t-0 [&>div]:pt-0">
          <TeamMapping members={EX_MEMBERS} pairs={EX_PAIRS} userId="john" isOwner people={null} />
        </div>
      </div>
      <div className="flex flex-col gap-2 [&_section]:mb-0">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">On the review overview, as John sees it:</p>
        <ScheduleView
          projectId="example"
          userId="john"
          members={EX_MEMBERS}
          link={EX_LINK}
          stages={EX_STAGES}
          pairs={EX_PAIRS}
          today={EX_TODAY}
        />
      </div>
    </div>
  );
}
