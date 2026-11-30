import { describe, expect, it } from "vitest";
import { buildScreeningLog, overruledAiRemovals } from "./auditLog";
import type { AuditEvent, RecordRow, ScreeningDecision } from "./types";

const rec = { id: "r1", title: "E-government adoption", doi: "10.1/x" } as RecordRow;
const names: Record<string, string> = { u1: "Ana", u2: "Ben" };
const base = {
  records: [rec],
  resolutions: [],
  nameOf: (id: string | null | undefined) => (id ? (names[id] ?? "member") : ""),
  reasonLabel: (id: string | null | undefined) => (id === "e1" ? "Not e-government" : ""),
  codeLabel: () => "",
};
let seq = 0;
const ev = (e: Partial<AuditEvent>): AuditEvent => ({
  id: ++seq,
  project_id: "p",
  record_id: "r1",
  entity: "screening_decision",
  action: "insert",
  stage: "title_abstract",
  old_value: null,
  new_value: null,
  actor: "u1",
  created_at: "2026-11-01T10:00:00+00:00",
  ...e,
});
const dec = (d: Partial<ScreeningDecision>): ScreeningDecision => ({
  id: "d",
  project_id: "p",
  record_id: "r1",
  stage: "title_abstract",
  decision: "include",
  reason_id: null,
  inclusion_code_id: null,
  note: null,
  decided_by: "u1",
  decided_at: "2026-10-01T09:00:00.123+00:00",
  ...d,
});

describe("buildScreeningLog", () => {
  it("logs pre-audit decisions from the current table", () => {
    const rows = buildScreeningLog({ ...base, decisions: [dec({})], audit: [] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      time: "2026-10-01T09:00:00Z",
      event: "opinion",
      decision: "include",
      reviewer: "Ana",
      ai: "no",
    });
  });

  it("reconstructs a pre-audit opinion and its later change without duplicating it", () => {
    const old = { decision: "include", decided_by: "u1", decided_at: "2026-10-01T09:00:00+00:00" };
    const rows = buildScreeningLog({
      ...base,
      decisions: [dec({ decision: "exclude", reason_id: "e1" })],
      audit: [
        ev({
          action: "update",
          old_value: old,
          new_value: { decision: "exclude", reason_id: "e1", decided_by: "u1" },
        }),
      ],
    });
    expect(rows.map((r) => r.event)).toEqual(["opinion", "opinion changed (was include)"]);
    expect(rows[1].reasonOrCode).toBe("Not e-government");
  });

  it("records who removed someone else's opinion", () => {
    const rows = buildScreeningLog({
      ...base,
      decisions: [],
      audit: [
        ev({ new_value: { decision: "exclude", decided_by: "u2" }, actor: "u2" }),
        ev({
          action: "delete",
          old_value: { decision: "exclude", decided_by: "u2" },
          actor: "u1",
          created_at: "2026-11-02T10:00:00+00:00",
        }),
      ],
    });
    expect(rows[1]).toMatchObject({ event: "opinion removed", reviewer: "Ben", by: "Ana" });
  });

  it("marks AI prescreen removals as AI and logs the human overrule", () => {
    const audit = [
      ev({
        entity: "record_status",
        action: "update",
        stage: null,
        old_value: { status: "active" },
        new_value: { status: "prescreen_excluded" },
      }),
      ev({
        entity: "record_status",
        action: "update",
        stage: null,
        old_value: { status: "prescreen_excluded" },
        new_value: { status: "active" },
        actor: "u2",
        created_at: "2026-11-03T10:00:00+00:00",
      }),
    ];
    const rows = buildScreeningLog({ ...base, decisions: [], audit });
    expect(rows[0]).toMatchObject({ event: "removed by AI prescreen", ai: "yes", by: "run by Ana" });
    expect(rows[1]).toMatchObject({ ai: "no", reviewer: "Ben" });
    expect(rows[1].event).toContain("overruled");
    expect([...overruledAiRemovals(audit)]).toEqual(["r1"]);
  });
});
