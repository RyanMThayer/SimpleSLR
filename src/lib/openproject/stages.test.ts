import { describe, expect, it } from "vitest";
import {
  availableStages,
  defaultStages,
  emailMatches,
  guessStatusMap,
  idFromHref,
  normalizeBaseUrl,
  overallPct,
  parseWpId,
  phaseOf,
  scheduleFlag,
  scheduleOf,
  shouldComment,
  stageProgress,
  type ReviewCounts,
} from "./stages";

const counts: ReviewCounts = {
  databasesEnabled: 4,
  databasesSearched: 3,
  activeRecords: 980,
  taSettled: 412,
  taConflicts: 3,
  ftEligible: 120,
  ftSettled: 45,
  ftNotRetrieved: 2,
  included: 40,
  appraised: 10,
  synthesized: 0,
  seeds: 8,
  seedsSearched: 4,
  snowballFound: 120,
  snowballScreened: 30,
};

describe("stage selection", () => {
  it("offers appraisal only when the review uses it", () => {
    expect(availableStages({ appraisal_enabled: false })).not.toContain("appraisal");
    expect(availableStages({ appraisal_enabled: true })).toContain("appraisal");
    expect(availableStages({})).not.toContain("appraisal");
  });
  it("leaves snowballing unticked by default", () => {
    expect(defaultStages({ appraisal_enabled: true })).toEqual([
      "search",
      "title_abstract",
      "full_text",
      "appraisal",
      "synthesis",
      "reporting",
    ]);
  });
});

describe("stageProgress", () => {
  it("measures screening with counts in the summary", () => {
    const p = stageProgress("title_abstract", counts, false);
    expect(p.pct).toBe(42);
    expect(p.summary).toBe("412 of 980 screened · 3 conflicts open");
  });
  it("never reads 100 until every item is done", () => {
    const p = stageProgress("title_abstract", { ...counts, taSettled: 979 }, false);
    expect(p.pct).toBe(99);
  });
  it("handles empty stages without dividing by zero", () => {
    expect(stageProgress("full_text", { ...counts, ftEligible: 0, ftSettled: 0 }, false).pct).toBe(0);
    expect(stageProgress("search", { ...counts, databasesEnabled: 0 }, false).summary).toMatch(/No databases/);
  });
  it("measures snowballing as seeds searched plus found papers screened", () => {
    const p = stageProgress("snowball", counts, false);
    expect(p.pct).toBe(37); // (50 + 25) / 2
    expect(p.summary).toBe("4 of 8 seeds searched · 30 of 120 found papers screened");
  });
  it("finishes snowballing at saturation, not before", () => {
    const all = { ...counts, seedsSearched: 8, snowballScreened: 120 };
    expect(stageProgress("snowball", all, false).pct).toBe(100);
    expect(stageProgress("snowball", { ...all, snowballScreened: 119 }, false).pct).toBe(99);
    // Searches that found nothing new leave nothing to screen.
    expect(stageProgress("snowball", { ...all, snowballFound: 0, snowballScreened: 0 }, false).pct).toBe(100);
    expect(stageProgress("snowball", { ...counts, seeds: 0, seedsSearched: 0, snowballFound: 0, snowballScreened: 0 }, false)).toMatchObject({
      pct: 0,
      summary: "No included studies to snowball from yet",
    });
    expect(stageProgress("snowball", { ...counts, seeds: 0 }, true).pct).toBe(100);
  });
  it("finishes manual stages only when marked done", () => {
    expect(stageProgress("reporting", counts, false).pct).toBe(0);
    expect(stageProgress("reporting", counts, true).pct).toBe(100);
    expect(stageProgress("synthesis", counts, true)).toMatchObject({ pct: 100 });
  });
  it("averages stages for the parent", () => {
    expect(overallPct([{ pct: 100 }, { pct: 50 }, { pct: 0 }])).toBe(50);
    expect(overallPct([])).toBe(0);
  });
});

describe("phases and comments", () => {
  it("maps percent to a phase", () => {
    expect(phaseOf(0)).toBe("not_started");
    expect(phaseOf(1)).toBe("in_progress");
    expect(phaseOf(100)).toBe("done");
  });
  it("comments on start, every 10 points, and completion", () => {
    expect(shouldComment(0, null)).toBe(false);
    expect(shouldComment(3, null)).toBe(true);
    expect(shouldComment(8, 3)).toBe(false);
    expect(shouldComment(13, 3)).toBe(true);
    expect(shouldComment(100, 97)).toBe(true);
    expect(shouldComment(100, 100)).toBe(false);
  });
});

describe("scheduleFlag", () => {
  it("flags overdue, behind and done", () => {
    expect(scheduleFlag(50, "2026-11-01", "2026-11-30", "2026-12-01")).toBe("overdue");
    expect(scheduleFlag(100, "2026-11-01", "2026-11-30", "2026-12-01")).toBe("done");
    // 20 of 30 days elapsed (67 %), 30 % done: behind.
    expect(scheduleFlag(30, "2026-11-01", "2026-12-01", "2026-11-21")).toBe("behind");
    expect(scheduleFlag(60, "2026-11-01", "2026-12-01", "2026-11-21")).toBe("on_track");
    expect(scheduleFlag(0, null, null, "2026-11-21")).toBe("unscheduled");
    // Due today is not overdue yet.
    expect(scheduleFlag(10, null, "2026-11-21", "2026-11-21")).toBe("on_track");
  });
});

describe("parsing", () => {
  it("normalizes instance URLs", () => {
    expect(normalizeBaseUrl("myteam.openproject.com")).toBe("https://myteam.openproject.com");
    expect(normalizeBaseUrl("https://op.uni.de/openproject/api/v3/")).toBe("https://op.uni.de/openproject");
    expect(normalizeBaseUrl("https://op.uni.de/projects/thesis/work_packages/12")).toBe("https://op.uni.de");
    expect(normalizeBaseUrl("https://organization.openproject.com/projects/project")).toBe("https://organization.openproject.com");
    expect(normalizeBaseUrl("https://organization.openproject.com/projects/project/")).toBe("https://organization.openproject.com");
    expect(normalizeBaseUrl("http://op.uni.de")).toBeNull();
    expect(normalizeBaseUrl("http://localhost:8080")).toBe("http://localhost:8080");
    expect(normalizeBaseUrl("")).toBeNull();
  });
  it("reads work package ids from ids and links", () => {
    expect(parseWpId("1234")).toBe(1234);
    expect(parseWpId("#88")).toBe(88);
    expect(parseWpId("https://x.openproject.com/projects/a/work_packages/57/activity")).toBe(57);
    expect(parseWpId("https://x.openproject.com/wp/58")).toBe(58);
    expect(parseWpId("https://x.openproject.com/work_packages/details/91/overview")).toBe(91);
    expect(parseWpId("abc")).toBeNull();
    expect(parseWpId("0")).toBeNull();
  });
  it("extracts the OpenProject-owned fields", () => {
    expect(idFromHref("/api/v3/users/12")).toBe(12);
    expect(idFromHref(null)).toBeNull();
    const s = scheduleOf({
      id: 5,
      subject: "Full-text screening",
      startDate: "2026-12-01",
      dueDate: "2026-12-15",
      _links: {
        assignee: { href: "/api/v3/users/7", title: "Dana Weber" },
        status: { href: "/api/v3/statuses/2", title: "In progress" },
      },
    });
    expect(s).toEqual({
      wp_id: 5,
      subject: "Full-text screening",
      start: "2026-12-01",
      due: "2026-12-15",
      assignee_op_id: 7,
      assignee_name: "Dana Weber",
      status_name: "In progress",
    });
    // Unassigned work packages carry a null href.
    expect(scheduleOf({ id: 6, _links: { assignee: { href: null } } }).assignee_name).toBeNull();
    // Milestones use one date.
    expect(scheduleOf({ id: 7, date: "2027-01-10" }).due).toBe("2027-01-10");
  });
  it("guesses default status ids", () => {
    expect(
      guessStatusMap([
        { id: 1, name: "New" },
        { id: 7, name: "In progress" },
        { id: 12, name: "Closed", isClosed: true },
        { id: 14, name: "Rejected", isClosed: true },
      ])
    ).toEqual({ not_started: 1, in_progress: 7, done: 12 });
    expect(guessStatusMap([{ id: 3, name: "Rejected", isClosed: true }])).toEqual({});
  });
});

describe("emailMatches", () => {
  it("pairs by email, once per OpenProject user, skipping paired members", () => {
    const res = emailMatches(
      [
        { user_id: "a", email: "Ana@Uni.de" },
        { user_id: "b", email: "ben@uni.de" },
        { user_id: "c", email: "ana@uni.de" },
        { user_id: "d", email: null },
      ],
      [
        { id: 1, name: "Ana", email: "ana@uni.de" },
        { id: 2, name: "Ben", email: "ben@uni.de" },
      ],
      new Set(["b"])
    );
    expect(res).toEqual([{ user_id: "a", op_user_id: 1, op_name: "Ana" }]);
  });
});
