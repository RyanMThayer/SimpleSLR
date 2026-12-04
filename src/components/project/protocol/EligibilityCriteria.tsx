"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useProtocolRefresh } from "@/lib/protocolSync";
import InclusionCriteriaEditor from "@/components/project/protocol/InclusionCriteriaEditor";
import ExclusionReasonsEditor from "@/components/project/protocol/ExclusionReasonsEditor";
import type { ExclusionReason } from "@/lib/types";

/**
 * Inclusion and exclusion criteria for Settings > Review protocol,
 * built from the same two editors the screening room uses. The
 * exclusion criteria are the exclusion reasons (E1, E2, ...), so
 * changing one here changes the screening room's exclude buttons.
 */
export default function EligibilityCriteria({
  projectId,
  initialInclusion,
  isOwner,
}: {
  projectId: string;
  initialInclusion: string | null;
  isOwner: boolean;
}) {
  const [reasons, setReasons] = useState<ExclusionReason[] | null>(null);
  const [inclusionKeys, setInclusionKeys] = useState<string[]>([]);

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("exclusion_reasons")
      .select("*")
      .eq("project_id", projectId)
      .order("position");
    setReasons((data ?? []) as ExclusionReason[]);
    // Inclusion codes exist from migration 0012 onward.
    const { data: codes } = await supabase
      .from("inclusion_codes")
      .select("hotkey")
      .eq("project_id", projectId);
    setInclusionKeys(
      ((codes ?? []) as { hotkey: string | null }[])
        .map((c) => c.hotkey ?? "")
        .filter(Boolean)
    );
  }, [projectId]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  useProtocolRefresh(projectId, ["reasons"], load);

  const sub =
    "text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400";

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <p className={sub}>Include when</p>
        <InclusionCriteriaEditor
          projectId={projectId}
          initial={initialInclusion}
          canEdit={isOwner}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <p className={sub}>Exclude when</p>
        {reasons === null ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>
        ) : isOwner ? (
          <ExclusionReasonsEditor
            projectId={projectId}
            reasons={reasons}
            inclusionKeys={inclusionKeys}
            onChanged={load}
          />
        ) : reasons.length > 0 ? (
          <ul className="text-sm text-zinc-700 dark:text-zinc-300">
            {reasons.map((r, i) => (
              <li key={r.id}>
                E{i + 1}: {r.label}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm italic text-zinc-500 dark:text-zinc-400">
            No exclusion criteria yet.
          </p>
        )}
      </div>
    </div>
  );
}
