import type { Metadata } from "next";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy policy · SimpleSLR",
  description: "How SimpleSLR handles personal data.",
};

/**
 * GDPR privacy policy. Kept deliberately accurate to how the app
 * actually works: essential cookies only, cookieless Vercel Web
 * Analytics, EU hosting (vercel.json pins functions to dub1), API keys
 * in the browser, AI calls relayed and never stored, feedback kept 12
 * months (src/app/api/feedback/route.ts). Update this page
 * whenever data handling changes.
 */
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="December 4, 2026">
      <LegalSection heading="Who is responsible">
        <p>
          SimpleSLR (simpleslr.de) is operated by Ryan Thayer,
          Goethestraße 5, 56218 Mülheim-Kärlich, Germany (the
          controller under the EU General Data Protection Regulation,
          GDPR). You can reach us at{" "}
          <a className="underline underline-offset-2" href="mailto:support@simpleslr.de">
            support@simpleslr.de
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection heading="What we process, and why">
        <p>
          Account data: your email address and an optional display name,
          used to sign you in, to show who did what inside a review
          team, and to let teammates invite you by address. Legal basis:
          performance of a contract, Art. 6(1)(b) GDPR.
        </p>
        <p>
          Review content: the projects you create and everything in
          them, including imported bibliographic records (which contain
          the names of authors of published works), screening decisions,
          notes, excerpts, concept tags, and full text PDFs you upload.
          This content is visible to the members of that project and to
          nobody else. Legal basis: performance of a contract, Art.
          6(1)(b) GDPR; for bibliographic author names, our legitimate
          interest in supporting scholarly literature review, Art.
          6(1)(f) GDPR.
        </p>
        <p>
          Invitations: when a project owner invites someone by email, we
          store that address and send one invitation message. Legal
          basis: legitimate interest in enabling collaboration, Art.
          6(1)(f) GDPR.
        </p>
        <p>
          Support: whatever you choose to send to our support address,
          used only to answer you. Legal basis: legitimate interest,
          Art. 6(1)(f) GDPR.
        </p>
        <p>
          Feedback: when you send the feedback form, we store your
          message, the screenshot if you attach one, the page you were
          on, and your browser type, together with your account (if you
          are signed in) or the reply address you chose to give (if you
          are not). A copy is emailed to our support address. We use it
          only to fix problems, improve SimpleSLR, and reply to you, and
          delete it after 12 months. Legal basis: legitimate interest,
          Art. 6(1)(f) GDPR.
        </p>
        <p>
          Technical logs: our hosting providers process IP addresses and
          request metadata for a short time to deliver the site and keep
          it secure. Legal basis: legitimate interest, Art. 6(1)(f)
          GDPR.
        </p>
        <p>
          Where your data is stored: our database, sign in, and file
          storage run in Supabase&apos;s Ireland region, and our server
          functions run in Vercel&apos;s Dublin region, both in the EU.
          Vercel delivers pages through a worldwide network, normally
          from a location near you.
        </p>
        <p>
          Usage statistics: we use Vercel Web Analytics to count page
          views in aggregate (page, referrer, country, browser, and
          device type). It sets no cookies and stores no IP addresses;
          visitors are distinguished only by a hash that is discarded
          after 24 hours. Legal basis: legitimate interest, Art. 6(1)(f)
          GDPR.
        </p>
      </LegalSection>

      <LegalSection heading="AI features and your API key">
        <p>
          The AI prescreen and the reading room concept pass are
          optional and only run when you start them with your own
          Anthropic or OpenAI API key. Your key is saved only in your
          own browser, travels with each request, and is relayed
          straight to the provider through our server in the EU. It is
          never stored or logged on our server. When you run these
          features, the text of the records involved (titles, abstracts,
          and extracts of uploaded PDFs) is sent to the provider you
          chose. Because the request runs on your own key, you are the
          provider&apos;s customer: the provider processes that text
          under its agreement with you, not as our processor, and may
          process it outside the EU (Anthropic and OpenAI are based in
          the United States). If you use AI features for an institution,
          check that its rules allow this.
        </p>
        <p>
          The AI features make suggestions about papers, not decisions
          about people. Every AI mark is visible, auditable, and
          reversible by the review team, and no automated decision
          within the meaning of Art. 22 GDPR is made about you.
        </p>
      </LegalSection>

      <LegalSection heading="OpenProject integration">
        <p>
          A review owner can link a review to their team&apos;s own
          OpenProject instance. Only then does SimpleSLR&apos;s server
          send that review&apos;s stage progress (percentages, statuses
          and short count summaries such as &ldquo;412 of 980
          screened&rdquo;) to the linked work packages, and read back
          their dates, assignee names and the OpenProject users of that
          project for the optional team mapping. No record titles,
          abstracts, decisions or full texts are sent. The API token is
          stored encrypted and is deleted when the owner disconnects.
          The legal basis is Art. 6(1)(f) GDPR (the team&apos;s interest
          in coordinating its own project plan).
        </p>
      </LegalSection>

      <LegalSection heading="Zotero integration">
        <p>
          A review owner can link a review to a Zotero library (their own
          or a group). Only then does SimpleSLR&apos;s server read from
          that library: the references, tags and notes of items in the
          collections the team imports, and the PDF files attached to
          studies that pass title and abstract screening, which are stored
          with the review&apos;s other full texts. When a member clicks
          Send to Zotero, the server writes the bibliographic details of
          included studies that are not in Zotero yet, the team&apos;s
          settled screening decisions, exclusion reasons and concept codes
          as tags, the final extracted data, concept codes and excerpts as
          a note, and the
          review&apos;s stored full-text PDFs as attachments, to linked
          items in that library. Individual reviewers&apos; opinions,
          names and comments are not sent. The API key is stored encrypted
          and is deleted when the owner disconnects. The legal basis is
          Art. 6(1)(f) GDPR (the team&apos;s interest in managing its own
          references).
        </p>
      </LegalSection>

      <LegalSection heading="Mendeley integration">
        <p>
          A review owner can link a review to a Mendeley library (their own
          or a private group) by signing in at Mendeley, a service of
          Elsevier. SimpleSLR never sees the Mendeley password; it stores
          the sign-in tokens Mendeley issues, encrypted, and deletes them
          when the owner disconnects, leaves the review or deletes their
          account. The data read and written is the same as for Zotero:
          references, tags, notes and PDFs of documents in the collections the
          team imports, and, when a member clicks Send to Mendeley, the
          team&apos;s settled decisions, exclusion reasons and concept codes
          as tags, codes and excerpts as a note, and stored full-text PDFs.
          Individual reviewers&apos; opinions, names and comments are not
          sent. Mendeley processes this data under Elsevier&apos;s own terms
          and privacy policy, which the owner accepted when creating their
          Mendeley account. The legal basis is Art. 6(1)(f) GDPR (the
          team&apos;s interest in managing its own references).
        </p>
      </LegalSection>

      <LegalSection heading="Calendar feed">
        <p>
          Each user can create a private calendar link that shows their
          review deadlines in a calendar app. It contains only review
          titles, stage names, due dates, progress percentages and links to
          the reviews; no teammates&apos; names, records or emails. The link
          is a long random secret stored as a hash and in encrypted form;
          resetting it on the dashboard stops the old link at once, and it
          is deleted with the account. When you subscribe in a calendar
          service such as Google Calendar or Outlook, that service fetches
          the feed from its own servers and stores the events under its
          terms; that is your choice and is not needed to use SimpleSLR.
          Our hosting provider&apos;s short-lived request logs record the
          link&apos;s address like any other request. The legal basis is
          Art. 6(1)(b) GDPR (providing the feature you asked for).
        </p>
      </LegalSection>

      <LegalSection heading="Cookies and local storage">
        <p>
          We set only the cookies that are strictly necessary for
          signing in, all first party: the Supabase session cookie
          (named sb-…-auth-token, sometimes split into numbered parts),
          which keeps you signed in and is refreshed while you use the
          service, and a short-lived sb-…-code-verifier cookie that
          exists only during a sign in and secures the exchange. Our
          usage statistics are cookieless, and there is no tracking, no
          advertising, and no third party cookies, which is why we do
          not show a cookie banner.
        </p>
        <p>
          Your browser&apos;s local storage holds your interface theme,
          your AI API keys if you save them, your screening view
          preference, and AI cost calibration figures. None of this is
          transmitted to us; keys travel only to the AI provider you
          chose, per request.
        </p>
        <p>
          The optional Google sign in loads Google&apos;s sign in
          script only after you click the Google button; merely opening
          the login page contacts no third party. From that click on,
          Google processes the sign in under its own privacy policy.
        </p>
      </LegalSection>

      <LegalSection heading="Who helps us run the service">
        <p>
          We use a small set of processors: Vercel (web hosting and
          cookieless usage statistics),
          Supabase (database, authentication, and file storage), Resend
          (transactional email such as confirmation and invitation
          messages, and forwarding feedback to our support address), and ImprovMX (forwarding of mail sent to our
          support address). If you choose to sign in with Google, Google
          processes that sign in under its own terms. These processors
          are bound by data processing agreements. Some of them are US
          companies or use US subprocessors; where personal data leaves
          the EU or EEA, it is safeguarded by the EU-US Data Privacy
          Framework or EU standard contractual clauses, as applicable.
          AI providers are not on this list because you use them with
          your own key, as described above.
        </p>
        <p>
          To find papers and open access copies, our server sends DOIs,
          titles, and search terms to OpenAlex, a public scholarly
          database. These lookups contain no information about you.
        </p>
        <p>
          SimpleSLR is a tool for academic research and is not directed
          at children.
        </p>
      </LegalSection>

      <LegalSection heading="How long we keep data">
        <p>
          Your account data is kept until you delete your account.
          Review content is kept until the project is deleted by an
          owner (Settings, General, Delete this review), or until it is
          removed through account deletion as described below. An
          invitation is deleted when it is accepted or withdrawn.
          Feedback, including screenshots and the emailed copy, is
          deleted after 12 months, or sooner on request. Provider logs
          are short lived and governed by the providers&apos; retention
          schedules.
        </p>
      </LegalSection>

      <LegalSection heading="Deleting your account">
        <p>
          You can delete your account at any time from the dashboard.
          Reviews in which you are the only member are erased
          permanently, including uploaded PDFs. In team reviews your
          membership is removed and your name and email are erased, and
          your screening contributions remain attributed to an anonymous
          &quot;Deleted user&quot; so the team&apos;s scientific audit
          trail stays intact. Invitations addressed to you and feedback
          you sent while signed in are deleted too. If you are the only
          owner of a team
          review, you are asked to hand ownership to a teammate or
          delete that review first.
        </p>
      </LegalSection>

      <LegalSection heading="Your rights">
        <p>
          Under the GDPR you have the right to access, rectification,
          erasure, restriction of processing, data portability, and
          objection to processing based on legitimate interests. The
          Report and Synthesize pages let you export your review data as
          CSV files at any time. To exercise any right, write to{" "}
          <a className="underline underline-offset-2" href="mailto:support@simpleslr.de">
            support@simpleslr.de
          </a>
          .
        </p>
        <p>
          <strong>Right to object (Art. 21 GDPR):</strong> where we
          process your data on the basis of legitimate interests (Art.
          6(1)(f) GDPR), you can object at any time for reasons arising
          from your particular situation. We will then stop, unless we
          can show compelling legitimate grounds that override your
          interests, or the processing is needed to establish, exercise,
          or defend legal claims.
        </p>
        <p>
          You also have the right to lodge a complaint with a data
          protection supervisory authority. The authority responsible
          for us is Der Landesbeauftragte für den Datenschutz und die
          Informationsfreiheit Rheinland-Pfalz (LfDI RLP), Hintere
          Bleiche 34, 55116 Mainz, Germany, but you may also contact the
          authority where you live or work.
        </p>
      </LegalSection>

      <LegalSection heading="Changes">
        <p>
          If we change how the service handles data, we will update this
          page and its date. Substantial changes will be announced in
          the app.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
