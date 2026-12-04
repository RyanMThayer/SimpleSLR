import type { Metadata } from "next";
import Image from "next/image";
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
      </LegalSection>

      <section aria-labelledby="developer-heading">
        <h2
          id="developer-heading"
          className="mb-3 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50"
        >
          Developer
        </h2>
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-col items-start gap-5 border-b border-zinc-200 p-6 sm:flex-row sm:items-center dark:border-zinc-800">
            <Image
              src="/about/ryan-thayer.jpg"
              alt="Portrait of Ryan Thayer"
              width={112}
              height={112}
              className="h-28 w-28 shrink-0 rounded-full object-cover ring-1 ring-zinc-200 dark:ring-zinc-700"
            />
            <p className="font-serif text-lg leading-7 text-zinc-900 dark:text-zinc-50">
              Developed by{" "}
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
          </div>
          <div className="flex flex-col gap-3 border-l-2 border-teal-700 p-6 text-sm leading-7 text-zinc-700 dark:border-teal-400 dark:text-zinc-300">
            <p>
              I developed this platform as an internal tool to help myself
              complete systematic literature reviews in teams alongside my
              coursework. I built this after struggling with organizing
              colleagues in completing reviews via Excel spreadsheets and
              Zotero notes and dealing with misalignment of information. I
              figured it could help others as well, so I added some
              additional features, integrations, and optional AI assistance.
              Once it is more complete, I plan on making it open source so it
              can be adapted for different teams more easily and self-hosted.
            </p>
            <p>
              I grounded the development of the platform in relevant
              academic literature so that it can fit right into how
              systematic literature reviews are conducted now. I hope it
              helps out your team, and I would appreciate your feedback and
              ideas.
            </p>
            <p className="mt-1">
              Best regards,
              <br />
              <span className="font-serif text-base text-zinc-900 dark:text-zinc-100">
                Ryan
              </span>
            </p>
          </div>
        </div>
      </section>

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
