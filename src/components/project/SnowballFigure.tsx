"use client";

import { useMemo, useRef, useState } from "react";
import { downloadFile } from "@/lib/export";
import {
  nodeRadius,
  packFigure,
  wrapTitle,
  type MapStatus,
  type SnowballEdge,
  type SnowballNode,
} from "@/lib/snowballGraph";
import {
  NodeShape,
  PALETTE,
  STATUS_LABEL,
  citingCited,
  curvePath,
} from "./snowballMarks";

/**
 * Slide export for the citation map. The on-screen map scales its
 * text with the zoom, so a dense map exported as is ends up with tiny
 * labels. This figure instead sets its fonts in final pixels on a
 * 16:9 canvas, re-packs the visible papers so no label overlaps
 * another, and adds a legend, so it can go straight onto a slide.
 */

const FW = 1920;
const FH = 1080;
const LEGEND_H = 76;
const FONT = "Helvetica, Arial, sans-serif";
const pal = PALETTE.light;

type LabelText = "short" | "title";
type LabelWho = "all" | "seeds";
type TextSize = "m" | "l" | "xl";

const SIZE_MULT: Record<TextSize, number> = { m: 1, l: 1.25, xl: 1.55 };
const SIZE_LABEL: Record<TextSize, string> = {
  m: "medium",
  l: "large",
  xl: "extra large",
};

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, px: number, bold: boolean): number {
  if (typeof document !== "undefined") {
    measureCtx ??= document.createElement("canvas").getContext("2d");
  }
  if (!measureCtx) return text.length * px * 0.56;
  measureCtx.font = `${bold ? "bold " : ""}${px}px ${FONT}`;
  return measureCtx.measureText(text).width;
}

type FigNode = {
  n: SnowballNode;
  r: number;
  lines: string[];
  font: number;
  bold: boolean;
};

export default function SnowballFigure({
  nodes,
  edges,
  baseName,
  onClose,
  version,
}: {
  /** Changes when node positions settle; re-packs the figure. */
  version: number;
  nodes: SnowballNode[];
  edges: SnowballEdge[];
  baseName: string;
  onClose: () => void;
}) {
  const [labelText, setLabelText] = useState<LabelText>("short");
  const [labelWho, setLabelWho] = useState<LabelWho>(
    nodes.length <= 70 ? "all" : "seeds"
  );
  const [size, setSize] = useState<TextSize>("l");
  const [busy, setBusy] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const fig = useMemo(() => {
    const mult = SIZE_MULT[size];
    const items: FigNode[] = nodes.map((n) => {
      const labeled = n.isSeed || labelWho === "all";
      const font = Math.round((n.isSeed ? 24 : 20) * mult);
      const lines = !labeled
        ? []
        : labelText === "title"
          ? wrapTitle(n.title, n.isSeed ? 34 : 30, 3)
          : [n.label];
      return {
        n,
        // Marks grow a little with the text so they stay in proportion.
        r: nodeRadius(n) * 1.4 * Math.sqrt(mult),
        lines,
        font,
        bold: n.isSeed,
      };
    });
    const packed = packFigure(
      items.map((d) => ({
        id: d.n.id,
        x: d.n.x ?? 0,
        y: d.n.y ?? 0,
        r: d.r,
        labelW: Math.max(
          0,
          ...d.lines.map((l) => textWidth(l, d.font, d.bold))
        ),
        labelH: d.lines.length * d.font * 1.15,
      })),
      { width: FW, height: FH - LEGEND_H, margin: 36 }
    );
    const pos = new Map(packed.placed.map((p) => [p.id, p]));
    return { items, pos, viewBox: packed.viewBox, version };
  }, [nodes, labelText, labelWho, size, version]);

  const legend = useMemo(() => {
    const statuses = (
      ["included", "excluded", "conflict", "screening"] as MapStatus[]
    ).filter((s) => nodes.some((n) => !n.isSeed && n.status === s));
    const hasBack = edges.some((e) => e.direction === "backward");
    const hasFwd = edges.some((e) => e.direction === "forward");
    const font = 22;
    type Entry = { key: string; label: string; mark: "seed" | MapStatus | "back" | "fwd" };
    const entries: Entry[] = [
      { key: "seed", label: "seed paper", mark: "seed" },
      ...statuses.map((s) => ({ key: s, label: STATUS_LABEL[s], mark: s })),
      ...(hasBack
        ? [{ key: "back", label: "seed cites it (backward)", mark: "back" as const }]
        : []),
      ...(hasFwd
        ? [{ key: "fwd", label: "cites the seed (forward)", mark: "fwd" as const }]
        : []),
    ];
    let x = 48;
    const placed = entries.map((e) => {
      const markW = e.mark === "back" || e.mark === "fwd" ? 44 : 22;
      const item = { ...e, x, markW };
      x += markW + 10 + textWidth(e.label, font, false) + 34;
      return item;
    });
    return { placed, font };
  }, [nodes, edges]);

  const { items, pos, viewBox } = fig;
  const rOf = new Map(items.map((d) => [d.n.id, d.r]));
  // Strokes scale with the viewBox, so set them in final pixels.
  const unit = viewBox.w / FW;

  function serialize(): string | null {
    const el = svgRef.current;
    if (!el) return null;
    const clone = el.cloneNode(true) as SVGSVGElement;
    clone.removeAttribute("style");
    clone.removeAttribute("class");
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    return new XMLSerializer().serializeToString(clone);
  }

  function toPngBlob(scale = 2): Promise<Blob | null> {
    const xml = serialize();
    if (!xml) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = FW * scale;
        canvas.height = FH * scale;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((b) => resolve(b), "image/png");
      };
      img.onerror = () => resolve(null);
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    });
  }

  async function downloadPng() {
    setBusy("png");
    const blob = await toPngBlob();
    setBusy(null);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${baseName}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function downloadSvg() {
    const xml = serialize();
    if (!xml) return;
    downloadFile(
      `${baseName}.svg`,
      `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`,
      "image/svg+xml"
    );
  }

  async function downloadPptx() {
    setBusy("pptx");
    try {
      const blob = await toPngBlob();
      if (!blob) return;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result));
        fr.onerror = () => reject(fr.error);
        fr.readAsDataURL(blob);
      });
      const pptxgen = (await import("pptxgenjs")).default;
      const pres = new pptxgen();
      pres.layout = "LAYOUT_WIDE";
      const slide = pres.addSlide();
      slide.addImage({ data: dataUrl, x: 0, y: 0, w: 13.333, h: 7.5 });
      await pres.writeFile({ fileName: `${baseName}.pptx` });
    } finally {
      setBusy(null);
    }
  }

  const chip = (on: boolean) =>
    `rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
      on
        ? "border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950 dark:text-teal-200"
        : "border-zinc-300 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
    }`;
  const btn =
    "rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500";

  return (
    <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-600 dark:text-zinc-400">
        <p className="font-medium text-zinc-900 dark:text-zinc-50">
          Export for slides
        </p>
        <span className="flex items-center gap-1.5">
          Labels
          <button
            className={chip(labelText === "short")}
            onClick={() => setLabelText("short")}
          >
            Author Year
          </button>
          <button
            className={chip(labelText === "title")}
            onClick={() => setLabelText("title")}
          >
            Title
          </button>
        </span>
        <span className="flex items-center gap-1.5">
          Label
          <button
            className={chip(labelWho === "all")}
            onClick={() => setLabelWho("all")}
          >
            every paper
          </button>
          <button
            className={chip(labelWho === "seeds")}
            onClick={() => setLabelWho("seeds")}
          >
            seeds only
          </button>
        </span>
        <span className="flex items-center gap-1.5">
          Text
          {(["m", "l", "xl"] as TextSize[]).map((s) => (
            <button key={s} className={chip(size === s)} onClick={() => setSize(s)}>
              {SIZE_LABEL[s]}
            </button>
          ))}
        </span>
        <button
          onClick={onClose}
          className="ml-auto text-zinc-500 underline underline-offset-2"
        >
          close
        </button>
      </div>

      <svg
        ref={svgRef}
        width={FW}
        height={FH}
        viewBox={`0 0 ${FW} ${FH}`}
        className="h-auto w-full max-w-3xl rounded-lg border border-zinc-200 dark:border-zinc-700"
        style={{ background: "#ffffff", fontFamily: FONT }}
        fontFamily={FONT}
        role="img"
        aria-label="Citation map figure preview"
      >
        <rect width={FW} height={FH} fill="#ffffff" />
        <svg
          x={0}
          y={0}
          width={FW}
          height={FH - LEGEND_H}
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
        >
          <defs>
            <marker
              id="slidefig-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 9 5 L 0 9 Z" fill="#8a8580" />
            </marker>
            <marker
              id="slidefig-arrow-seed"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 9 5 L 0 9 Z" fill={pal.ink} />
            </marker>
          </defs>
          {edges.map((e) => {
            const ends = citingCited(e);
            if (!ends) return null;
            const [from, to] = ends;
            const a = pos.get(from.id);
            const b = pos.get(to.id);
            if (!a || !b) return null;
            const d = curvePath(
              a.x,
              a.y,
              rOf.get(from.id) ?? 8,
              b.x,
              b.y,
              rOf.get(to.id) ?? 8,
              12 * unit
            );
            if (!d) return null;
            const seedToSeed = from.isSeed && to.isSeed;
            return (
              <path
                key={e.id}
                d={d}
                fill="none"
                stroke={seedToSeed ? pal.ink : "#8a8580"}
                strokeOpacity={seedToSeed ? 0.75 : 0.6}
                strokeWidth={(seedToSeed ? 3.2 : 2.4) * unit}
                strokeDasharray={
                  e.direction === "forward"
                    ? `${9 * unit} ${7 * unit}`
                    : undefined
                }
                markerEnd={
                  seedToSeed
                    ? "url(#slidefig-arrow-seed)"
                    : "url(#slidefig-arrow)"
                }
              />
            );
          })}
          {items.map((d) => {
            const p = pos.get(d.n.id);
            if (!p) return null;
            return (
              <g key={d.n.id} transform={`translate(${p.x} ${p.y})`}>
                <NodeShape n={d.n} pal={pal} r={d.r} seedStroke={3.5} />
                {d.lines.length > 0 && (
                  <text
                    textAnchor="middle"
                    fontSize={d.font}
                    fontWeight={d.bold ? 700 : 400}
                    fill={d.bold ? pal.ink : pal.label}
                    stroke="#ffffff"
                    strokeWidth={d.font * 0.22}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                  >
                    {d.lines.map((line, i) => (
                      <tspan
                        key={i}
                        x={0}
                        y={d.r + 4 + d.font * (0.9 + i * 1.15)}
                      >
                        {line}
                      </tspan>
                    ))}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        <line
          x1={40}
          x2={FW - 40}
          y1={FH - LEGEND_H}
          y2={FH - LEGEND_H}
          stroke="#e4e4e7"
          strokeWidth={2}
        />
        <g transform={`translate(0 ${FH - LEGEND_H / 2})`}>
          {legend.placed.map((e) => (
            <g key={e.key} transform={`translate(${e.x} 0)`}>
              {e.mark === "seed" ? (
                <circle
                  cx={11}
                  r={10}
                  fill={pal.included}
                  stroke={pal.ink}
                  strokeWidth={3}
                />
              ) : e.mark === "back" || e.mark === "fwd" ? (
                <g>
                  <line
                    x1={0}
                    x2={32}
                    y1={0}
                    y2={0}
                    stroke="#8a8580"
                    strokeWidth={3}
                    strokeDasharray={e.mark === "fwd" ? "8 6" : undefined}
                  />
                  <path d="M 32 -7 L 44 0 L 32 7 Z" fill="#8a8580" />
                </g>
              ) : e.mark === "conflict" ? (
                <g transform="translate(11 0)">
                  <path d="M 0 -10 A 10 10 0 0 0 0 10 Z" fill={pal.included} />
                  <path d="M 0 -10 A 10 10 0 0 1 0 10 Z" fill={pal.excluded} />
                </g>
              ) : (
                <circle cx={11} r={10} fill={pal[e.mark as Exclude<MapStatus, "conflict">]} />
              )}
              <text
                x={e.markW + 10}
                y={legend.font * 0.36}
                fontSize={legend.font}
                fill={pal.label}
              >
                {e.label}
              </text>
            </g>
          ))}
        </g>
      </svg>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button onClick={downloadPptx} className={btn} disabled={busy !== null}>
          {busy === "pptx" ? "Building slide..." : "PowerPoint slide"}
        </button>
        <button onClick={downloadPng} className={btn} disabled={busy !== null}>
          {busy === "png" ? "Rendering..." : "PNG (high resolution)"}
        </button>
        <button onClick={downloadSvg} className={btn} disabled={busy !== null}>
          SVG
        </button>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Uses the papers and filters currently on the map. Labels are
          moved apart so none overlap; switch to seeds only if a large map
          feels crowded.
        </p>
      </div>
    </div>
  );
}
