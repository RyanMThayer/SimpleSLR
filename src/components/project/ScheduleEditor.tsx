"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import type { Project, ProjectMember } from "@/lib/types";
import { availableStages } from "@/lib/openproject/stages";
import { scheduleLabel, type ScheduleStage, type StageDeadlineRow } from "@/lib/schedule";

const panel =
  "mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900";
const h2 = "font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50";
const lead = "text-sm text-zinc-600 dark:text-zinc-300";
const hint = "text-xs text-zinc-600 dark:text-zinc-400";
const inputCls =
  "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";

/**
 * Simple stage due dates for reviews not linked to OpenProject: one
 * optional date and assignee per stage, plus the overall deadline.
 * Each change saves on its own. They show on the project page and in
 * each teammate's calendar feed. Linked reviews take their schedule
 * from OpenProject, so the editor steps aside.
 */
export default function ScheduleEditor({
  project,
  userId,
  isOwner,
}: {
  project: Project;
  userId: string;
  isOwner: boolean;
}) {
  const [rows, setRows] = useState<StageDeadlineRow[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [linked, setLinked] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [d, m, l] = await Promise.all([
      supabase.from("stage_deadlines").select("*").eq("project_id", project.id),
      supabase
        .from("project_members")
        .select("project_id, user_id, role, joined_at, profiles(display_name, email)")
        .eq("project_id", project.id)
        .order("joined_at"),
      supabase.from("openproject_links").select("project_id").eq("project_id", project.id).maybeSingle(),
    ]);
    if (d.error && /stage_deadlines/.test(d.error.message)) {
      setError("Stage due dates need migration 0041_schedule_calendar.sql. Run it in the Supabase SQL Editor first.");
    }
    setRows((d.data as StageDeadlineRow[] | null) ?? []);
    setMembers((m.data ?? []) as unknown as ProjectMember[]);
    setLinked(Boolean(l.data));
    setReady(true);
  }, [project.id]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function save(stage: ScheduleStage, due: string, assignee: string | null) {
    setError(null);
    const supabase = createClient();
    const { error: err } = due
      ? await supabase.from("stage_deadlines").upsert(
          { project_id: project.id, stage, due_date: due, assignee, updated_at: new Date().toISOString() },
          { onConflict: "project_id,stage" }
        )
      : await supabase.from("stage_deadlines").delete().eq("project_id", project.id).eq("stage", stage);
    if (err) {
      setError(err.message);
      return;
    }
    load();
  }

  if (!ready) return null;

  const stages: ScheduleStage[] = ["review", ...availableStages(project)];
  const nameOf = (m: ProjectMember) =>
    m.user_id === userId ? "You" : (m.profiles?.display_name ?? m.profiles?.email ?? "Member");

  return (
    <div className={panel} id="schedule">
      <div>
        <h2 className={h2}>Schedule</h2>
        <p className={lead}>
          Due dates for each stage and who is responsible. They show on the
          project page and in each teammate&apos;s calendar.
        </p>
      </div>
      {linked ? (
        <p className={hint}>
          This review&apos;s schedule comes from OpenProject. Change dates and
          assignees there; see{" "}
          <Link href="#integrations" className="underline underline-offset-2">
            Integrations
          </Link>
          .
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {stages.map((stage) => {
            const row = rows.find((r) => r.stage === stage);
            return (
              <div key={stage} className="grid grid-cols-1 items-center gap-2 py-2 sm:grid-cols-[minmax(0,13rem)_10rem_1fr]">
                <span className="text-sm font-medium text-zinc-900 dark:text-zinc-50">{scheduleLabel(stage)}</span>
                <input
                  type="date"
                  aria-label={`${scheduleLabel(stage)} due date`}
                  className={inputCls}
                  disabled={!isOwner}
                  value={row?.due_date ?? ""}
                  onChange={(e) => save(stage, e.target.value, row?.assignee ?? null)}
                />
                {stage === "review" ? (
                  <span />
                ) : (
                  <select
                    aria-label={`${scheduleLabel(stage)} assignee`}
                    className={inputCls}
                    disabled={!isOwner || !row}
                    value={row?.assignee ?? ""}
                    onChange={(e) => row && save(stage, row.due_date, e.target.value || null)}
                  >
                    <option value="">Whole team</option>
                    {members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {nameOf(m)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}
        </div>
      )}
      {!linked && (
        <p className={hint}>
          Teammates see their own deadlines in Outlook, Google or Apple
          Calendar by subscribing once under{" "}
          <Link href="#integrations" className="underline underline-offset-2">
            Integrations &gt; Calendar
          </Link>
          .
        </p>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
