import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { encryptToken } from "./crypto";
import { syncProject } from "./sync";

beforeAll(() => {
  process.env.OPENPROJECT_SECRET_KEY = "test-key";
});
afterEach(() => vi.unstubAllGlobals());

const PID = "11111111-1111-1111-1111-111111111111";

/** Just enough of supabase-js for the sync: filtered selects and rpc. */
function fakeSupabase(tables: Record<string, Record<string, unknown>[]>) {
  const rpcs: { name: string; args: Record<string, unknown> }[] = [];
  const query = (rows: Record<string, unknown>[]) => {
    let out = rows;
    const q = {
      select: () => q,
      eq: (col: string, v: unknown) => {
        out = out.filter((r) => r[col] === v);
        return q;
      },
      range: (a: number, b: number) => Promise.resolve({ data: out.slice(a, b + 1), error: null }),
      maybeSingle: () => Promise.resolve({ data: out[0] ?? null, error: null }),
      then: (res: (v: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: out, error: null }).then(res),
    };
    return q;
  };
  const client = {
    from: (t: string) => query(tables[t] ?? []),
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      if (name === "openproject_token") return Promise.resolve({ data: encryptToken("tok"), error: null });
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { client: client as unknown as SupabaseClient, rpcs };
}

type Call = { method: string; url: string; body: Record<string, unknown> | null };

function fakeOpenProject(opts: { statusBased?: boolean } = {}) {
  const calls: Call[] = [];
  const wps: Record<number, Record<string, unknown>> = {
    100: {
      id: 100, subject: "Literature review", startDate: "2026-11-01", dueDate: "2027-01-31", percentageDone: 0, lockVersion: 3,
      _links: { project: { href: "/api/v3/projects/9", title: "Thesis" }, status: { href: "/api/v3/statuses/1" }, schema: { href: "/api/v3/work_packages/schemas/9-1" }, assignee: { href: null } },
    },
    101: {
      id: 101, subject: "Title and abstract screening", startDate: "2026-11-01", dueDate: "2026-12-15", percentageDone: 0, lockVersion: 1,
      _links: { status: { href: "/api/v3/statuses/1", title: "New" }, assignee: { href: "/api/v3/users/7", title: "Dana" } },
    },
  };
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method: init.method ?? "GET", url, body });
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("apikey:tok").toString("base64")}`);
    const m = url.match(/\/api\/v3\/work_packages\/(\d+)(\/activities)?/);
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (url.includes("/schemas/")) return json({ percentageDone: { writable: !opts.statusBased } });
    if (m && m[2]) return json({ _type: "Activity::Comment" }, 201);
    if (m && init.method === "PATCH") {
      if (opts.statusBased && body && "percentageDone" in body) {
        return json({ errorIdentifier: "urn:openproject-org:api:v3:errors:PropertyIsReadOnly", message: "% Complete was attempted to be written but is not writable." }, 422);
      }
      return json({ ...wps[Number(m[1])], ...body });
    }
    if (m) return json(wps[Number(m[1])]);
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

function tables() {
  return {
    openproject_links: [{ project_id: PID, base_url: "https://op.test", parent_wp_id: 100, status_map: { not_started: 1, in_progress: 7, done: 12 }, progress_writable: null, last_pushed_at: null }],
    openproject_stages: [{ project_id: PID, stage: "title_abstract", wp_id: 101, manual_done: false, last_pct: null, last_status: null, last_comment_pct: null }],
    projects: [{ id: PID, required_opinions_ta: 1, required_opinions_ft: 1 }],
    records: [
      { id: "r1", project_id: PID, status: "active", retrieval_status: null },
      { id: "r2", project_id: PID, status: "active", retrieval_status: null },
      { id: "r3", project_id: PID, status: "active", retrieval_status: null },
      { id: "r4", project_id: PID, status: "active", retrieval_status: null },
    ],
    screening_decisions: [{ project_id: PID, record_id: "r1", decision: "include", stage: "title_abstract" }],
  };
}

describe("syncProject", () => {
  it("pulls the schedule and pushes only SimpleSLR-owned fields", async () => {
    const calls = fakeOpenProject();
    const { client, rpcs } = fakeSupabase(tables());
    const res = await syncProject(client, PID, { force: true });
    expect(res.ok).toBe(true);

    const pull = rpcs.find((r) => r.name === "openproject_record_pull")!;
    expect(pull.args.p_parent).toMatchObject({ due: "2027-01-31" });
    expect(pull.args.p_stages).toEqual([expect.objectContaining({ wp_id: 101, due: "2026-12-15", assignee_op_id: 7 })]);

    const patches = calls.filter((c) => c.method === "PATCH");
    // Stage: 1 of 4 screened = 25 %, moved to "In progress".
    expect(patches[0]).toMatchObject({ url: expect.stringContaining("/work_packages/101"), body: { lockVersion: 1, percentageDone: 25, _links: { status: { href: "/api/v3/statuses/7" } } } });
    // Parent: overall % only, never its status, dates or assignee.
    expect(patches[1].body).toEqual({ lockVersion: 3, percentageDone: 25 });
    for (const p of patches) {
      expect(Object.keys(p.body!)).not.toEqual(expect.arrayContaining(["dueDate"]));
      expect(p.body).not.toHaveProperty("startDate");
    }
    const comment = calls.find((c) => c.url.includes("/activities"));
    expect(comment?.body).toEqual({ comment: { raw: expect.stringContaining("1 of 4 screened") } });

    const push = rpcs.find((r) => r.name === "openproject_record_push")!;
    expect(push.args).toMatchObject({ p_error: null, p_progress_writable: true, p_stages: [{ stage: "title_abstract", pct: 25, status: "in_progress", comment_pct: 25 }] });
  });

  it("explains status-based progress mode and still moves the status", async () => {
    const calls = fakeOpenProject({ statusBased: true });
    const { client, rpcs } = fakeSupabase(tables());
    const res = await syncProject(client, PID, { force: true });
    expect(res.ok).toBe(true);
    expect(res.warnings[0]).toMatch(/status-based progress mode/);
    const patches = calls.filter((c) => c.method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({ lockVersion: 1, _links: { status: { href: "/api/v3/statuses/7" } } });
    expect(rpcs.find((r) => r.name === "openproject_record_push")!.args.p_progress_writable).toBe(false);
  });

  it("skips when synced recently and progress is unchanged", async () => {
    const calls = fakeOpenProject();
    const t = tables();
    t.openproject_links[0].last_pushed_at = new Date().toISOString() as unknown as null;
    t.openproject_stages[0].last_pct = 25 as unknown as null;
    const { client } = fakeSupabase(t);
    expect((await syncProject(client, PID)).skipped).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("pushes right away when a settings change moves progress, even inside the throttle", async () => {
    // Independent screening was on (2 opinions needed), so the last push
    // sent 0 %. Turned off again, the single opinions settle the records.
    const calls = fakeOpenProject();
    const t = tables();
    t.openproject_links[0].last_pushed_at = new Date().toISOString() as unknown as null;
    t.openproject_stages[0].last_pct = 0 as unknown as null;
    t.openproject_stages[0].last_status = "not_started" as unknown as null;
    t.screening_decisions = t.records.map((r) => ({ project_id: PID, record_id: r.id, decision: "exclude", stage: "title_abstract" }));
    const { client, rpcs } = fakeSupabase(t);
    const res = await syncProject(client, PID);
    expect(res.skipped).toBeUndefined();
    const patches = calls.filter((c) => c.method === "PATCH");
    expect(patches[0]).toMatchObject({ url: expect.stringContaining("/work_packages/101"), body: { percentageDone: 100, _links: { status: { href: "/api/v3/statuses/12" } } } });
    expect(rpcs.find((r) => r.name === "openproject_record_push")!.args).toMatchObject({ p_stages: [{ stage: "title_abstract", pct: 100, status: "done" }] });
  });

  it("counts records below the independent screening quota as unscreened", async () => {
    fakeOpenProject();
    const t = tables();
    t.projects[0].required_opinions_ta = 2;
    const { client, rpcs } = fakeSupabase(t);
    await syncProject(client, PID, { force: true });
    expect(rpcs.find((r) => r.name === "openproject_record_push")!.args).toMatchObject({ p_stages: [{ stage: "title_abstract", pct: 0 }] });
  });
});
