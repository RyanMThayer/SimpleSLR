import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Exporting to other tools · SimpleSLR",
  description:
    "What SimpleSLR exports as RIS, BibTeX and CSV, for EndNote, Citavi and other reference managers.",
};

const link = "text-teal-700 underline underline-offset-2 dark:text-teal-400";

/**
 * What the export buttons write, for reference managers without a
 * direct link. Keep in step with src/lib/export.ts and the Exports
 * section of PrismaClient.
 */
export default function ExportHelpPage() {
  return (
    <LegalPage
      title="Exporting to other tools"
      updated="December 5, 2026"
      back={{ label: "Back", fallback: "/guide" }}
      intro="Every export is a file download. RIS opens in EndNote, Citavi and most other reference managers; BibTeX in LaTeX tools; CSV in Excel, R or SPSS."
    >
      <LegalSection heading="Citations">
        <p>
          Under <i>Report &gt; Exports</i>, download the studies included after title and abstract screening or after
          full text screening, as RIS or BibTeX.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Each entry has the title, authors, year, venue, DOI, URL and abstract.</li>
          <li>
            Entries are typed as journal articles, since SimpleSLR does not record publication types. Correct the type
            in your reference manager where needed.
          </li>
          <li>
            When data extraction is on, each study&apos;s final extracted data goes with it as a note (the RIS{" "}
            <code>N1</code> field, the BibTeX <code>note</code> field).
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Decisions and exclusion reasons">
        <p>
          RIS and BibTeX files do not carry screening decisions. Two CSV files do:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b>All records</b>: every record with its source, its title/abstract and full text outcomes, the exclusion
            reasons given, and whether the AI prescreen removed it.
          </li>
          <li>
            <b>Screening log</b>: every decision, change and conflict resolution, with who made it and when.
          </li>
        </ul>
        <p>
          <Link href="/guide/zotero" className={link}>
            Zotero
          </Link>{" "}
          and{" "}
          <Link href="/guide/mendeley" className={link}>
            Mendeley
          </Link>{" "}
          receive decisions and exclusion reasons directly, as tags.
        </p>
      </LegalSection>

      <LegalSection heading="Extracted data and synthesis">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <i>Report</i>: study characteristics, appraisal and cross-tabulation as CSV.
          </li>
          <li>
            <i>Concept matrix</i>: the matrix, quotes, codebook and the log of concept changes as CSV.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="Full backup">
        <p>
          <i>Report &gt; Exports &gt; Full backup (JSON)</i> holds the complete review: records, decisions, exclusion reasons,
          appraisal, extraction, concepts, excerpts and the AI and audit logs.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
