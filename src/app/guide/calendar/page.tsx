import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Deadlines in your calendar · SimpleSLR",
  description: "Subscribe to your SimpleSLR review deadlines in Outlook, Google or Apple Calendar.",
};

const link = "text-teal-700 underline underline-offset-2 dark:text-teal-400";

export default function CalendarHelpPage() {
  return (
    <LegalPage title="Deadlines in your calendar" updated="December 4, 2026" back={{ label: "Back", fallback: "/guide" }}>
      <LegalSection heading="Set the dates">
        <p>
          A project owner sets a due date, and optionally a teammate, for each stage in{" "}
          <i>Project settings &gt; Team &gt; Schedule</i>. Reviews linked to OpenProject use the dates and assignees
          from OpenProject instead.
        </p>
      </LegalSection>

      <LegalSection heading="Subscribe once">
        <p>
          On your{" "}
          <Link href="/dashboard#calendar" className={link}>
            dashboard
          </Link>
          , click <b>Google Calendar</b>, <b>Outlook</b> or <b>Apple Calendar</b>, or copy the link and add it in
          any calendar app that accepts a calendar URL. One link covers all your reviews.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>You see each review&apos;s overall deadline, the stages assigned to you, and stages assigned to the whole team.</li>
          <li>Stages assigned to someone else stay out of your calendar.</li>
          <li>
            Changed dates show up on their own. Outlook and Apple Calendar usually refresh within a few hours; Google
            Calendar decides its own pace, often once or twice a day.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Privacy">
        <p>
          The link is private: anyone who has it can see your deadlines, so do not share it. Events contain only the
          review title, the stage, its progress and a link to the review. <b>Reset link</b> on the dashboard makes
          a new link and stops the old one at once.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
