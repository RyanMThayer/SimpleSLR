import {
  nodeRadius,
  type MapStatus,
  type SnowballEdge,
  type SnowballNode,
  type SourceKind,
} from "@/lib/snowballGraph";

/** Shared marks and palette for the citation map and its slide figure. */

export const PALETTE = {
  light: {
    included: "#059669",
    excluded: "#dc2626",
    screening: "#0284c7",
    ink: "#18181b",
    edge: "#a8a29e",
    label: "#3f3f46",
    surface: "#fafafa",
    grid: "#d4d4d8",
  },
  dark: {
    included: "#059669",
    excluded: "#ef4444",
    screening: "#0284c7",
    ink: "#fafafa",
    edge: "#52525b",
    label: "#a1a1aa",
    surface: "#18181b",
    grid: "#3f3f46",
  },
};
export type Pal = (typeof PALETTE)["light"];

export const STATUS_LABEL: Record<MapStatus, string> = {
  included: "included",
  excluded: "excluded",
  conflict: "conflict",
  screening: "not screened yet",
};

export const SOURCE_LABEL: Record<SourceKind, string> = {
  openalex: "OpenAlex",
  file: "database export file",
  manual: "manual entry",
  screening: "screening corpus",
};


export function fillOf(n: SnowballNode, pal: Pal): string {
  return n.status === "conflict" ? pal.included : pal[n.status];
}

/** Node mark: shape by source, split fill for conflicts, ring for seeds. */
export function NodeShape({
  n,
  pal,
  r = nodeRadius(n),
  seedStroke = 2.5,
}: {
  n: SnowballNode;
  pal: Pal;
  /** Radius override, for figures drawn at their own scale. */
  r?: number;
  seedStroke?: number;
}) {
  const fill = fillOf(n, pal);
  const common = {
    stroke: n.isSeed ? pal.ink : pal.surface,
    strokeWidth: n.isSeed ? seedStroke : seedStroke / 2,
  };
  if (n.status === "conflict") {
    return (
      <g>
        <path
          d={`M 0 ${-r} A ${r} ${r} 0 0 0 0 ${r} Z`}
          fill={pal.included}
          {...common}
        />
        <path
          d={`M 0 ${-r} A ${r} ${r} 0 0 1 0 ${r} Z`}
          fill={pal.excluded}
          {...common}
        />
      </g>
    );
  }
  if (!n.isSeed && n.source === "file") {
    const s = r * 1.72;
    return (
      <rect
        x={-s / 2}
        y={-s / 2}
        width={s}
        height={s}
        rx={3}
        fill={fill}
        {...common}
      />
    );
  }
  if (!n.isSeed && n.source === "manual") {
    return (
      <path
        d={`M 0 ${-r * 1.2} L ${r * 1.2} 0 L 0 ${r * 1.2} L ${-r * 1.2} 0 Z`}
        fill={fill}
        {...common}
      />
    );
  }
  return <circle r={r} fill={fill} {...common} />;
}

/**
 * Curved edge path drawn from the CITING paper to the CITED one, bowed
 * slightly and trimmed so the arrowhead rests at the target's rim.
 */
export function curvePath(
  x1: number,
  y1: number,
  rFrom: number,
  x2: number,
  y2: number,
  rTo: number,
  arrowGap = 7
): string | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const trimA = rFrom + 2;
  const trimB = rTo + arrowGap;
  if (len <= trimA + trimB) return null;
  const ux = dx / len;
  const uy = dy / len;
  const ax = x1 + ux * trimA;
  const ay = y1 + uy * trimA;
  const bx = x2 - ux * trimB;
  const by = y2 - uy * trimB;
  // Perpendicular bow, 8 percent of the span.
  const mx = (ax + bx) / 2 - uy * len * 0.08;
  const my = (ay + by) / 2 + ux * len * 0.08;
  return `M ${ax} ${ay} Q ${mx} ${my} ${bx} ${by}`;
}

/** The citing and cited end of an edge: backward edges run seed to
 * candidate, forward edges candidate to seed. */
export function citingCited(
  e: SnowballEdge
): [SnowballNode, SnowballNode] | null {
  const s = e.source as SnowballNode;
  const t = e.target as SnowballNode;
  if (typeof s === "string" || typeof t === "string") return null;
  return e.direction === "backward" ? [s, t] : [t, s];
}

export function edgePath(e: SnowballEdge): string | null {
  const ends = citingCited(e);
  if (!ends) return null;
  const [from, to] = ends;
  return curvePath(
    from.x ?? 0,
    from.y ?? 0,
    nodeRadius(from),
    to.x ?? 0,
    to.y ?? 0,
    nodeRadius(to)
  );
}
