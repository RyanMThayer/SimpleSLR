import Link from "next/link";
import SiteFooter from "@/components/SiteFooter";
import FeatureIcon, { type FeatureIconName } from "@/components/FeatureIcons";
import { isSupabaseConfigured } from "@/lib/supabase/server";

/**
 * The landing page: a restrained, academic front door. Everything it
 * claims maps to a shipped feature; keep it that way when editing.
 */

const FEATURES: {
  icon: FeatureIconName;
  title: string;
  body: string;
  href?: string;
  cta?: string;
}[] = [
  {
    icon: "prisma",
    title: "PRISMA 2020 screening and reporting",
    body: "Screening with per criterion hotkeys and a complete audit trail; exports include the verbatim PRISMA flow diagram, a written summary, and the screening log.",
  },
  {
    icon: "dual",
    title: "Independent screening",
    body: "Blind dual screening with a configurable number of opinions per stage. Disagreements surface for discussion and every resolution is logged.",
  },
  {
    icon: "snowball",
    title: "Snowballing with a citation map",
    body: "Backward and forward citation searching from your included papers, with per seed provenance, corpus level deduplication, and an interactive map.",
  },
  {
    icon: "concepts",
    title: "Concept centric synthesis",
    body: "A Webster and Watson concept matrix wired to a PDF reading room: verbatim excerpts, anchored quotes, and per concept exports.",
  },
  {
    icon: "ai",
    title: "Optional AI assistance",
    body: "Turn AI on or off when you set up a review. When it's on, AI prescreens titles and abstracts and suggests concepts with verified quotes, using your own API key. Your team makes every final decision. The audit log and report show which stages used AI, so you can also prove none did.",
  },
  {
    icon: "openproject",
    title: "Integrates with OpenProject",
    body: "Link a review to a work package in OpenProject in three steps. Dates and assignees come from OpenProject, and SimpleSLR keeps the stage progress up to date there.",
    href: "/help/openproject",
    cta: "See the setup guide",
  },
  {
    icon: "zotero",
    title: "Works with Zotero",
    body: "Import Zotero collections and keep them in sync, read the PDFs, tags and notes your team already has in Zotero, and send decisions, codes and included studies back to a shared group library, ready to cite while you write.",
    href: "/help/zotero",
    cta: "See the setup guide",
  },
  {
    icon: "privacy",
    title: "Privacy and data handling",
    body: "Your data is hosted in the EU, the site serves no ads, and it uses only cookieless, aggregate page view statistics. API keys are stored only in your browser, uploaded PDFs are visible only to your project team, review data exports as CSV at any time, and you can delete a review or your account whenever you like.",
    href: "/privacy",
    cta: "Read the privacy policy",
  },
];

const STEPS = [
  {
    title: "Import",
    body: "Database exports and manual entries, deduplicated on arrival.",
  },
  {
    title: "Screen",
    body: "Titles and abstracts, then full texts, against your criteria.",
  },
  {
    title: "Snowball",
    body: "Citation search outward from the included papers.",
  },
  {
    title: "Synthesize",
    body: "Read, excerpt, and build the concept matrix.",
  },
  {
    title: "Report",
    body: "PRISMA diagram, methods text, and exports.",
  },
];

export default function Home() {
  const configured = isSupabaseConfigured();

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-5">
        <span className="font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          SimpleSLR
        </span>
        {configured && (
          <nav>
            <Link
              href="/login"
              className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Sign in
            </Link>
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6">
        <section className="mx-auto max-w-3xl pt-14 pb-16 text-center sm:pt-20">
          <h1 className="font-serif text-4xl font-semibold tracking-tight text-zinc-900 sm:text-[44px] sm:leading-[1.15] dark:text-zinc-50">
            A tool for systematic literature reviews
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-8 text-zinc-600 dark:text-zinc-400">
            SimpleSLR is a free (and soon open-source), collaborative
            environment for conducting systematic literature reviews, built for Information Systems and
            digital government research. It supports title/abstract and
            full-text screening reported to PRISMA 2020 (Page et al., 2021),
            backward and forward snowballing (Wohlin, 2014), and
            concept-centric synthesis (Webster &amp; Watson, 2002), and it
            logs every decision for the methods section.
          </p>
          {configured ? (
            <>
              <div className="mt-8 flex justify-center">
                <Link
                  href="/login"
                  className="flex h-11 items-center rounded-md bg-teal-700 px-7 text-[15px] font-medium text-zinc-50 transition-colors hover:bg-teal-800 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
                >
                  Start a review
                </Link>
              </div>
              <p className="mt-4 text-sm text-zinc-500 dark:text-zinc-400">
                <Link
                  href="/privacy"
                  className="underline-offset-4 hover:text-zinc-700 hover:underline dark:hover:text-zinc-200"
                >
                  Hosted in the EU. No tracking cookies. Delete your data
                  anytime.
                </Link>
              </p>
            </>
          ) : (
            <div className="mx-auto mt-8 max-w-md rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
              Backend not configured yet. Add the Supabase environment
              variables described in SETUP.md, then redeploy.
            </div>
          )}
        </section>

        <section aria-label="How it works" className="border-y border-zinc-200 py-10 dark:border-zinc-800">
          <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-3 lg:flex-col lg:gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-700 text-sm font-semibold text-teal-700 tabular-nums dark:border-teal-400 dark:text-teal-400">
                  {i + 1}
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {s.title}
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                    {s.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className="py-16">
          <h2 className="mb-8 text-center font-serif text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            What SimpleSLR covers
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="group rounded-xl border border-zinc-200 bg-white p-5 transition-colors hover:border-teal-200 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-teal-900"
              >
                <FeatureIcon name={f.icon} />
                <h3 className="mb-2 font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                  {f.title}
                </h3>
                <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                  {f.body}
                </p>
                {f.href && (
                  <Link
                    href={f.href}
                    className="mt-2 inline-block text-sm font-medium text-teal-700 underline underline-offset-2 dark:text-teal-400"
                  >
                    {f.cta}
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>

        {configured && (
          <section className="mb-16 rounded-2xl border border-zinc-200 bg-white px-6 py-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="font-serif text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              Free to use
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-zinc-600 dark:text-zinc-400">
              SimpleSLR is free for any research team. The optional AI
              features run on your own Anthropic or OpenAI API key;
              nothing else requires payment.
            </p>
            <Link
              href="/login"
              className="mt-6 inline-flex h-10 items-center rounded-md bg-teal-700 px-7 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
            >
              Create an account
            </Link>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
