"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { btnSecondarySm } from "@/lib/ui";
import { MAX_ROUNDS, snowballRuleOf, type SnowballRule, type SnowballRuleKind } from "@/lib/snowballRule";
import type { Project } from "@/lib/types";
import { citeNarrative, refById } from "@/lib/references";
import { resyncOpenProject } from "@/components/project/OpenProjectAutoSync";

const RULE_HELP: Record<SnowballRuleKind, string> = {
  fixed: "Search a set number of rounds. 1 round means only the original included studies are snowballed.",
  saturation:
    `${citeNarrative(refById("wohlin2014"))}: papers included from each round become new seeds, and snowballing ends when a round adds no new included papers.`,
  manual: "No automatic end: the team marks snowballing done when it decides to stop.",
};

/**
 * One-line stopping rule control. Owners pick the rule; everyone sees
 * it, the measured progress against it, and (manual rule) a Mark done
 * button any member can use.
 */
export default function SnowballRuleBar({
  project,
  userId,
  progress,
  onChange,
}: {
  project: Project;
  userId: string;
  /** Progress against the rule; omitted where only the setting is shown. */
  progress?: { pct: number; summary: string } | null;
  onChange?: (rule: SnowballRule) => void;
}) {
  const [rule, setRule] = useState<SnowballRule>(() => snowballRuleOf(project));
  const [isOwner, setIsOwner] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await createClient()
        .from("project_members")
        .select("role")
        .eq("project_id", project.id)
        .eq("user_id", userId)
        .maybeSingle();
      setIsOwner(data?.role === "owner");
    })();
  }, [project.id, userId]);

  async function save(next: SnowballRule) {
    const prev = rule;
    setRule(next);
    setSaving(true);
    setError(null);
    const { error: e } = await createClient()
      .from("projects")
      .update({ snowball_rule: next.kind, snowball_rounds: next.rounds })
      .eq("id", project.id);
    setSaving(false);
    if (e) {
      setRule(prev);
      setError("Could not save the stopping rule.");
      return;
    }
    resyncOpenProject(project.id);
    onChange?.(next);
  }

  async function markDone(done: boolean) {
    setSaving(true);
    setError(null);
    const { error: e } = await createClient().rpc("snowball_set_done", { p_project: project.id, p_done: done });
    setSaving(false);
    if (e) {
      setError("Could not update snowballing.");
      return;
    }
    resyncOpenProject(project.id);
    const next = { ...rule, doneAt: done ? new Date().toISOString() : null };
    setRule(next);
    onChange?.(next);
  }

  const select =
    "rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-800 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200";

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="snowball-rule" className="font-medium text-zinc-700 dark:text-zinc-300">
          Stopping rule
        </label>
        <select
          id="snowball-rule"
          value={rule.kind}
          disabled={!isOwner || saving}
          title={isOwner ? RULE_HELP[rule.kind] : "Only a project owner can change the stopping rule"}
          onChange={(e) => save({ ...rule, kind: e.target.value as SnowballRuleKind })}
          className={select}
        >
          <option value="fixed">Fixed rounds</option>
          <option value="saturation">Until saturation</option>
          <option value="manual">Team decides</option>
        </select>
        {rule.kind === "fixed" && (
          <select
            aria-label="Rounds"
            value={rule.rounds}
            disabled={!isOwner || saving}
            onChange={(e) => save({ ...rule, rounds: Number(e.target.value) })}
            className={select}
          >
            {Array.from({ length: MAX_ROUNDS }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "1 round" : `${n} rounds`}
              </option>
            ))}
          </select>
        )}
        {progress && (
          <span className="text-zinc-600 dark:text-zinc-400">
            <span className="font-medium text-zinc-800 dark:text-zinc-200">{progress.pct}%</span> · {progress.summary}
          </span>
        )}
        {progress && rule.kind === "manual" && (
          <button
            onClick={() => markDone(rule.doneAt === null)}
            disabled={saving}
            className={`${btnSecondarySm} ml-auto`}
          >
            {rule.doneAt === null ? "Mark done" : "Reopen"}
          </button>
        )}
      </div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{RULE_HELP[rule.kind]}</p>
      {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
    </div>
  );
}
