import type { Stage } from "./types";
import { stageStatus } from "./outcomes";

/**
 * Pure graph construction for the visual snowball map.
 *
 * Consolidation rule: one node per record, no matter how many seeds or
 * import routes produced it. A paper found from two seeds draws two
 * edges into the same node; a paper found through OpenAlex by one team
 * member and through a Scopus export by another was already merged by
 * dedup at import, so it appears once, carrying its surviving batch's
 * source. Sources therefore differentiate the node's SHAPE, never
 * fragment the graph.
 *
 * Status coloring never leaks blinded information: it reuses the same
 * settled-outcome engine as every list view, so a record below its
 * opinion quota reads "screening", not its hidden votes.
 */

export type MapStatus = "included" | "excluded" | "conflict" | "screening";

export type SourceKind = "openalex" | "file" | "manual" | "screening";

export type SnowballNode = {
  id: string;
  title: string;
  authors: string | null;
  year: number | null;
  isSeed: boolean;
  status: MapStatus;
  /** Title/abstract screening settled include (seeds trivially true),
   * regardless of where full text screening stands. */
  taIncluded: boolean;
  /** True when the record itself was CREATED by a snowball import.
   * False means the corpus already held it (database search arm), so
   * a citation link to it is a rediscovery, not a snowball find: the
   * map draws it, the flow view must never count it. */
  snowballed: boolean;
  source: SourceKind;
  degree: number;
  /** "Webster 2002" style label for direct labeling on the map. */
  label: string;
  // d3-force mutates these in place.
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
};

export type SnowballEdge = {
  id: string;
  /** d3-force replaces these string ids with node object references. */
  source: string | SnowballNode;
  target: string | SnowballNode;
  seedId: string;
  recordId: string;
  direction: "backward" | "forward";
};

export type RecordLite = {
  id: string;
  title: string;
  authors: string | null;
  year: number | null;
  status: string;
  batch_id: string | null;
  /** Keeper pointer for duplicate rows; links resolve through it. */
  duplicate_of?: string | null;
};

export type BatchLite = {
  id: string;
  filename: string | null;
  origin: string | null;
};

/**
 * Split an authors field into per-author entries across the formats
 * the import routes produce: "; " separated (RIS, BibTeX, OpenAlex all
 * join with it), "and"/"&" separated, or comma separated, where a
 * single word before the first comma marks surname-first pairs
 * ("Webster, J., Watson, R.") and anything else marks full names
 * ("Jane Webster, Richard Watson").
 */
export function authorEntries(authors: string | null): string[] {
  const s = (authors ?? "").trim();
  if (!s) return [];
  if (s.includes(";")) {
    return s
      .split(";")
      .map((x) => x.trim())
      .filter(Boolean);
  }
  const andParts = s
    .split(/\s+and\s+|\s*&\s*/i)
    .map((x) => x.trim())
    .filter(Boolean);
  if (andParts.length > 1) return andParts;
  const segs = s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (segs.length <= 1) return segs;
  if (!/\s/.test(segs[0])) {
    // Surname-first pairs: stitch "Webster" + "J." back together.
    const out: string[] = [];
    for (let i = 0; i < segs.length; i += 2) {
      out.push(segs[i + 1] ? `${segs[i]}, ${segs[i + 1]}` : segs[i]);
    }
    return out;
  }
  return segs;
}

/**
 * Surname of one author entry. A single word before a comma is the
 * surname ("Webster, J."); otherwise names read given-first and the
 * surname is the LAST full word ("Jane Webster", "Alexander Smith"),
 * never the longest one, which used to surface long first names.
 * Initials and generational suffixes never count as the surname.
 */
export function surnameOf(entry: string): string {
  const trimmed = entry.trim();
  const comma = trimmed.indexOf(",");
  // Everything before a comma; the whole entry when there is none.
  const head = comma > 0 ? trimmed.slice(0, comma).trim() : trimmed;
  if (comma > 0 && !/\s/.test(head)) return head;
  const words = head
    .split(/\s+/)
    .filter((w) => w.replace(/[.'-]/g, "").length > 1)
    .filter((w) => !/^(jr|sr|ii|iii|iv)\.?$/i.test(w));
  return (
    words[words.length - 1] ?? head.split(/\s+/).filter(Boolean).pop() ?? ""
  );
}

/**
 * Citation-style node label: "Webster 2002" for one author,
 * "Webster and Watson 2002" for two, "Smith et al. 2005" for three or
 * more; the title's first words stand in when no author parsed.
 */
export function shortLabel(
  authors: string | null,
  year: number | null,
  title: string
): string {
  const entries = authorEntries(authors);
  const surname = entries.length > 0 ? surnameOf(entries[0]) : "";
  let base: string;
  if (!surname) {
    base = title.split(/\s+/).slice(0, 2).join(" ");
  } else if (entries.length >= 3) {
    base = `${surname} et al.`;
  } else if (entries.length === 2) {
    const second = surnameOf(entries[1]);
    base = second ? `${surname} and ${second}` : `${surname} et al.`;
  } else {
    base = surname;
  }
  return year ? `${base} ${year}` : base;
}

/** Which import route produced this record, from its batch. */
export function sourceKindOf(batch: BatchLite | undefined): SourceKind {
  if (!batch || !batch.origin?.startsWith("snowball")) return "screening";
  if (batch.filename === "manual entry") return "manual";
  if (batch.filename) return "file";
  return "openalex";
}

/**
 * Map the two-stage settled outcomes onto one node status. A candidate
 * is "included" at its furthest settled stage, "excluded" or in
 * "conflict" the moment either stage settles that way (AI prescreen
 * removals read plain "excluded" here; the records table keeps their
 * provenance), and "screening" while anything is still open or blinded.
 */
export function mapStatus(
  recordStatus: string,
  taDecs: { decision: string }[],
  ftDecs: { decision: string }[],
  taRes: { decision: string } | undefined,
  ftRes: { decision: string } | undefined,
  required: (stage: Stage) => number
): MapStatus {
  if (recordStatus === "prescreen_excluded") return "excluded";
  const ta = stageStatus(taDecs, taRes ?? null, required("title_abstract"));
  if (ta.kind === "excluded") return "excluded";
  if (ta.kind === "conflict") return "conflict";
  if (ta.kind !== "included") return "screening";
  const ft = stageStatus(ftDecs, ftRes ?? null, required("full_text"));
  if (ft.kind === "excluded") return "excluded";
  if (ft.kind === "conflict") return "conflict";
  if (ft.kind === "included") return "included";
  // Title/abstract included, full text still open.
  return ftDecs.length === 0 && !ftRes ? "included" : "screening";
}

export type LinkRow = {
  record_id: string;
  seed_record_id: string;
  direction: string;
};

export function buildSnowballGraph(input: {
  links: LinkRow[];
  records: Map<string, RecordLite>;
  batches: Map<string, BatchLite>;
  statusOf: (rec: RecordLite) => MapStatus;
  taPassedOf?: (rec: RecordLite) => boolean;
}): { nodes: SnowballNode[]; edges: SnowballEdge[] } {
  const { links, records, batches, statusOf, taPassedOf } = input;
  const nodes = new Map<string, SnowballNode>();
  const edges: SnowballEdge[] = [];
  const seen = new Set<string>();

  const addNode = (rec: RecordLite, isSeed: boolean): SnowballNode => {
    const existing = nodes.get(rec.id);
    if (existing) {
      // A record can be both a seed and someone's candidate; seedness
      // wins because it anchors the layout.
      if (isSeed) {
        existing.isSeed = true;
        existing.taIncluded = true;
      }
      return existing;
    }
    const node: SnowballNode = {
      id: rec.id,
      title: rec.title,
      authors: rec.authors,
      year: rec.year,
      isSeed,
      status: statusOf(rec),
      taIncluded: isSeed || (taPassedOf?.(rec) ?? false),
      snowballed: Boolean(
        rec.batch_id &&
          batches.get(rec.batch_id)?.origin?.startsWith("snowball")
      ),
      source: isSeed
        ? "screening"
        : sourceKindOf(rec.batch_id ? batches.get(rec.batch_id) : undefined),
      degree: 0,
      label: shortLabel(rec.authors, rec.year, rec.title),
    };
    nodes.set(rec.id, node);
    return node;
  };

  // A link that lands on a duplicate row follows duplicate_of to the
  // keeper: THIS is how cross-seed overlap survives, because a paper
  // one seed already surfaced arrives from the next seed as a
  // duplicate whose link must fold onto the keeper's node. Chains are
  // walked with a hop cap; a duplicate with no surviving keeper drops.
  const resolve = (id: string): RecordLite | undefined => {
    let rec = records.get(id);
    for (let hop = 0; rec && rec.status === "duplicate" && hop < 8; hop++) {
      const next = rec.duplicate_of ? records.get(rec.duplicate_of) : undefined;
      if (!next || next.id === rec.id) break;
      rec = next;
    }
    return rec;
  };

  for (const l of links) {
    const seed = resolve(l.seed_record_id);
    const rec = resolve(l.record_id);
    if (!seed || !rec) continue;
    if (seed.status === "duplicate" || rec.status === "duplicate") continue;
    // Resolution can fold a link back onto its own seed.
    if (seed.id === rec.id) continue;
    // The seed was snowballed FROM, so it belongs on the map even if
    // every one of its citations lands on filtered-out records.
    const seedNode = addNode(seed, true);
    // PROVENANCE RULE: an arrow means "this record surfaced through
    // snowballing from this seed", nothing else. A citation landing on
    // a record the corpus already held (a seed citing another seed is
    // the common case) is real citation structure, but it is not how
    // that record surfaced in the search, so it draws nothing.
    const recSnowballed = Boolean(
      rec.batch_id && batches.get(rec.batch_id)?.origin?.startsWith("snowball")
    );
    if (!recSnowballed) continue;
    const dir = l.direction === "forward" ? "forward" : "backward";
    const key = `${seed.id}:${rec.id}:${dir}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const recNode = addNode(rec, false);
    seedNode.degree++;
    recNode.degree++;
    edges.push({
      id: key,
      source: seed.id,
      target: rec.id,
      seedId: seed.id,
      recordId: rec.id,
      direction: dir,
    });
  }

  return { nodes: [...nodes.values()], edges };
}

/**
 * Round structure of the search, for the flow view. Generation 1
 * sources are seeds the corpus held before snowballing (the database
 * arm); a snowball-found paper that was later snowballed from sits one
 * round after the seed that FIRST found it. First-finder attribution
 * follows link creation order, matching the flow view's counting, and
 * anything with no traceable finder falls back to round 1 rather than
 * vanishing. Chains are capped at 6 rounds.
 */
export function flowGenerations(
  nodes: SnowballNode[],
  edges: SnowballEdge[]
): { finderOf: Map<string, string>; genOf: Map<string, number> } {
  const finderOf = new Map<string, string>();
  edges.forEach((e) => {
    if (!finderOf.has(e.recordId)) finderOf.set(e.recordId, e.seedId);
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const genOf = new Map<string, number>();
  const gen = (id: string, hops: number): number => {
    const cached = genOf.get(id);
    if (cached) return cached;
    const n = byId.get(id);
    const finder = finderOf.get(id);
    const g =
      !n || !n.snowballed || !finder
        ? 1
        : hops >= 6
          ? // Cycle guard: two papers that each snowballed the other
            // would recurse forever; a walk this deep is already at
            // the cap, so land there rather than claiming round 1.
            6
          : Math.min(gen(finder, hops + 1) + 1, 6);
    genOf.set(id, g);
    return g;
  };
  nodes.forEach((n) => gen(n.id, 0));
  return { finderOf, genOf };
}

/** Node radius: seeds anchor large; candidates grow with corroboration. */
export function nodeRadius(n: SnowballNode): number {
  if (n.isSeed) return Math.min(26, 14 + n.degree * 1.2);
  return Math.min(16, 6 + (n.degree - 1) * 2.5);
}

/**
 * Word-wrap a title for a figure label: at most `maxLines` lines of
 * roughly `maxChars` characters, with an ellipsis when cut short.
 */
export function wrapTitle(
  title: string,
  maxChars = 30,
  maxLines = 3
): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  let i = 0;
  for (; i < words.length; i++) {
    const w = words[i];
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars || !cur) {
      cur = next;
      continue;
    }
    lines.push(cur);
    cur = w;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && cur) {
    lines.push(cur);
    cur = "";
  }
  const cut = i < words.length || cur !== "";
  if (cut && lines.length > 0) {
    const last = lines[lines.length - 1];
    const room = Math.max(1, maxChars - 1);
    lines[lines.length - 1] =
      `${(last.length > room ? last.slice(0, room) : last).replace(/[\s,.;:]+$/, "")}…`;
  }
  // A single overlong word still gets clipped.
  return lines.map((l) =>
    l.length > maxChars + 1 ? `${l.slice(0, maxChars).trimEnd()}…` : l
  );
}

export type FigureItem = {
  id: string;
  /** Layout position, in map units. */
  x: number;
  y: number;
  /** Mark radius in figure pixels. */
  r: number;
  /** Label size in figure pixels (0 by 0 when unlabeled). */
  labelW: number;
  labelH: number;
};

export type PlacedItem = { id: string; x: number; y: number };

/**
 * Pack the visible map into a presentation figure: scale the layout
 * to fill the canvas, then nudge marks apart until no node or label
 * box overlaps another (a short rectangle relaxation that keeps each
 * paper near where the map put it, so the graph keeps its shape).
 * Returns positions in figure pixels and a viewBox fitted around
 * everything at the canvas's aspect ratio. Fonts are sized in figure
 * pixels by the caller, so labels stay readable however large or
 * sparse the map is.
 */
export function packFigure(
  items: FigureItem[],
  canvas: { width: number; height: number; margin: number },
  iterations = 500
): {
  placed: PlacedItem[];
  viewBox: { x: number; y: number; w: number; h: number };
} {
  const { width, height, margin } = canvas;
  if (items.length === 0) {
    return { placed: [], viewBox: { x: 0, y: 0, w: width, h: height } };
  }
  const minX = Math.min(...items.map((d) => d.x));
  const maxX = Math.max(...items.map((d) => d.x));
  const minY = Math.min(...items.map((d) => d.y));
  const maxY = Math.max(...items.map((d) => d.y));
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  // Leave room for the widest label and the tallest box at the edges.
  const padX = Math.max(...items.map((d) => Math.max(d.r, d.labelW / 2)));
  const padY = Math.max(...items.map((d) => d.r * 2 + d.labelH));
  // Fill the wide canvas: each axis scales on its own (a force layout
  // has no meaningful aspect ratio), within a factor of two of each
  // other so the map keeps its overall shape.
  let sx = Math.max(0.05, Math.min((width - 2 * margin - 2 * padX) / spanX, 6));
  let sy = Math.max(0.05, Math.min((height - 2 * margin - padY) / spanY, 6));
  if (sx > 2 * sy) sx = 2 * sy;
  if (sy > 2 * sx) sy = 2 * sx;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  // Each box covers the mark plus the label hanging below it.
  const gap = 6;
  const boxes = items.map((d) => {
    const ax = width / 2 + (d.x - cx) * sx;
    const ay = height / 2 + (d.y - cy) * sy;
    // Extra side room so neighboring labels never read as one line.
    const w = Math.max(2 * d.r, d.labelW) + gap * 3;
    const h = 2 * d.r + (d.labelH > 0 ? d.labelH + 4 : 0) + gap;
    // Box center sits below the node center by (h/2 - r).
    const off = h / 2 - d.r - gap / 2;
    return { id: d.id, ax, ay, x: ax, y: ay, w, h, off };
  });

  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        const dx = b.x - a.x;
        const dy = b.y + b.off - (a.y + a.off);
        const ox = (a.w + b.w) / 2 - Math.abs(dx);
        if (ox <= 0) continue;
        const oy = (a.h + b.h) / 2 - Math.abs(dy);
        if (oy <= 0) continue;
        moved = true;
        // Separate along the axis that needs the smaller push; ties
        // (identical positions) break on index so nothing stalls.
        // Overlaps are weighed against the canvas size, so pushes go
        // sideways where the wide canvas has room to spare.
        if (ox / width < oy / height) {
          const sx = (dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx)) * (ox / 2);
          a.x -= sx;
          b.x += sx;
        } else {
          const sy = (dy === 0 ? (j % 2 ? 1 : -1) : Math.sign(dy)) * (oy / 2);
          a.y -= sy;
          b.y += sy;
        }
      }
    }
    // A gentle pull home keeps the map's shape; it fades out and stops
    // at 60 percent, so the final iterations only resolve overlaps.
    const pull = Math.max(0, 0.04 * (1 - it / (iterations * 0.6)));
    for (const bx of boxes) {
      bx.x += (bx.ax - bx.x) * pull;
      bx.y += (bx.ay - bx.y) * pull;
    }
    if (!moved && it > 10) break;
  }

  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x - b.w / 2);
    x1 = Math.max(x1, b.x + b.w / 2);
    y0 = Math.min(y0, b.y + b.off - b.h / 2);
    y1 = Math.max(y1, b.y + b.off + b.h / 2);
  }
  x0 -= margin;
  y0 -= margin;
  x1 += margin;
  y1 += margin;
  // Never zoom in past the canvas: that would inflate the fonts.
  let w = x1 - x0;
  let h = y1 - y0;
  if (w < width && h < height) {
    x0 -= (width - w) / 2;
    y0 -= (height - h) / 2;
    w = width;
    h = height;
  }
  // Grow the short side so the figure keeps the canvas aspect ratio.
  const aspect = width / height;
  if (w / h < aspect) {
    const nw = h * aspect;
    x0 -= (nw - w) / 2;
    w = nw;
  } else {
    const nh = w / aspect;
    y0 -= (nh - h) / 2;
    h = nh;
  }
  return {
    placed: boxes.map((b) => ({ id: b.id, x: b.x, y: b.y })),
    viewBox: { x: x0, y: y0, w, h },
  };
}

export type LabelSpot = {
  dx: number;
  dy: number;
  anchor: "middle" | "start" | "end";
};

type Box = { x0: number; y0: number; x1: number; y1: number };

function boxesOverlap(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/** Whether a line segment passes through a box (Liang-Barsky clip). */
export function segmentHitsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  b: Box
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return (
    clip(-dx, x1 - b.x0) &&
    clip(dx, b.x1 - x1) &&
    clip(-dy, y1 - b.y0) &&
    clip(dy, b.y1 - y1)
  );
}

/**
 * Greedy label placement for the on-screen map. Papers are labeled in
 * priority order (seeds first, then the best connected); each label
 * tries below, above, right, and left of its mark and takes the spot
 * that covers no other label or mark and crosses the fewest arrows.
 * A label with no clean spot is left off (hovering still shows it),
 * so labels never pile on top of each other or bury the arrows.
 * Seeds and `always` ids are placed even when every spot is busy.
 */
export function placeLabels(
  items: {
    id: string;
    x: number;
    y: number;
    r: number;
    w: number;
    h: number;
    priority: number;
    always?: boolean;
  }[],
  segments: { x1: number; y1: number; x2: number; y2: number }[],
  maxCrossings = 1
): Map<string, LabelSpot> {
  const out = new Map<string, LabelSpot>();
  const marks: (Box & { id: string })[] = items.map((d) => ({
    id: d.id,
    x0: d.x - d.r,
    x1: d.x + d.r,
    y0: d.y - d.r,
    y1: d.y + d.r,
  }));
  const placed: Box[] = [];
  const order = [...items].sort((a, b) => b.priority - a.priority);
  for (const d of order) {
    const pad = 3;
    const spots: (LabelSpot & { box: Box; pref: number })[] = [
      {
        dx: 0,
        dy: d.r + pad + d.h * 0.8,
        anchor: "middle",
        box: {
          x0: d.x - d.w / 2,
          x1: d.x + d.w / 2,
          y0: d.y + d.r + pad,
          y1: d.y + d.r + pad + d.h,
        },
        pref: 0,
      },
      {
        dx: 0,
        dy: -d.r - pad - d.h * 0.2,
        anchor: "middle",
        box: {
          x0: d.x - d.w / 2,
          x1: d.x + d.w / 2,
          y0: d.y - d.r - pad - d.h,
          y1: d.y - d.r - pad,
        },
        pref: 0.1,
      },
      {
        dx: d.r + pad + 1,
        dy: d.h * 0.3,
        anchor: "start",
        box: {
          x0: d.x + d.r + pad,
          x1: d.x + d.r + pad + d.w,
          y0: d.y - d.h / 2,
          y1: d.y + d.h / 2,
        },
        pref: 0.2,
      },
      {
        dx: -d.r - pad - 1,
        dy: d.h * 0.3,
        anchor: "end",
        box: {
          x0: d.x - d.r - pad - d.w,
          x1: d.x - d.r - pad,
          y0: d.y - d.h / 2,
          y1: d.y + d.h / 2,
        },
        pref: 0.3,
      },
    ];
    let best: (typeof spots)[number] | null = null;
    let bestCost = Infinity;
    let fallback: (typeof spots)[number] | null = null;
    let fallbackCost = Infinity;
    for (const s of spots) {
      let crossings = 0;
      for (const g of segments) {
        if (segmentHitsBox(g.x1, g.y1, g.x2, g.y2, s.box)) crossings++;
      }
      const blocked =
        placed.some((p) => boxesOverlap(p, s.box)) ||
        marks.some((m) => m.id !== d.id && boxesOverlap(m, s.box));
      const cost = crossings + s.pref + (blocked ? 100 : 0);
      if (cost < fallbackCost) {
        fallbackCost = cost;
        fallback = s;
      }
      if (blocked || crossings > maxCrossings) continue;
      if (cost < bestCost) {
        bestCost = cost;
        best = s;
      }
    }
    const pick = best ?? (d.always ? fallback : null);
    if (!pick) continue;
    placed.push(pick.box);
    out.set(d.id, { dx: pick.dx, dy: pick.dy, anchor: pick.anchor });
  }
  return out;
}
