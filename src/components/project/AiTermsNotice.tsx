/**
 * The terms of use notice shown when AI is turned on, on the new
 * project screen and in Project settings. Informational only, and
 * worded as guidance rather than legal advice.
 */
export default function AiTermsNotice({ className = "" }: { className?: string }) {
  return (
    <div
      className={`rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100 ${className}`}
    >
      <p className="mb-1.5 font-semibold">Before you use AI with papers</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          Uploading a PDF here to read and code it is fine, but sending its{" "}
          <strong>full text</strong> to an AI provider (Anthropic or OpenAI,
          through your own API key) can break the terms of the publisher,
          journal or library you got it from, especially for subscription
          papers.
        </li>
        <li>
          SimpleSLR automatically checks each paper&apos;s open access status
          by DOI (OpenAlex, which uses Unpaywall&apos;s data); this cannot be
          turned off. Before the AI pass reads a paper that is not openly
          licensed, you will see a warning and can proceed or skip. Your
          choice is logged for the team.
        </li>
        <li>
          The AI prescreen sends only titles and abstracts, the same metadata
          indexing services already share, so it does not ask paper by paper.
          Some publishers still restrict abstracts; check your library&apos;s
          terms if unsure.
        </li>
        <li>
          Open access status is a guide, not a guarantee. Each reviewer is
          responsible for the terms that apply to their own copies.
        </li>
      </ul>
    </div>
  );
}
