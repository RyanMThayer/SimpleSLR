"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { sortStages, type OpLinkRow, type OpMemberRow, type OpStageRow } from "@/lib/openproject/stages";
import type { ProjectMember } from "@/lib/types";
import { OP_SYNCED_EVENT } from "./OpenProjectAutoSync";
import ScheduleView from "./ScheduleView";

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

  return (
    <ScheduleView
      projectId={projectId}
      userId={userId}
      members={members}
      link={link}
      stages={stages}
      pairs={pairs}
      today={new Date().toISOString().slice(0, 10)}
    />
  );
}
