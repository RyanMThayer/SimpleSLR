import { Children, isValidElement, type ReactNode } from "react";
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
  wide,
}: {
  title: string;
  /** Omit on pages that aren't legal notices (e.g. /feedback). */
  updated?: string;
  children: ReactNode;
  /** Return to the previous page instead of the home page (help pages). */
  back?: { label: string; fallback: string };
  /** Guide pages: full guide width with an "On this page" list beside the text. */
  wide?: boolean;
}) {
  const backCls =
    "text-sm text-zinc-500 underline-offset-4 hover:text-zinc-700 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200";
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <SiteHeader />
      <main className={`mx-auto w-full flex-1 px-6 py-10 ${wide ? "max-w-6xl sm:px-8" : "max-w-3xl"}`}>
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
        {wide ? (
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_14rem]">
            <div className="flex min-w-0 flex-col gap-7">{children}</div>
            <nav aria-label="On this page" className="hidden lg:block">
              <div className="sticky top-24 border-l border-zinc-200 pl-4 dark:border-zinc-800">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                  On this page
                </p>
                <ul className="flex flex-col gap-1.5 text-sm">
                  {headingsOf(children).map((h) => (
                    <li key={h}>
                      <a
                        href={`#${slug(h)}`}
                        className="text-zinc-600 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-100"
                      >
                        {h}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </nav>
          </div>
        ) : (
          <div className="flex flex-col gap-7">{children}</div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function slug(text: string): string {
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
