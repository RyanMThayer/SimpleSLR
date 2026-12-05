import type { Metadata } from "next";
import LegalPage, { LegalSection } from "@/components/LegalPage";
import { REFERENCE_GROUPS, formatReference } from "@/lib/references";

export const metadata: Metadata = {
  title: "References · SimpleSLR",
  description:
    "The methodological literature SimpleSLR's review workflow is built on.",
};

/**
 * Public works-cited page. Every procedure in the tool traces to
 * published systematic literature review methodology; this page
 * lists the sources, grouped by what they ground, so review teams
 * can cite them in their manuscripts alongside the tool.
 */
export default async function ReferencesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; project?: string }>;
}) {
  // Arriving from a project's Report page carries the project id, so
  // the back link returns there instead of the public landing page.
  const sp = await searchParams;
  const projectId =
    sp.from === "report" && /^[0-9a-f-]{36}$/i.test(sp.project ?? "")
      ? sp.project
      : null;
  return (
    <LegalPage
      title="References"
      back={projectId ? { label: "Back to the report", fallback: `/projects/${projectId}/prisma` } : undefined}
      intro={
        <p>
          SimpleSLR&apos;s workflow is not invented here: each procedure
          follows published systematic literature review methodology,
          from the PRISMA 2020 reporting standard to the Webster and
          Watson tradition of literature reviews in information systems.
          These are the
          sources the process is built on, grouped by what they ground in
          the tool. The Report page inside a project cites them next to
          the procedures your review actually used, so you can carry the
          citations into your manuscript.
        </p>
      }
    >
      {REFERENCE_GROUPS.map((group) => (
        <LegalSection key={group.title} heading={group.title}>
          <ul className="flex flex-col gap-4">
            {group.refs.map((r) => (
              <li
                key={r.id}
                id={r.id}
                className="scroll-mt-24 border-l-2 border-zinc-200 pl-4 dark:border-zinc-800"
              >
                <p className="text-sm leading-6 text-zinc-800 dark:text-zinc-200">
                  {r.doi ? (
                    <>
                      {formatReference(r).replace(` doi:${r.doi}`, " ")}
                      <a
                        className="underline underline-offset-2"
                        href={`https://doi.org/${r.doi}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        doi:{r.doi}
                      </a>
                    </>
                  ) : r.url ? (
                    <>
                      {formatReference(r)}{" "}
                      <a className="underline underline-offset-2" href={r.url} target="_blank" rel="noreferrer">
                        link
                      </a>
                    </>
                  ) : (
                    formatReference(r)
                  )}
                </p>
                <p className="mt-1 text-[13px] leading-5 text-zinc-500 dark:text-zinc-400">{r.note}</p>
              </li>
            ))}
          </ul>
        </LegalSection>
      ))}
    </LegalPage>
  );
}
