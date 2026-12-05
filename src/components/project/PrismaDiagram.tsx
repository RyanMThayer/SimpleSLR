"use client";

/**
 * The PRISMA 2020 flow diagram as rendered on the Report page, and the
 * record list a clicked box opens. Presentational: the Report computes
 * the layout and records; the Guide can render it with sample data.
 */

import type { RecordRow } from "@/lib/types";
import type { BoxLinks } from "@/lib/prismaFlow";
import type { Diagram } from "@/lib/prismaLayout";
import { tooltipFor } from "@/lib/prismaExport";

export default function PrismaDiagram({
  diagram,
  svgRef,
  links,
  clickable,
  selected,
  onSelect,
}: {
  diagram: Diagram;
  svgRef: React.RefObject<SVGSVGElement | null>;
  links: BoxLinks;
  /** Box keys that have a record list to show. */
  clickable: Set<string>;
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const { boxes, arrows, width, height } = diagram;
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      style={{ maxWidth: width, background: "#ffffff" }}
    >
      <defs>
        <marker
          id="arrow"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0,0 L8,4 L0,8 z" fill="#3f3f46" />
        </marker>
      </defs>
      {arrows.map((pts, i) => (
        <path
          key={i}
          d={pts
            .map(([x, y], pi) => `${pi === 0 ? "M" : "L"} ${x} ${y}`)
            .join(" ")}
          stroke="#3f3f46"
          strokeWidth="1.4"
          fill="none"
          markerEnd="url(#arrow)"
        />
      ))}
      {boxes.map((b, i) => {
        const canClick = Boolean(b.key && clickable.has(b.key));
        const tip = tooltipFor(b.key, links);
        return (
          <g
            key={i}
            onClick={canClick ? () => onSelect(b.key!) : undefined}
            onKeyDown={
              canClick
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(b.key!);
                    }
                  }
                : undefined
            }
            tabIndex={canClick ? 0 : undefined}
            role={canClick ? "button" : undefined}
            aria-pressed={canClick ? selected === b.key : undefined}
            style={canClick ? { cursor: "pointer", outline: "none" } : undefined}
          >
            {tip && <title>{tip}</title>}
            <rect
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              rx="6"
              fill={b.header ? "#f4f4f5" : "#fafafa"}
              stroke={b.header ? "none" : "#3f3f46"}
              strokeWidth={selected && selected === b.key ? 2.4 : 1.2}
            />
            {b.vertical ? (
              <text
                x={b.x + b.w / 2}
                y={b.y + b.h / 2}
                transform={`rotate(-90 ${b.x + b.w / 2} ${b.y + b.h / 2})`}
                textAnchor="middle"
                dominantBaseline="central"
                fontWeight={600}
                fontFamily="Helvetica, Arial, sans-serif"
                fontSize="12.5"
                fill="#18181b"
              >
                {b.lines[0]}
              </text>
            ) : (
              b.lines.map((line, li) => (
                <text
                  key={li}
                  x={b.header ? b.x + b.w / 2 : b.x + 10}
                  y={
                    b.header
                      ? b.y + b.h / 2 + 4.5
                      : b.y + 10 + (li + 1) * 16 - 4
                  }
                  textAnchor={b.header ? "middle" : "start"}
                  fontWeight={b.header ? 600 : 400}
                  fontFamily="Helvetica, Arial, sans-serif"
                  fontSize="12.5"
                  fill="#18181b"
                >
                  {line}
                </text>
              ))
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Headings of the record lists behind clickable boxes. */
export const BOX_LIST_HEADINGS: Record<string, string> = {
  duplicates: "Records removed before screening (databases and registers)",
  records_excluded: "Records excluded at title and abstract screening (databases and registers)",
  dbr_notretrieved_reports: "Reports not retrieved (databases and registers)",
  dbr_excluded: "Reports excluded (databases and registers)",
  other_notretrieved_reports: "Reports not retrieved (other methods)",
  other_excluded: "Reports excluded (other methods)",
  new_studies: "Studies included in review",
};

/** The records behind one diagram box, shown under the diagram. */
export function BoxRecordList({
  heading,
  refs,
  records,
  onClose,
}: {
  heading: string;
  refs: { id: string; note?: string | null }[];
  records: RecordRow[];
  onClose: () => void;
}) {
  const byId = new Map(records.map((r) => [r.id, r]));
  return (
    <div className="mt-4 print:hidden">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          {heading} (n = {refs.length})
        </h3>
        <button
          onClick={onClose}
          className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
        >
          close
        </button>
      </div>
      <ol className="flex max-h-96 list-decimal flex-col gap-1.5 overflow-y-auto pl-6 text-sm text-zinc-800 dark:text-zinc-200">
        {refs.map(({ id, note }) => {
          const r = byId.get(id);
          if (!r) return null;
          return (
            <li key={id}>
              {r.authors && <>{r.authors} </>}
              {r.year && <>({r.year}). </>}
              {r.title}.
              {r.doi && (
                <>
                  {" "}
                  <a
                    href={`https://doi.org/${r.doi}`}
                    className="underline underline-offset-2"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    https://doi.org/{r.doi}
                  </a>
                </>
              )}
              {note && (
                <span className="text-zinc-500 dark:text-zinc-400"> Reason: {note}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

