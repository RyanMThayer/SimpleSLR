import { apaParts, refById } from "@/lib/references";

export type MethodSource = {
  /** Reference id from src/lib/references.ts. */
  id: string;
  /** The passage that grounds the feature, e.g. "Section 6.3". */
  where?: string;
};

/**
 * The methodological sources behind a feature, as APA 7 entries with
 * a link to the original. Every method card uses this one component so
 * sources always look the same.
 */
export default function MethodSources({
  sources,
  className = "",
}: {
  sources: MethodSource[];
  className?: string;
}) {
  return (
    <div
      className={`text-xs leading-5 text-zinc-600 dark:text-zinc-400 ${className}`}
    >
      <p className="font-medium text-zinc-700 dark:text-zinc-300">
        {sources.length === 1 ? "Source" : "Sources"}
      </p>
      <ul className="mt-0.5 flex flex-col gap-1">
        {sources.map(({ id, where }) => {
          const p = apaParts(refById(id));
          return (
            <li key={id} className="pl-4 -indent-4">
              {p.authors} ({p.year}). {p.journal ? p.title : <i>{p.title}</i>}.{" "}
              {p.journal ? (
                <>
                  <i>
                    {p.journal.name}, {p.journal.volume}
                  </i>
                  {p.journal.issue && `(${p.journal.issue})`}
                  {p.journal.pages && `, ${p.journal.pages}`}.
                </>
              ) : (
                <>{p.venue}.</>
              )}{" "}
              {p.link && (
                <a
                  href={p.link}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all text-teal-700 underline underline-offset-2 dark:text-teal-400"
                >
                  {p.link}
                </a>
              )}
              {where && (
                <span className="text-zinc-500 dark:text-zinc-400">
                  {" "}
                  ({where})
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
