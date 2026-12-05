import { describe, expect, it } from "vitest";
import { feedEvents, fromDeadlines, fromOpenProject } from "./schedule";
import type { OpLinkRow, OpStageRow } from "./openproject/stages";

const review = { id: "p1", name: "Digital twins review" };
const site = "https://simpleslr.de";

describe("feedEvents from simple due dates", () => {
  const schedule = fromDeadlines([
    { project_id: "p1", stage: "review", due_date: "2027-03-01", assignee: null },
    { project_id: "p1", stage: "title_abstract", due_date: "2027-01-15", assignee: "me" },
    { project_id: "p1", stage: "full_text", due_date: "2027-02-01", assignee: "other" },
    { project_id: "p1", stage: "synthesis", due_date: "2027-02-15", assignee: null },
  ]);
  const events = feedEvents(review, schedule, "me", site);

  it("includes the review deadline, my stages and unassigned stages", () => {
    expect(events.map((e) => e.uid)).toEqual([
      "p1-review@simpleslr.de",
      "p1-title_abstract@simpleslr.de",
      "p1-synthesis@simpleslr.de",
    ]);
  });
  it("names the stage and the review, nothing personal", () => {
    expect(events[1].summary).toBe("Title/abstract screening due: Digital twins review");
    expect(events[1].description).toContain("Assigned to you.");
    expect(events[1].url).toBe("https://simpleslr.de/projects/p1");
  });
});

describe("feedEvents from OpenProject", () => {
  const link = {
    project_id: "p1",
    parent_start: null,
    parent_due: "2027-03-01",
    parent_assignee_op_id: null,
    parent_assignee_name: null,
  } as unknown as OpLinkRow;
  const stage = (s: string, due: string, op: number | null, name: string | null, pct: number) =>
    ({ project_id: "p1", stage: s, start_date: null, due_date: due, assignee_op_id: op, assignee_name: name, last_pct: pct }) as unknown as OpStageRow;
  const schedule = fromOpenProject(
    link,
    [stage("full_text", "2027-02-01", 7, "Max Mustermann", 40), stage("search", "2027-01-01", 9, "John Smith", 100), stage("snowball", "2027-02-10", null, null, 0)],
    [{ project_id: "p1", user_id: "me", op_user_id: 9, op_name: "John Smith", matched_by: "email" }]
  );

  it("keeps stages mapped to me and unassigned ones, drops other people's", () => {
    const events = feedEvents(review, schedule, "me", site);
    expect(events.map((e) => e.uid)).toEqual([
      "p1-review@simpleslr.de",
      "p1-search@simpleslr.de",
      "p1-snowball@simpleslr.de",
    ]);
    expect(events[1].description).toContain("100% complete");
  });
});
