/**
 * File exports of the flow diagram: a standalone interactive HTML page
 * (clickable boxes with hover text, as in the PRISMA2020 package's
 * interactive output; Haddaway et al., 2022) and a vector PDF.
 */

import { defaultTooltip, type BoxLinks } from "./prismaFlow";
import type { Box, Diagram } from "./prismaLayout";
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

const INK = "#18181b";
const LINE_INK = "#3f3f46";
const FILL = "#fafafa";
const HEAD_FILL = "#f4f4f5";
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
  const rect = `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" fill="${b.header ? HEAD_FILL : FILL}" stroke="${b.header ? "none" : LINE_INK}" stroke-width="1.2"/>`;
  if (b.vertical) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    return `${rect}<text x="${cx}" y="${cy}" transform="rotate(-90 ${cx} ${cy})" text-anchor="middle" dominant-baseline="central" font-weight="600" font-family="${FONT}" font-size="12.5" fill="${INK}">${esc(b.lines[0])}</text>`;
  }
  const texts = b.lines
    .map((line, li) => {
      const x = b.header ? b.x + b.w / 2 : b.x + 10;
      const y = b.header ? b.y + b.h / 2 + 4.5 : b.y + 10 + (li + 1) * 16 - 4;
      return `<text x="${x}" y="${y}" text-anchor="${b.header ? "middle" : "start"}" font-weight="${b.header ? 600 : 400}" font-family="${FONT}" font-size="12.5" fill="${INK}">${esc(line)}</text>`;
    })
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
        `<path d="${arrowPath(pts)}" stroke="${LINE_INK}" stroke-width="1.4" fill="none" marker-end="url(#arrow)"/>`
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
.box:hover rect,.box:focus rect,.box.on rect{stroke-width:2.4}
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

/** Approximate Helvetica width, for centering header text. */
function textWidth(s: string, size: number): number {
  return s.length * size * 0.5;
}

export function diagramPdf(d: Diagram): Uint8Array {
  // 1 diagram unit = 0.75 pt (96 dpi to 72 dpi).
  const k = 0.75;
  const W = d.width * k;
  const H = d.height * k;
  const X = (x: number) => n2(x * k);
  const Y = (y: number) => n2(H - y * k);
  const fs = 12.5 * k;
  const ops: string[] = ["1 w", "0.247 0.247 0.275 RG"];

  for (const b of d.boxes) {
    const fill = b.header ? "0.957 0.957 0.961" : "0.98 0.98 0.98";
    ops.push(`${fill} rg`);
    ops.push(`${X(b.x)} ${Y(b.y + b.h)} ${n2(b.w * k)} ${n2(b.h * k)} re ${b.header ? "f" : "B"}`);
    ops.push("0.094 0.094 0.106 rg");
    if (b.vertical) {
      const cx = (b.x + b.w / 2) * k;
      const cy = H - (b.y + b.h / 2) * k;
      const tw = textWidth(b.lines[0], fs);
      // Rotate 90 degrees counterclockwise around the band's center.
      ops.push(
        `BT /F2 ${n2(fs)} Tf 0 1 -1 0 ${n2(cx + fs * 0.35)} ${n2(cy - tw / 2)} Tm (${pdfText(b.lines[0])}) Tj ET`
      );
      continue;
    }
    b.lines.forEach((line, li) => {
      if (!line) return;
      if (b.header) {
        const tw = textWidth(line, fs);
        ops.push(
          `BT /F2 ${n2(fs)} Tf ${n2((b.x + b.w / 2) * k - tw / 2)} ${Y(b.y + b.h / 2 + 4.5)} Td (${pdfText(line)}) Tj ET`
        );
      } else {
        ops.push(
          `BT /F1 ${n2(fs)} Tf ${X(b.x + 10)} ${Y(b.y + 10 + (li + 1) * 16 - 4)} Td (${pdfText(line)}) Tj ET`
        );
      }
    });
  }
  ops.push("0.247 0.247 0.275 rg", "1.05 w");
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
