/**
 * The left-hand section list used by every long-form public page
 * (Guide, Methods, About, legal pages): a row of chips on small
 * screens, a sticky list on large ones. Used inside SitePage's grid.
 */
export type NavItem = { id: string; label: string };

export default function SectionNav({
  items,
  numbered = false,
  label = "On this page",
  footer,
}: {
  items: NavItem[];
  /** Show a step number before each item (the Guide's six steps). */
  numbered?: boolean;
  label?: string;
  /** Extra links under a divider on large screens. */
  footer?: NavItem[];
}) {
  if (items.length === 0) return <div aria-hidden="true" />;
  return (
    <nav aria-label={label} className="mb-8 lg:mb-0">
      <ol className="flex gap-2 overflow-x-auto pb-1 lg:sticky lg:top-24 lg:flex-col lg:gap-1 lg:overflow-visible">
        {items.map((s, i) => (
          <li key={s.id} className="shrink-0">
            <a
              href={`#${s.id}`}
              className="flex items-center gap-2.5 whitespace-nowrap rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-700 transition-colors hover:border-teal-300 hover:text-zinc-900 lg:whitespace-normal lg:rounded-md lg:border-transparent lg:bg-transparent lg:px-2 lg:hover:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100 lg:dark:border-transparent lg:dark:bg-transparent lg:dark:hover:bg-zinc-900"
            >
              {numbered && (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-teal-700 text-[11px] font-semibold tabular-nums text-teal-700 dark:border-teal-400 dark:text-teal-400">
                  {i + 1}
                </span>
              )}
              {s.label}
            </a>
          </li>
        ))}
        {footer?.map((f, i) => (
          <li
            key={f.id}
            className={`hidden lg:block ${i === 0 ? "lg:mt-4 lg:border-t lg:border-zinc-200 lg:pt-4 dark:lg:border-zinc-800" : ""}`}
          >
            <a
              href={`#${f.id}`}
              className="block rounded-md px-2 py-1.5 text-sm text-zinc-500 hover:bg-white hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            >
              {f.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
