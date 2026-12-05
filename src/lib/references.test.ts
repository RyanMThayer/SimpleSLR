import { describe, expect, it } from "vitest";
import {
  REFERENCE_GROUPS,
  apaAuthorList,
  apaSegments,
  citeGroup,
  citeNarrative,
  citeParenthetical,
  formatApa,
  referenceLink,
  refById,
} from "./references";

const all = REFERENCE_GROUPS.flatMap((g) => g.refs);

describe("reference data", () => {
  it("has unique, anchor-safe ids", () => {
    const ids = all.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+$/);
  });

  it("gives every reference the fields the page renders", () => {
    for (const r of all) {
      expect(r.authors.length).toBeGreaterThan(0);
      expect(r.title.length).toBeGreaterThan(0);
      if (r.kind !== "report") expect(r.container?.length).toBeGreaterThan(0);
      for (const a of r.authors) expect(a).toMatch(/^\S.* [A-Z][A-Z-]*$/);
      expect(r.note.length).toBeGreaterThan(0);
      expect(r.year).toBeGreaterThan(1950);
      expect(r.year).toBeLessThanOrEqual(new Date().getFullYear());
    }
  });

  it("has well-formed DOIs and https URLs where present", () => {
    for (const r of all) {
      if (r.doi) expect(r.doi).toMatch(/^10\.\d{4,}\//);
      if (r.url) expect(r.url).toMatch(/^https:\/\//);
    }
  });

  it("keeps every group non-empty", () => {
    for (const g of REFERENCE_GROUPS) {
      expect(g.refs.length).toBeGreaterThan(0);
    }
  });

  it("resolves the ids the Report page cites", () => {
    for (const id of [
      "page2021",
      "page2021ee",
      "rethlefsen2021",
      "websterwatson2002",
      "vombrocke2009",
      "fain2025",
      "wohlin2014",
      "waffenschmidt2019",
      "cohen1960",
      "fleiss1971",
      "landiskoch1977",
      "lefebvre2025",
      "khraisha2024",
      "kitchenham2007",
      "dyba2008",
      "hong2018",
      "bandara2015",
    ]) {
      expect(refById(id).id).toBe(id);
    }
    expect(() => refById("nope")).toThrow();
  });

  it("keeps sources the tool does not actually implement OFF the page", () => {
    // Audited out 2026-09-01: canonical literature, but no feature
    // traces to them, and competitor tool papers are not methodology.
    // kitchenham2007 returned 2026-11-30: quality appraisal cites it.
    for (const dropped of [
      "okoli2015",
      "levyellis2006",
      "gusenbauer2020",
      "ouzzani2016",
      "vandeschoot2021",
    ]) {
      expect(all.some((r) => r.id === dropped)).toBe(false);
    }
  });
});

describe("APA 7 entries", () => {
  it("writes author lists with initials, particles, hyphens and a group author", () => {
    expect(apaAuthorList({ authors: ["Cohen J"] })).toBe("Cohen, J.");
    expect(apaAuthorList({ authors: ["Kitchenham B", "Charters S"] })).toBe(
      "Kitchenham, B., & Charters, S."
    );
    expect(apaAuthorList({ authors: ["vom Brocke J", "Simons A", "Niehaves B"] })).toBe(
      "vom Brocke, J., Simons, A., & Niehaves, B."
    );
    expect(apaAuthorList({ authors: ["Metzendorf M-I"] })).toBe("Metzendorf, M.-I.");
    expect(apaAuthorList(refById("rethlefsen2021"))).toMatch(
      /Koffel, J\. B\., & PRISMA-S Group$/
    );
  });

  it("lists 19 authors, an ellipsis and the last author past 20 (section 9.8)", () => {
    const list = apaAuthorList(refById("page2021"));
    expect(list).toMatch(/^Page, M\. J\., McKenzie, J\. E\.,/);
    expect(list).toMatch(/McDonald, S\., \. \. \. Moher, D\.$/);
    expect(list.split("., ").length).toBe(19 + 1);
  });

  it("formats a journal article with the journal and volume in italics", () => {
    expect(formatApa(refById("cohen1960"))).toBe(
      "Cohen, J. (1960). A coefficient of agreement for nominal scales. Educational and Psychological Measurement, 20(1), 37–46. https://doi.org/10.1177/001316446002000104"
    );
    const italic = apaSegments(refById("cohen1960")).filter((s) => s.italic);
    expect(italic.map((s) => s.text)).toEqual(["Educational and Psychological Measurement, 20"]);
  });

  it("cites PRISMA2020 exactly as its authors ask", () => {
    expect(formatApa(refById("haddaway2022"))).toBe(
      "Haddaway, N. R., Page, M. J., Pritchard, C. C., & McGuinness, L. A. (2022). PRISMA2020: An R package and Shiny app for producing PRISMA 2020-compliant flow diagrams, with interactivity for optimised digital transparency and Open Synthesis. Campbell Systematic Reviews, 18, e1230. https://doi.org/10.1002/cl2.1230"
    );
  });

  it("italicizes the report title, the proceedings and the book, not the paper title", () => {
    const italic = (id: string) =>
      apaSegments(refById(id)).filter((s) => s.italic).map((s) => s.text);
    expect(italic("kitchenham2007")).toEqual([
      "Guidelines for performing systematic literature reviews in software engineering",
    ]);
    expect(italic("wohlin2014")[0]).toMatch(/^Proceedings of the 18th/);
    expect(italic("lefebvre2025")).toEqual([
      "Cochrane handbook for systematic reviews of interventions",
    ]);
    expect(formatApa(refById("lefebvre2025"))).toContain(
      "In J. P. T. Higgins, J. Thomas, J. Chandler, M. Cumpston, T. Li, M. J. Page, & V. A. Welch (Eds.), Cochrane handbook"
    );
    expect(formatApa(refById("fain2025"))).toMatch(/^Fain, J\. A\. \(2025, April 3\)\. How to write/);
  });

  it("links every entry, DOIs as https://doi.org URLs", () => {
    for (const r of all) {
      const link = referenceLink(r);
      expect(link).toMatch(/^https:\/\//);
      if (r.doi) expect(link).toBe(`https://doi.org/${r.doi}`);
      expect(apaSegments(r).at(-1)).toEqual({ text: link, link: true });
    }
  });

  it("writes in-text citations in APA 7 form", () => {
    expect(citeParenthetical(refById("wohlin2014"))).toBe("Wohlin, 2014");
    expect(citeParenthetical(refById("websterwatson2002"))).toBe("Webster & Watson, 2002");
    expect(citeNarrative(refById("websterwatson2002"))).toBe("Webster and Watson (2002)");
    expect(citeNarrative(refById("kitchenham2007"), "section 6.3")).toBe(
      "Kitchenham and Charters (2007, section 6.3)"
    );
    expect(citeParenthetical(refById("haddaway2022"))).toBe("Haddaway et al., 2022");
    expect(citeGroup(["cohen1960", "fleiss1971"])).toBe("(Cohen, 1960; Fleiss, 1971)");
  });

  it("tells same-year, same-first-author sources apart (section 8.18)", () => {
    const cites = all.map(citeParenthetical);
    expect(new Set(cites).size).toBe(cites.length);
    expect(citeParenthetical(refById("page2021"))).toBe("Page, McKenzie, et al., 2021");
    expect(citeParenthetical(refById("page2021ee"))).toBe("Page, Moher, et al., 2021");
  });
});

describe("PRISMA2020 citation", () => {
  it("matches the authors' requested citation exactly", () => {
    expect(formatApa(refById("haddaway2022"))).toBe(
      "Haddaway, N. R., Page, M. J., Pritchard, C. C., & McGuinness, L. A. (2022). PRISMA2020: An R package and Shiny app for producing PRISMA 2020-compliant flow diagrams, with interactivity for optimised digital transparency and Open Synthesis. Campbell Systematic Reviews, 18, e1230. https://doi.org/10.1002/cl2.1230"
    );
  });
});
