import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import {
  PRISMA2020_TEMPLATE,
  parsePrisma2020Csv,
  prisma2020Values,
  toPrisma2020Csv,
  type FlowInput,
} from "./prismaFlow";
import { layoutDiagram } from "./prismaLayout";
import { diagramPdf, diagramSvg, interactiveHtml } from "./prismaExport";

const base: FlowInput = {
  previous: null,
  databases: [
    { name: "Scopus", n: 120 },
    { name: "Web of Science", n: 80 },
  ],
  registers: [],
  duplicates: 50,
  automation: 10,
  otherReasons: 0,
  screened: 140,
  screenedExcluded: 100,
  dbSought: 40,
  dbNotRetrieved: 2,
  dbAssessed: 38,
  dbExcluded: [
    { label: "Wrong population", count: 20 },
    { label: "Not empirical", count: 6 },
  ],
  websites: 0,
  organizations: 0,
  citations: 0,
  otherSought: 0,
  otherNotRetrieved: 0,
  otherAssessed: 0,
  otherExcluded: [],
  newStudies: 12,
  newReports: 12,
};

describe("PRISMA2020 CSV", () => {
  it("writes every template row with the package's columns", () => {
    const rows = parseCsv(toPrisma2020Csv(base));
    expect(rows[0]).toEqual(["data", "node", "box", "description", "boxtext", "tooltips", "url", "n"]);
    expect(rows.length).toBe(PRISMA2020_TEMPLATE.length + 1);
    const byData = new Map(rows.slice(1).map((r) => [r[0], r]));
    expect(byData.get("database_results")?.[7]).toBe("200");
    expect(byData.get("database_specific_results")?.[7]).toBe("Scopus, 120; Web of Science, 80");
    expect(byData.get("dbr_excluded")?.[7]).toBe("Wrong population, 20; Not empirical, 6");
    expect(byData.get("total_studies")?.[7]).toBe("12");
  });

  it("round-trips links and previous counts, keeping computed counts", () => {
    const csv = toPrisma2020Csv(base, {
      dbr_excluded: { url: "https://osf.io/abcde", tooltip: "Excluded full texts" },
    })
      .replace(/^previous_studies,(.*),0$/m, "previous_studies,$1,7")
      .replace(/^records_screened,(.*),140$/m, "records_screened,$1,999");
    const out = parsePrisma2020Csv(csv, base);
    expect(out.links.dbr_excluded).toEqual({ url: "https://osf.io/abcde", tooltip: "Excluded full texts" });
    expect(out.previous).toEqual({ studies: 7, reports: 7 });
    expect(out.differing).toEqual(["records_screened"]);
  });

  it("skips the template's placeholder links", () => {
    const template = [
      "data,node,box,description,boxtext,tooltips,url,n",
      "duplicates,node8,box3,Duplicate records,Duplicate records,Duplicate records,duplicates.html,0",
    ].join("\n");
    expect(parsePrisma2020Csv(template, base).links).toEqual({});
  });

  it("rejects files without the template columns", () => {
    expect(() => parsePrisma2020Csv("a,b\n1,2", base)).toThrow(/PRISMA2020/);
  });

  it("adds previous studies to the totals", () => {
    const v = prisma2020Values({ ...base, previous: { studies: 5, reports: 6 } });
    expect(v.total_studies).toBe("17");
    expect(v.total_reports).toBe("18");
  });
});

describe("diagram layout", () => {
  it("draws one column pair without other methods or previous studies", () => {
    const d = layoutDiagram(base);
    const keys = d.boxes.map((b) => b.key).filter(Boolean);
    expect(keys).not.toContain("website_results");
    expect(keys).not.toContain("previous_studies");
    expect(keys).toContain("new_studies");
  });

  it("adds the other methods and previous studies columns", () => {
    const d = layoutDiagram({
      ...base,
      previous: { studies: 5, reports: 5 },
      citations: 30,
      websites: 4,
      otherSought: 8,
      otherAssessed: 8,
    });
    const keys = d.boxes.map((b) => b.key);
    for (const k of ["previous_studies", "website_results", "other_excluded", "total_studies"]) {
      expect(keys).toContain(k);
    }
    const text = d.boxes.flatMap((b) => b.lines).join(" ");
    expect(text).toContain("Organizations (n = 0)");
    expect(text).toContain("Total studies included in review (n = 17)");
  });

  it("keeps boxes from overlapping", () => {
    const d = layoutDiagram({ ...base, citations: 3, otherSought: 1, previous: { studies: 2, reports: 2 } });
    const boxes = d.boxes.filter((b) => !b.kind.startsWith("title"));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap =
          a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap).toBe(false);
      }
    }
  });
});

describe("exports", () => {
  it("writes a parseable PDF with a valid xref offset", () => {
    const bytes = diagramPdf(layoutDiagram(base));
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    const start = parseInt(text.match(/startxref\n(\d+)/)![1], 10);
    expect(text.slice(start, start + 4)).toBe("xref");
    const obj3 = parseInt(text.match(/^(\d{10}) 00000 n $/gm)![2], 10);
    expect(text.slice(obj3, obj3 + 7)).toBe("3 0 obj");
  });

  it("escapes text and links boxes in the interactive HTML", () => {
    const d = layoutDiagram({ ...base, dbExcluded: [{ label: "<script>", count: 1 }] });
    const html = interactiveHtml({
      title: "Test & review",
      diagram: d,
      links: { dbr_excluded: { url: "https://osf.io/x" } },
      lists: { new_studies: { heading: "Included", records: [{ title: "A", authors: "Smith J", year: 2020, doi: null }] } },
      date: "2026-12-05",
    });
    expect(html).not.toContain("<script> ");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="https://osf.io/x"');
    expect(html).toContain('data-key="new_studies"');
    expect(diagramSvg(d)).not.toContain("<title>");
  });
});
