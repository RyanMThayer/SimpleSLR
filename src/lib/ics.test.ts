import { describe, expect, it } from "vitest";
import { buildCalendar, escapeText, foldLine } from "./ics";

describe("escapeText", () => {
  it("escapes commas, semicolons, backslashes and newlines", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
});

describe("foldLine", () => {
  it("leaves short lines alone", () => {
    expect(foldLine("SUMMARY:short")).toBe("SUMMARY:short");
  });
  it("folds at 75 octets without splitting characters", () => {
    const line = "SUMMARY:" + "ä".repeat(60);
    const folded = foldLine(line);
    const enc = new TextEncoder();
    for (const part of folded.split("\r\n")) expect(enc.encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").map((p, i) => (i === 0 ? p : p.slice(1))).join("")).toBe(line);
  });
});

describe("buildCalendar", () => {
  it("writes all-day events with stable ids and CRLF line ends", () => {
    const ics = buildCalendar(
      "SimpleSLR deadlines",
      [{ uid: "p1-search@simpleslr.de", date: "2026-12-31", summary: "Search due: E-participation, a review", url: "https://simpleslr.de/projects/p1" }],
      new Date("2026-12-04T10:00:00Z")
    );
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("UID:p1-search@simpleslr.de\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n");
    expect(ics).toContain("DTSTAMP:20261204T100000Z\r\n");
    expect(ics).toContain("SUMMARY:Search due: E-participation\\, a review\r\n");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
  it("skips events without a valid date", () => {
    expect(buildCalendar("x", [{ uid: "a", date: "", summary: "s" }])).not.toContain("VEVENT");
  });
});
