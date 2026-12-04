import type { ReactNode } from "react";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import BackLink from "@/components/BackLink";

/**
 * Shared shell for the legal pages (/privacy, /terms, /imprint):
 * a readable single column, section helpers, and the site footer.
 */
export default function LegalPage({
  title,
  updated,
  children,
  back,
}: {
  title: string;
  /** Omit on pages that aren't legal notices (e.g. /feedback). */
  updated?: string;
  children: ReactNode;
  /** Return to the previous page instead of the home page (help pages). */
  back?: { label: string; fallback: string };
}) {
  const backCls =
    "text-sm text-zinc-500 underline-offset-4 hover:text-zinc-700 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200";
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
        {back && (
          <div className="mb-5">
            <BackLink fallback={back.fallback} label={back.label} className={backCls} />
          </div>
        )}
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          {title}
        </h1>
        {updated ? (
          <p className="mt-1 mb-8 text-sm text-zinc-500 dark:text-zinc-400">
            Last updated {updated}
          </p>
        ) : (
          <div className="mb-6" />
        )}
        <div className="flex flex-col gap-7">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}

export function LegalSection({
  heading,
  id,
  children,
}: {
  heading: string;
  /** Anchor for in-page links, e.g. the Guide's step list. */
  id?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6">
      <h2 className="mb-2 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
        {heading}
      </h2>
      <div className="flex flex-col gap-3 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
        {children}
      </div>
    </section>
  );
}
