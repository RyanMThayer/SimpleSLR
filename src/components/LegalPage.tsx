import { Children, isValidElement, type ReactNode } from "react";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import BackLink from "@/components/BackLink";
import SectionNav from "@/components/SectionNav";

/**
 * The shared shell for every long-form public page (Methods, Guide
 * subpages, About, Privacy, Terms, Imprint, Feedback): site header,
 * title block, the left-hand SectionNav built from the LegalSection
 * headings, the content column, and the site footer. The Guide
 * overview uses the same widths and SectionNav. Use this instead of
 * writing a new page layout.
 */
export default function LegalPage({
  title,
  updated,
  intro,
  children,
  back,
}: {
  title: string;
  /** Omit on pages that aren't legal notices (e.g. /feedback). */
  updated?: string;
  /** A short paragraph under the title. */
  intro?: ReactNode;
  children: ReactNode;
  /** Return to the previous page instead of the home page (help pages). */
  back?: { label: string; fallback: string };
}) {
  const backCls =
    "text-sm text-zinc-500 underline-offset-4 hover:text-zinc-700 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200";
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-8">
        {back && (
          <div className="mb-5">
            <BackLink fallback={back.fallback} label={back.label} className={backCls} />
          </div>
        )}
        <div className="max-w-2xl">
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {title}
          </h1>
          {updated && <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Last updated {updated}</p>}
          {intro && <div className="mt-3 text-[15px] leading-7 text-zinc-600 dark:text-zinc-400">{intro}</div>}
        </div>
        <div className="mt-8 lg:grid lg:grid-cols-[200px_1fr] lg:gap-10">
          <SectionNav items={headingsOf(children).map((h) => ({ id: slug(h), label: h }))} />
          <div className="flex min-w-0 flex-col gap-7">{children}</div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

export function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function headingsOf(children: ReactNode): string[] {
  return Children.toArray(children).flatMap((c) =>
    isValidElement<{ heading?: unknown }>(c) && typeof c.props.heading === "string" ? [c.props.heading] : []
  );
}

export function LegalSection({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  return (
    <section id={slug(heading)} className="scroll-mt-24">
      <h2 className="mb-2 font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
        {heading}
      </h2>
      <div className="flex flex-col gap-3 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
        {children}
      </div>
    </section>
  );
}
