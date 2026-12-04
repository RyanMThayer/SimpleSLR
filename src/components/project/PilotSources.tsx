import { refById } from "@/lib/references";

/**
 * The methodological sources for the pilot screening round, with
 * links to the passages themselves, so a team can read how piloting
 * is meant to be done. Kept in one place for Settings and the pilot
 * page.
 */
const PILOT_SOURCES: { id: string; where: string }[] = [
  { id: "kitchenham2007", where: "sections 6.2.1 and 6.2.3" },
  { id: "lefebvre2025", where: "section 4.6.4" },
];

export default function PilotSources({ className = "" }: { className?: string }) {
  return (
    <div className={`text-xs leading-5 text-zinc-600 dark:text-zinc-400 ${className}`}>
      <p className="font-medium text-zinc-700 dark:text-zinc-300">Sources</p>
      <ul className="mt-0.5 flex flex-col gap-0.5">
        {PILOT_SOURCES.map(({ id, where }) => {
          const r = refById(id);
          const names = r.authors.split(", ");
          const authors = names.length > 3 ? `${names[0]} et al.` : r.authors;
          return (
            <li key={id}>
              {authors} ({r.year}). <i>{r.title}</i>. {r.venue}, {where}.{" "}
              {r.url && (
                <a
                  href={r.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-teal-700 underline underline-offset-2 dark:text-teal-400"
                >
                  {id === "kitchenham2007" ? "PDF" : "Read online"}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
