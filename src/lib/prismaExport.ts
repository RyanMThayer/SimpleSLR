/**
 * File exports of the flow diagram: a standalone interactive HTML page
 * (clickable boxes with hover text, as in the PRISMA2020 package's
 * interactive output; Haddaway et al., 2022) and a vector PDF.
 */

import { defaultTooltip, type BoxLinks } from "./prismaFlow";
import {
  FONT_SIZE,
  PRISMA_COLORS,
  boxStyle,
  boxText,
  cornerRadius,
  type Box,
  type Diagram,
} from "./prismaLayout";
import { apaSegments, citeNarrative, refById } from "./references";

/** The records behind one box, listed when a reader clicks it. */
export type BoxRecord = {
  title: string;
  authors: string | null;
  year: number | null;
  doi: string | null;
  /** Exclusion reason, for the "Reports excluded" boxes. */
  note?: string | null;
};
export type BoxLists = Record<string, { heading: string; records: BoxRecord[] }>;

const INK = PRISMA_COLORS.ink;
const LINE_INK = PRISMA_COLORS.ink;
const FONT = "Helvetica, Arial, sans-serif";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function tooltipFor(key: string | undefined, links: BoxLinks): string {
  if (!key) return "";
  return links[key]?.tooltip ?? defaultTooltip(key);
}

function arrowPath(pts: [number, number][]): string {
  return pts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
}

function boxSvg(b: Box): string {
  const st = boxStyle(b.kind);
  const rect = `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${cornerRadius(b)}" fill="${st.fill}" stroke="${st.stroke ?? "none"}" stroke-width="1"/>`;
  const texts = boxText(b)
    .map(
      (t) =>
        `<text x="${t.x}" y="${t.y}"${t.rotate ? ` transform="rotate(-90 ${t.x} ${t.y})" dominant-baseline="central"` : ""} text-anchor="middle" font-family="${FONT}" font-size="${FONT_SIZE}" fill="${INK}">${esc(t.text)}</text>`
    )
    .join("");
  return rect + texts;
}

/**
 * The diagram as SVG markup. With `interactive`, each box carries its
 * hover text, boxes with a link open it, and boxes with a record list
 * show that list on click (handled by the page's script).
 */
export function diagramSvg(
  d: Diagram,
  opts: { links?: BoxLinks; lists?: BoxLists; interactive?: boolean } = {}
): string {
  const links = opts.links ?? {};
  const arrows = d.arrows
    .map(
      (pts) =>
        `<path d="${arrowPath(pts)}" stroke="${LINE_INK}" stroke-width="1" fill="none" marker-end="url(#arrow)"/>`
    )
    .join("");
  const boxes = d.boxes
    .map((b) => {
      const inner = boxSvg(b);
      if (!opts.interactive || !b.key) return `<g>${inner}</g>`;
      const tip = tooltipFor(b.key, links);
      const title = tip ? `<title>${esc(tip)}</title>` : "";
      const url = links[b.key]?.url;
      if (url) {
        return `<a href="${esc(url)}" target="_blank" rel="noopener">${title}<g class="box">${inner}</g></a>`;
      }
      if (opts.lists?.[b.key]) {
        return `<g class="box" data-key="${esc(b.key)}" tabindex="0" role="button">${title}${inner}</g>`;
      }
      return `<g>${title}${inner}</g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.width} ${d.height}" width="${d.width}" height="${d.height}" style="max-width:100%;height:auto;background:#ffffff"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="${LINE_INK}"/></marker></defs>${arrows}${boxes}</svg>`;
}

/** The APA 7 entries the export cites, linked, as on /references. */
function methodReferences(): string {
  const items = ["page2021", "haddaway2022"]
    .map((id) =>
      apaSegments(refById(id))
        .map((seg) =>
          seg.link
            ? `<a href="${esc(seg.text)}">${esc(seg.text)}</a>`
            : seg.italic
              ? `<i>${esc(seg.text)}</i>`
              : esc(seg.text)
        )
        .join("")
    )
    .map((html) => `<p class="ref">${html}</p>`)
    .join("");
  return `<h2>References</h2>${items}`;
}

function recordLine(r: BoxRecord): string {
  const who = r.authors ? `${esc(r.authors)}` : "";
  const year = r.year ? ` (${r.year})` : "";
  const doi = r.doi
    ? ` <a href="https://doi.org/${esc(r.doi)}">https://doi.org/${esc(r.doi)}</a>`
    : "";
  const note = r.note ? ` <span class="note">Reason: ${esc(r.note)}</span>` : "";
  return `<li>${who}${year}${who || year ? ". " : ""}${esc(r.title)}.${doi}${note}</li>`;
}

/**
 * A standalone HTML page with the interactive diagram and, folded under
 * it, the records behind each clickable box. It loads nothing from the
 * network, so it can be deposited with a paper (e.g. on OSF).
 */
export function interactiveHtml(opts: {
  title: string;
  diagram: Diagram;
  links: BoxLinks;
  lists: BoxLists;
  date: string;
}): string {
  const svg = diagramSvg(opts.diagram, {
    links: opts.links,
    lists: opts.lists,
    interactive: true,
  });
  const sections = Object.entries(opts.lists)
    .map(
      ([key, l]) =>
        `<section id="list-${esc(key)}" hidden><h2>${esc(l.heading)} (n = ${l.records.length})</h2>${
          l.records.length
            ? `<ol>${l.records.map(recordLine).join("")}</ol>`
            : "<p>No records.</p>"
        }</section>`
    )
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title)}: PRISMA 2020 flow diagram</title>
<style>
body{font-family:${FONT};color:${INK};margin:24px auto;max-width:1240px;padding:0 16px;line-height:1.5}
h1{font-size:20px;margin:0 0 4px}
h2{font-size:16px;margin:24px 0 8px}
p.meta{color:#52525b;font-size:13px;margin:0 0 16px}
.box{cursor:pointer}
.box:hover rect,.box:focus rect,.box.on rect{stroke:#000;stroke-width:2.4}
ol{padding-left:22px;font-size:13px}
li{margin:0 0 6px}
.note{color:#52525b}
p.ref{font-size:13px;margin:0 0 6px;padding-left:24px;text-indent:-24px}
a{color:#1e3a5f}
</style>
</head>
<body>
<h1>${esc(opts.title)}</h1>
<p class="meta">PRISMA 2020 flow diagram, exported ${esc(opts.date)}. Hover over a box for its description; click a box to list its records or open its linked page. Diagram format after ${esc(citeNarrative(refById("page2021")))} and ${esc(citeNarrative(refById("haddaway2022")))}.</p>
${svg}
${sections}
${methodReferences()}
<script>
(function(){
  var open=null;
  function show(key){
    if(open){open.hidden=true;}
    document.querySelectorAll('.box.on').forEach(function(b){b.classList.remove('on');});
    var s=document.getElementById('list-'+key);
    if(!s||s===open){open=null;return;}
    s.hidden=false;open=s;
    var g=document.querySelector('.box[data-key="'+key+'"]');
    if(g){g.classList.add('on');}
    s.scrollIntoView({behavior:'smooth',block:'start'});
  }
  document.querySelectorAll('.box[data-key]').forEach(function(g){
    var k=g.getAttribute('data-key');
    g.addEventListener('click',function(){show(k);});
    g.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();show(k);}});
  });
})();
</script>
</body>
</html>
`;
}

// ----------------------------------------------------------------------
// PDF: a one-page vector file using the built-in Helvetica fonts, so no
// font or library has to be shipped.
// ----------------------------------------------------------------------

/** Text in a PDF string literal; characters outside Latin-1 become "?". */
function pdfText(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const mapped =
      ch === "–" || ch === "—" ? "-" : ch === "‘" || ch === "’" ? "'" : ch === "“" || ch === "”" ? '"' : ch;
    const code = mapped.codePointAt(0)!;
    if (mapped === "(" || mapped === ")" || mapped === "\\") out += "\\" + mapped;
    else if (code >= 32 && code < 127) out += mapped;
    else if (code >= 160 && code <= 255) out += "\\" + code.toString(8).padStart(3, "0");
    else out += c < 32 ? " " : "?";
  }
  return out;
}

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();

/** Helvetica advance widths (per 1000 em) for ASCII; others use 556. */
const HELV: Record<string, number> = Object.fromEntries(
  [
    [" ", 278], ["!", 278], ["(", 333], [")", 333], [",", 278], ["-", 333], [".", 278], ["/", 278], [":", 278], [";", 278], ["=", 584], ["'", 191], ["&", 667],
    ...[..."0123456789"].map((c) => [c, 556]),
    ...[..."abcdeghnopqu"].map((c) => [c, 556]),
    ["f", 278], ["i", 222], ["j", 222], ["k", 500], ["l", 222], ["m", 833], ["r", 333], ["s", 500], ["t", 278], ["v", 500], ["w", 722], ["x", 500], ["y", 500], ["z", 500],
    ["A", 667], ["B", 667], ["C", 722], ["D", 722], ["E", 667], ["F", 611], ["G", 778], ["H", 722], ["I", 278], ["J", 500], ["K", 667], ["L", 556], ["M", 833], ["N", 722], ["O", 778], ["P", 667], ["Q", 778], ["R", 722], ["S", 667], ["T", 611], ["U", 722], ["V", 667], ["W", 944], ["X", 667], ["Y", 667], ["Z", 611],
  ] as [string, number][]
);

/** Helvetica width of a string, for centering. */
function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += HELV[ch] ?? 556;
  return (w / 1000) * size;
}

/** A rectangle path with corner radius r (PDF user space, y up). */
function roundedRect(x: string, y: string, w: number, h: number, r: number): string {
  const x0 = parseFloat(x);
  const y0 = parseFloat(y);
  if (r <= 0) return `${x} ${y} ${n2(w)} ${n2(h)} re`;
  const c = r * 0.5523;
  const x1 = x0 + w;
  const y1 = y0 + h;
  return [
    `${n2(x0 + r)} ${n2(y0)} m`,
    `${n2(x1 - r)} ${n2(y0)} l`,
    `${n2(x1 - r + c)} ${n2(y0)} ${n2(x1)} ${n2(y0 + r - c)} ${n2(x1)} ${n2(y0 + r)} c`,
    `${n2(x1)} ${n2(y1 - r)} l`,
    `${n2(x1)} ${n2(y1 - r + c)} ${n2(x1 - r + c)} ${n2(y1)} ${n2(x1 - r)} ${n2(y1)} c`,
    `${n2(x0 + r)} ${n2(y1)} l`,
    `${n2(x0 + r - c)} ${n2(y1)} ${n2(x0)} ${n2(y1 - r + c)} ${n2(x0)} ${n2(y1 - r)} c`,
    `${n2(x0)} ${n2(y0 + r)} l`,
    `${n2(x0)} ${n2(y0 + r - c)} ${n2(x0 + r - c)} ${n2(y0)} ${n2(x0 + r)} ${n2(y0)} c`,
    "h",
  ].join(" ");
}

export function diagramPdf(d: Diagram): Uint8Array {
  // 1 diagram unit = 0.75 pt (96 dpi to 72 dpi).
  const k = 0.75;
  const W = d.width * k;
  const H = d.height * k;
  const X = (x: number) => n2(x * k);
  const Y = (y: number) => n2(H - y * k);
  const fs = FONT_SIZE * k;
  const ops: string[] = ["0.75 w", "0 0 0 RG"];
  const rgb = (hex: string) =>
    [1, 3, 5].map((i) => n2(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");

  for (const b of d.boxes) {
    const st = boxStyle(b.kind);
    ops.push(`${rgb(st.fill)} rg`);
    ops.push(roundedRect(X(b.x), Y(b.y + b.h), b.w * k, b.h * k, cornerRadius(b) * k) + (st.stroke ? " B" : " f"));
    ops.push("0 0 0 rg");
    for (const t of boxText(b)) {
      if (!t.text) continue;
      const tw = textWidth(t.text, fs);
      if (t.rotate) {
        // Rotated 90 degrees counterclockwise around the band's center.
        const cx = t.x * k;
        const cy = H - t.y * k;
        ops.push(
          `BT /F1 ${n2(fs)} Tf 0 1 -1 0 ${n2(cx + fs * 0.35)} ${n2(cy - tw / 2)} Tm (${pdfText(t.text)}) Tj ET`
        );
      } else {
        ops.push(
          `BT /F1 ${n2(fs)} Tf ${n2(t.x * k - tw / 2)} ${Y(t.y)} Td (${pdfText(t.text)}) Tj ET`
        );
      }
    }
  }
  ops.push("0 0 0 rg", "0.75 w");
  for (const pts of d.arrows) {
    ops.push(pts.map(([x, y], i) => `${X(x)} ${Y(y)} ${i === 0 ? "m" : "l"}`).join(" ") + " S");
    const [x1, y1] = pts[pts.length - 2];
    const [x2, y2] = pts[pts.length - 1];
    const ang = Math.atan2(-(y2 - y1), x2 - x1);
    const tipX = x2 * k;
    const tipY = H - y2 * k;
    const len = 6;
    const half = 3;
    const bx = tipX - len * Math.cos(ang);
    const by = tipY - len * Math.sin(ang);
    const px = -Math.sin(ang) * half;
    const py = Math.cos(ang) * half;
    ops.push(
      `${n2(tipX)} ${n2(tipY)} m ${n2(bx + px)} ${n2(by + py)} l ${n2(bx - px)} ${n2(by - py)} l f`
    );
  }
  const content = ops.join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(W)} ${n2(H)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character is ASCII (pdfText escapes the rest), so string
  // length equals byte length and the xref offsets hold.
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i);
  return bytes;
}
