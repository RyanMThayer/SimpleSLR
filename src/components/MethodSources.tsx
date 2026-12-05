import { Fragment } from "react";
import {
  apaSegments,
  citeNarrative,
  citeParenthetical,
  refById,
  type Reference,
} from "@/lib/references";

const linkClass =
  "text-teal-700 underline underline-offset-2 dark:text-teal-400";

/**
 * One reference as an APA 7 entry: author list, year, title, source in
 * italics where APA sets it so, and the DOI as a https://doi.org link.
 * The /references list and every Sources block render entries with
 * this component, so they always look the same.
 */
export function ApaReference({ reference }: { reference: Reference }) {
  return (
    <>
      {apaSegments(reference).map((s, i) =>
        s.link ? (
          <a
            key={i}
            href={s.text}
            target="_blank"
            rel="noreferrer"
            className={`wrap-anywhere ${linkClass}`}
          >
            {s.text}
          </a>
        ) : s.italic ? (
          <i key={i}>{s.text}</i>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        )
      )}
    </>
  );
}

/**
 * An in-text citation in APA 7 form, each name linked to its entry on
 * /references. Parenthetical by default: "(Wohlin, 2014; Webster &
 * Watson, 2002)". With `narrative`: "Wohlin (2014)". Inside buttons,
 * where links cannot go, use citeGroup() from references.ts instead.
 */
export function Cite({
  ids,
  narrative = false,
  projectId,
  location,
}: {
  ids: string[];
  narrative?: boolean;
  /** Set inside a project so /references links back to its Report. */
  projectId?: string;
  /** Narrative only: the passage cited, e.g. "section 6.3". */
  location?: string;
}) {
  const href = (id: string) =>
    projectId
      ? `/references?from=report&project=${projectId}#${id}`
      : `/references#${id}`;
  const one = (id: string) => {
    const r = refById(id);
    const text = narrative ? citeNarrative(r, location) : citeParenthetical(r);
    return (
      <a href={href(id)} className={linkClass}>
        {text}
      </a>
    );
  };
  if (narrative) {
    return (
      <>
        {ids.map((id, i) => (
          <Fragment key={id}>
            {i > 0 && (i === ids.length - 1 ? " and " : ", ")}
            {one(id)}
          </Fragment>
        ))}
      </>
    );
  }
  return (
    <>
      (
      {ids.map((id, i) => (
        <Fragment key={id}>
          {i > 0 && "; "}
          {one(id)}
        </Fragment>
      ))}
      )
    </>
  );
}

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
        {sources.map(({ id, where }) => (
          <li key={id} className="pl-4 -indent-4">
            <ApaReference reference={refById(id)} />
            {where && (
              <span className="text-zinc-500 dark:text-zinc-400">
                {" "}
                ({where})
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
