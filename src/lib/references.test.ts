import { describe, expect, it } from "vitest";
import {
  REFERENCE_GROUPS,
  apaAuthors,
  apaParts,
  formatApa,
  formatReference,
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
      expect(r.cite.length).toBeGreaterThan(0);
      expect(r.authors.length).toBeGreaterThan(0);
      expect(r.title.length).toBeGreaterThan(0);
      expect(r.venue.length).toBeGreaterThan(0);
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

  it("formats a reference as one citation line", () => {
    expect(formatReference(refById("cohen1960"))).toBe(
      "Cohen J (1960). A coefficient of agreement for nominal scales. Educational and Psychological Measurement 20(1):37–46. doi:10.1177/001316446002000104"
    );
  });
});

describe("APA 7 entries", () => {
  it("formats authors with initials, particles and hyphens", () => {
    expect(apaAuthors("Cohen J")).toBe("Cohen, J.");
    expect(apaAuthors("Kitchenham B, Charters S")).toBe(
      "Kitchenham, B., & Charters, S."
    );
    expect(apaAuthors("Landis JR, Koch GG")).toBe("Landis, J. R., & Koch, G. G.");
    expect(apaAuthors("vom Brocke J, Simons A, Niehaves B")).toBe(
      "vom Brocke, J., Simons, A., & Niehaves, B."
    );
    expect(apaAuthors("Metzendorf M-I")).toBe("Metzendorf, M.-I.");
    expect(apaAuthors("Hong QN, Fàbregues S, et al.")).toBe(
      "Hong, Q. N., Fàbregues, S., et al."
    );
  });

  it("splits journal articles into journal, volume, issue and pages", () => {
    expect(formatApa(refById("cohen1960"))).toBe(
      "Cohen, J. (1960). A coefficient of agreement for nominal scales. Educational and Psychological Measurement, 20(1), 37–46. https://doi.org/10.1177/001316446002000104"
    );
    expect(apaParts(refById("page2021")).journal).toEqual({
      name: "BMJ",
      volume: "372",
      issue: undefined,
      pages: "n71",
    });
  });

  it("keeps reports, proceedings and chapters as written, with their URL", () => {
    const k = apaParts(refById("kitchenham2007"));
    expect(k.journal).toBeUndefined();
    expect(k.link).toMatch(/^https:\/\//);
    expect(apaParts(refById("lefebvre2025")).journal).toBeUndefined();
    expect(apaParts(refById("vombrocke2009")).journal).toBeUndefined();
  });

  it("links every source the Settings cards cite", () => {
    for (const id of [
      "kitchenham2007",
      "lefebvre2025",
      "waffenschmidt2019",
      "dyba2008",
      "hong2018",
      "wohlin2014",
    ]) {
      expect(apaParts(refById(id)).link).toMatch(/^https:\/\//);
    }
  });
});

describe("PRISMA2020 citation", () => {
  it("matches the authors' requested citation exactly", () => {
    expect(formatApa(refById("haddaway2022"))).toBe(
      "Haddaway, N. R., Page, M. J., Pritchard, C. C., & McGuinness, L. A. (2022). PRISMA2020: An R package and Shiny app for producing PRISMA 2020-compliant flow diagrams, with interactivity for optimised digital transparency and Open Synthesis. Campbell Systematic Reviews, 18, e1230. https://doi.org/10.1002/cl2.1230"
    );
  });
});
