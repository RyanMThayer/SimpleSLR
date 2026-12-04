import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "About · SimpleSLR",
  description:
    "Why SimpleSLR exists, who develops it, and how to get in touch.",
};

const link = "text-teal-700 underline underline-offset-2 dark:text-teal-400";

export default function AboutPage() {
  return (
    <LegalPage title="About">
      <LegalSection heading="Why SimpleSLR">
        <p>
          SimpleSLR is a free tool for conducting systematic literature
          reviews, built for Information Systems and digital government
          research. It follows published review methodology, from PRISMA
          2020 reporting (Page et al., 2021) to snowballing (Wohlin, 2014)
          and concept-centric synthesis (Webster &amp; Watson, 2002), and it
          logs each decision so the methods section can be written from
          the record. The{" "}
          <Link href="/references" className={link}>
            Methods
          </Link>{" "}
          page lists the sources.
        </p>
        <p>
          The source code will be published as open source.
        </p>
      </LegalSection>

      <LegalSection heading="Developer">
        <p>
          SimpleSLR is developed by{" "}
          <a
            href="https://www.linkedin.com/in/rythayer"
            target="_blank"
            rel="noreferrer"
            className={link}
          >
            Ryan Thayer
          </a>
          , M.Sc. eGovernment student at the University of Koblenz.
        </p>
      </LegalSection>

      <LegalSection heading="Contact">
        <p>
          Questions and bug reports go to{" "}
          <a href="mailto:support@simpleslr.de" className={link}>
            support@simpleslr.de
          </a>
          . Suggestions are welcome through the{" "}
          <Link href="/feedback" className={link}>
            feedback form
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
