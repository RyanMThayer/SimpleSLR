"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  daysUntil,
  scheduleFlag,
  shortDate,
  sortStages,
  stageDef,
  type OpLinkRow,
  type OpMemberRow,
  type OpStageRow,
  type ScheduleFlag,
} from "@/lib/openproject/stages";
import type { ProjectMember } from "@/lib/types";
import { OP_SYNCED_EVENT } from "./OpenProjectAutoSync";

const FLAG_STYLE: Record<ScheduleFlag, { label: string; cls: string } | null> = {
  done: { label: "done", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  overdue: { label: "overdue", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  behind: { label: "behind", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  on_track: null,
  unscheduled: null,
};

function relative(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/**
 * The SLR's schedule as planned in OpenProject: the overall deadline,
 * each tracked stage with its due date, assignee and progress, a flag
 * when a stage is behind, and the signed-in teammate's own deadlines.
 * Renders nothing for reviews that are not linked.
 */
export default function ScheduleCard({
  projectId,
  userId,
  members,
}: {
  projectId: string;
  userId: string;
  members: ProjectMember[];
}) {
  const [link, setLink] = useState<OpLinkRow | null>(null);
  const [stages, setStages] = useState<OpStageRow[]>([]);
  const [pairs, setPairs] = useState<OpMemberRow[]>([]);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [l, s, p] = await Promise.all([
      supabase.from("openproject_links").select("*").eq("project_id", projectId).maybeSingle(),
      supabase.from("openproject_stages").select("*").eq("project_id", projectId),
      supabase.from("openproject_members").select("*").eq("project_id", projectId),
    ]);
    // Before migration 0031 these error out and the card stays hidden.
    setLink((l.data as OpLinkRow | null) ?? null);
    setStages(sortStages((s.data as OpStageRow[] | null) ?? []));
    setPairs((p.data as OpMemberRow[] | null) ?? []);
  }, [projectId]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const onSynced = () => load();
    window.addEventListener(OP_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(OP_SYNCED_EVENT, onSynced);
  }, [load]);

  if (!link) return null;

  const today = new Date().toISOString().slice(0, 10);
  const nameFor = (opId: number | null, fallback: string | null) => {
    if (opId === null) return null;
    const pair = pairs.find((p) => p.op_user_id === opId);
    const m = pair ? members.find((x) => x.user_id === pair.user_id) : undefined;
    if (m) return m.user_id === userId ? "you" : (m.profiles?.display_name ?? m.profiles?.email ?? fallback);
    return fallback;
  };
  const myOp = pairs.find((p) => p.user_id === userId)?.op_user_id ?? null;
  const mine = myOp === null ? [] : stages.filter((s) => s.assignee_op_id === myOp && (s.last_pct ?? 0) < 100 && s.due_date);
  const parentPct = stages.length
    ? Math.floor(stages.reduce((a, s) => a + (s.last_pct ?? 0), 0) / stages.length)
    : null;
  const parentFlag = scheduleFlag(parentPct ?? 0, link.parent_start, link.parent_due, today);

  return (
    <section className="mb-7 overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-100/70 px-5 py-2 dark:border-zinc-800 dark:bg-zinc-800/40">
        <h2 className="text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
          Schedule from OpenProject
        </h2>
        <a
          href={`${link.base_url}/work_packages/${link.parent_wp_id}`}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:hover:text-zinc-200"
        >
          #{link.parent_wp_id} {link.parent_subject ?? "SLR task"}
        </a>
      </div>
      <div className="flex flex-col gap-3 px-5 py-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {link.parent_due ? (
            <p className="font-serif text-[15.5px] text-zinc-800 dark:text-zinc-200">
              SLR deadline <b className="font-semibold">{shortDate(link.parent_due, today)}</b>{" "}
              <span className="text-sm text-zinc-500 dark:text-zinc-400">({relative(daysUntil(link.parent_due, today))})</span>
            </p>
          ) : (
            <p className="text-sm italic text-zinc-500 dark:text-zinc-400">
              No deadline set on the SLR task in OpenProject yet.
            </p>
          )}
          {parentPct !== null && (
            <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{parentPct}% overall</span>
          )}
          {FLAG_STYLE[parentFlag] && link.parent_due && (
            <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${FLAG_STYLE[parentFlag]!.cls}`}>
              {FLAG_STYLE[parentFlag]!.label}
            </span>
          )}
        </div>

        {mine.length > 0 && (
          <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-200">
            {mine.map((s) => {
              const d = daysUntil(s.due_date!, today);
              return (
                <p key={s.stage}>
                  Your {stageDef(s.stage)?.phrase ?? s.stage} {d < 0 ? "was" : "is"} due{" "}
                  <b>{shortDate(s.due_date!, today)}</b> ({relative(d)}).
                </p>
              );
            })}
          </div>
        )}

        {stages.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            No stages tracked yet. A project owner picks them in{" "}
            <Link href={`/projects/${projectId}/settings#integrations`} className="underline underline-offset-2">
              Project settings
            </Link>
            .
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
            {stages.map((s) => {
              const pct = s.last_pct ?? 0;
              const flag = scheduleFlag(pct, s.start_date, s.due_date, today);
              const who = nameFor(s.assignee_op_id, s.assignee_name);
              return (
                <div key={s.stage} className="grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-x-4 gap-y-0.5 py-2">
                  <span className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-50">
                    {stageDef(s.stage)?.label ?? s.stage}
                  </span>
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full ${flag === "overdue" ? "bg-red-500" : flag === "behind" ? "bg-amber-500" : "bg-teal-600"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="flex items-center gap-2 text-right text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                    {FLAG_STYLE[flag] && (
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${FLAG_STYLE[flag]!.cls}`}>
                        {FLAG_STYLE[flag]!.label}
                      </span>
                    )}
                    {s.due_date ? `due ${shortDate(s.due_date, today)}` : "no due date"}
                  </span>
                  <span className="col-span-3 text-xs text-zinc-500 dark:text-zinc-400">
                    {pct}%{s.last_summary ? ` · ${s.last_summary}` : ""}
                    {who ? ` · ${who}` : " · unassigned"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
