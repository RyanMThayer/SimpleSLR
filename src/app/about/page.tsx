import type { Metadata } from "next";
import { Cite } from "@/components/MethodSources";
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
          2020 reporting <Cite ids={["page2021"]} /> to snowballing{" "}
          <Cite ids={["wohlin2014"]} />{" "}
          and concept-centric synthesis <Cite ids={["websterwatson2002"]} />, and it
          logs each decision so the methods section can be written from
          the record. The{" "}
          <Link href="/references" className={link}>
            Methods
          </Link>{" "}
          page lists the sources.
        </p>
      </LegalSection>

      <LegalSection heading="Developer">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-7">
          <Image
            src="/about/ryan-thayer.jpg"
            alt="Ryan Thayer"
            width={144}
            height={180}
            className="h-[180px] w-36 shrink-0 rounded-sm object-cover"
          />
          <div className="flex max-w-prose flex-col gap-3">
            <p>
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
            <p>
              I developed this platform as an internal tool to help myself
              complete systematic literature reviews in teams alongside my
              coursework. I built this after struggling with organizing
              colleagues in completing reviews via Excel spreadsheets and
              Zotero notes and dealing with misalignment of information. I
              figured it could help others as well, so I added some
              additional features, integrations, and optional AI assistance.
              Once it is more complete, I plan on making it open source so it
              can be self-hosted and adapted for different teams more easily.
            </p>
            <p>
              I grounded the development of the platform in relevant
              academic literature so that it can fit right into how
              systematic literature reviews are conducted now. I hope it
              helps out your team, and I would appreciate your feedback and
              ideas.
            </p>
            <p>
              Best regards,
              <br />
              Ryan
            </p>
          </div>
        </div>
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
