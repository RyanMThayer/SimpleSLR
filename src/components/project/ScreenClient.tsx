"use client";

import ZoteroPanel from "@/components/project/ZoteroPanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { kbd } from "@/lib/ui";
import { requiredFor, settledOutcome, outcomeOf } from "@/lib/outcomes";
import PrescreenPanel from "@/components/project/PrescreenPanel";
import { fetchResolutions, resKey } from "@/lib/resolutions";
import { chunk } from "@/lib/chunk";
import HighlightingCard from "@/components/project/HighlightingCard";
import InclusionCriteriaEditor from "@/components/project/protocol/InclusionCriteriaEditor";
import ExclusionReasonsEditor from "@/components/project/protocol/ExclusionReasonsEditor";
import { useProtocolRefresh } from "@/lib/protocolSync";
import { reasonKeyMap } from "@/lib/reasonKeys";
import { cleanQuote } from "@/lib/concepts";
import {
  fulltextPathFor,
  signedFulltextUrl,
  uploadFulltext,
} from "@/lib/fulltext";
import type {
  Decision,
  ExclusionReason,
  InclusionCode,
  Project,
  RecordRow,
  ScreeningResolution,
  Stage,
} from "@/lib/types";

const QUEUE_PAGE = 500;

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function Highlighted({
  text,
  include,
  exclude,
}: {
  text: string;
  include: string[];
  exclude: string[];
}) {
  const parts = useMemo(() => {
    const terms = [
      ...include.filter(Boolean).map((t) => ({ t, kind: "inc" as const })),
      ...exclude.filter(Boolean).map((t) => ({ t, kind: "exc" as const })),
    ];
    if (terms.length === 0) return [{ text, kind: null as null | "inc" | "exc" }];
    const pattern = new RegExp(
      `(${terms.map((x) => escapeRegExp(x.t)).join("|")})`,
      "gi"
    );
    const incSet = new Set(include.map((t) => t.toLowerCase()));
    return text.split(pattern).map((seg) => {
      const lower = seg.toLowerCase();
      const isTerm = terms.some((x) => x.t.toLowerCase() === lower);
      if (!isTerm) return { text: seg, kind: null as null | "inc" | "exc" };
      return {
        text: seg,
        kind: incSet.has(lower) ? ("inc" as const) : ("exc" as const),
      };
    });
  }, [text, include, exclude]);

  return (
    <>
      {parts.map((p, i) =>
        p.kind === null ? (
          <span key={i}>{p.text}</span>
        ) : (
          <mark
            key={i}
            className={
              p.kind === "inc"
                ? "rounded bg-emerald-200 px-0.5 text-emerald-950 dark:bg-emerald-800 dark:text-emerald-50"
                : "rounded bg-red-200 px-0.5 text-red-950 dark:bg-red-800 dark:text-red-50"
            }
          >
            {p.text}
          </mark>
        )
      )}
    </>
  );
}

export default function ScreenClient({
  project,
  userId,
  initialStage = "title_abstract",
}: {
  project: Project;
  userId: string;
  initialStage?: Stage;
}) {
  const [stage, setStage] = useState<Stage>(initialStage);
  const [queue, setQueue] = useState<RecordRow[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [reasons, setReasons] = useState<ExclusionReason[]>([]);
  const [mineTotal, setMineTotal] = useState(0);
  const [mineDone, setMineDone] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const undoStack = useRef<{ rec: RecordRow; at: number }[]>([]);
  // Review mode: walk through records already screened at this stage —
  // by anyone on the team, so a member who joins late can still go
  // through everything and add their own decisions.
  const [reviewing, setReviewing] = useState(false);
  // Filmstrip experiment: keep every record visible as a strip of
  // squares, decided on the left, undecided on the right. Off by
  // default; the preference sticks per browser.
  const [strip, setStrip] = useState(false);
  // My decided records (the strip's left side) and the AI prescreen's
  // removals, which stay visible for audit and one-step overrule.
  const [doneRows, setDoneRows] = useState<RecordRow[]>([]);
  const [aiRows, setAiRows] = useState<RecordRow[]>([]);
  // A decided or AI-removed record opened from the strip.
  const [inspectId, setInspectId] = useState<string | null>(null);
  // Post-queue collaboration: screening records assigned to teammates.
  const [helping, setHelping] = useState(false);
  const [othersRemaining, setOthersRemaining] = useState(0);
  const [myDecisions, setMyDecisions] = useState<
    Map<
      string,
      {
        decision: Decision;
        reason_id: string | null;
        inclusion_code_id: string | null;
      }
    >
  >(new Map());
  // record_id -> decided_by -> that member's decision at this stage.
  const [teamDecisions, setTeamDecisions] = useState<
    Map<
      string,
      Map<
        string,
        {
          decision: Decision;
          reason_id: string | null;
          inclusion_code_id: string | null;
        }
      >
    >
  >(new Map());
  // Active records with at least one decision at this stage (any
  // member); under independent screening, only REVEALED records count.
  const [teamScreened, setTeamScreened] = useState(0);
  // Conflict resolutions for the project, keyed stage:record_id.
  const [resolutions, setResolutions] = useState<
    Map<string, ScreeningResolution>
  >(new Map());
  const [resolveBusy, setResolveBusy] = useState(false);
  // Opinions this stage requires per record (1 = classic screening).
  const required = requiredFor(project, stage);
  const [memberNames, setMemberNames] = useState<Map<string, string>>(
    new Map()
  );
  // Inclusion codes (optional tags on include decisions)
  const [incCodes, setIncCodes] = useState<InclusionCode[]>([]);
  const [incCodesMissing, setIncCodesMissing] = useState(false);
  const [manageIncOpen, setManageIncOpen] = useState(false);
  const [newIncLabel, setNewIncLabel] = useState("");
  const [newIncKey, setNewIncKey] = useState("");
  const [editingIncId, setEditingIncId] = useState<string | null>(null);
  const [editingIncLabel, setEditingIncLabel] = useState("");
  const [editingIncKey, setEditingIncKey] = useState("");
  // Dialogs for reorganizing a used inclusion code
  const [incDelete, setIncDelete] = useState<{
    code: InclusionCode;
    affected: number;
  } | null>(null);
  const [incMigrateTarget, setIncMigrateTarget] = useState("");
  const [incEditConfirm, setIncEditConfirm] = useState<{
    code: InclusionCode;
    newLabel: string;
    newKey: string;
    affected: number;
  } | null>(null);

  // Full text PDF viewing and upload
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [showAbstract, setShowAbstract] = useState(false);
  // Pasting or fixing a record's abstract from the screening room
  const [pasteAbs, setPasteAbs] = useState("");
  const [pasteBusy, setPasteBusy] = useState(false);
  const [editingAbs, setEditingAbs] = useState(false);
  const [pdfExpanded, setPdfExpanded] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const pdfFrameRef = useRef<HTMLIFrameElement | null>(null);

  // The embedded PDF viewer grabs keyboard focus while it initializes,
  // which silently swallows the screening hotkeys until the user clicks
  // outside it. Right after each load, take focus back (checked a few
  // times because the viewer focuses asynchronously). A deliberate
  // click into the PDF later is still respected.
  function reclaimFocusFromPdf() {
    [0, 120, 400].forEach((ms) =>
      window.setTimeout(() => {
        if (document.activeElement === pdfFrameRef.current) {
          pdfFrameRef.current?.blur();
        }
      }, ms)
    );
  }

  // Highlight keywords, editable in the sidebar and applied live.
  const [kwInclude, setKwInclude] = useState<string[]>(
    project.include_keywords
  );
  const [kwExclude, setKwExclude] = useState<string[]>(
    project.exclude_keywords
  );
  // Owners manage the criteria; members screen against them.
  const [isOwner, setIsOwner] = useState(false);
  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data } = await supabase
        .from("project_members")
        .select("role")
        .eq("project_id", project.id)
        .eq("user_id", userId)
        .maybeSingle();
      setIsOwner(data?.role === "owner");
    })();
  }, [project.id, userId]);
  // Criteria panel
  const [criteriaOpen, setCriteriaOpen] = useState(true);

  // Reason management
  const [manageOpen, setManageOpen] = useState(false);

  // Exclusion reasons alone, after the reasons editor (here or in
  // Settings) changed them.
  const loadReasons = useCallback(async () => {
    const { data } = await createClient()
      .from("exclusion_reasons")
      .select("*")
      .eq("project_id", project.id)
      .order("position");
    if (data) setReasons(data as ExclusionReason[]);
  }, [project.id]);
  useProtocolRefresh(project.id, ["reasons"], loadReasons);

  const load = useCallback(async () => {
    const supabase = createClient();

    // The lookups below do not depend on each other, so they all start
    // at once; each is awaited where it is first needed.
    const reasonsP = supabase
      .from("exclusion_reasons")
      .select("*")
      .eq("project_id", project.id)
      .order("position");
    // Inclusion codes exist from migration 0012 onward; before that the
    // panel simply offers plain include.
    const codesP = supabase
      .from("inclusion_codes")
      .select("*")
      .eq("project_id", project.id)
      .order("position");
    // Member display names, for showing whose decision is whose in review.
    const membersP = supabase
      .from("project_members")
      .select("user_id, profiles(display_name, email)")
      .eq("project_id", project.id);
    // This stage's decisions from every member.
    type DecRow = {
      record_id: string;
      decision: string;
      reason_id: string | null;
      inclusion_code_id?: string | null;
      decided_by: string;
    };
    const fetchDecs = async (select: string) => {
      const rows: DecRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error: dErr } = await supabase
          .from("screening_decisions")
          .select(select)
          .eq("project_id", project.id)
          .eq("stage", stage)
          .range(from, from + 999);
        if (dErr) return { rows, error: dErr.message as string | null };
        rows.push(...((data ?? []) as unknown as DecRow[]));
        if (!data || data.length < 1000) break;
      }
      return { rows, error: null as string | null };
    };
    const decsP = fetchDecs(
      "record_id, decision, reason_id, inclusion_code_id, decided_by"
    );
    // Conflict resolutions (empty on projects before migration 0017).
    const resP = fetchResolutions(supabase, project.id);
    // Every active record's id and assignee: enough to count progress
    // and pools locally instead of asking the database each time.
    const activeP = (async () => {
      const rows: { id: string; assigned_to: string | null }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data } = await supabase
          .from("records")
          .select("id, assigned_to")
          .eq("project_id", project.id)
          .eq("status", "active")
          .order("created_at")
          .order("id")
          .range(from, from + 999);
        rows.push(...((data ?? []) as typeof rows));
        if (!data || data.length < 1000) break;
      }
      return rows;
    })();
    // The AI prescreen's removals stay visible in the screening room
    // (strip and review mode) for audit and one-step overrule; they
    // are not human work, so they never join the queue or the
    // personal progress totals.
    const aiRemovedP = (async () => {
      const out: RecordRow[] = [];
      if (stage !== "title_abstract") return out;
      for (let from = 0; ; from += 500) {
        const { data } = await supabase
          .from("records")
          .select("*")
          .eq("project_id", project.id)
          .eq("status", "prescreen_excluded")
          .order("created_at")
          .range(from, from + 499);
        out.push(...((data ?? []) as RecordRow[]));
        if (!data || data.length < 500) break;
      }
      return out;
    })();
    // Full text eligibility needs the title/abstract decisions.
    const taDecsP =
      stage === "full_text" && !reviewing
        ? (async () => {
            const rows: { record_id: string; decision: string }[] = [];
            for (let from = 0; ; from += 1000) {
              const { data, error: tErr } = await supabase
                .from("screening_decisions")
                .select("record_id, decision")
                .eq("project_id", project.id)
                .eq("stage", "title_abstract")
                .range(from, from + 999);
              if (tErr) return { rows, error: tErr.message };
              rows.push(...(data ?? []));
              if (!data || data.length < 1000) break;
            }
            return { rows, error: null as string | null };
          })()
        : null;

    const [{ data: reasonRows }, { data: codeRows, error: codeErr }] =
      await Promise.all([reasonsP, codesP]);
    setReasons((reasonRows ?? []) as ExclusionReason[]);
    setIncCodes(codeErr ? [] : ((codeRows ?? []) as InclusionCode[]));
    setIncCodesMissing(Boolean(codeErr?.message.includes("does not exist")));

    const { data: memberRows } = await membersP;
    const names = new Map<string, string>();
    (
      (memberRows ?? []) as unknown as {
        user_id: string;
        profiles:
          | { display_name: string | null; email: string | null }
          | { display_name: string | null; email: string | null }[]
          | null;
      }[]
    ).forEach((m) => {
      const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
      names.set(m.user_id, p?.display_name || p?.email || "Member");
    });
    setMemberNames(names);

    // Every member's decisions at this stage: my own filter the queue,
    // and the full team map powers review mode.
    type DecInfo = {
      decision: Decision;
      reason_id: string | null;
      inclusion_code_id: string | null;
    };
    const decided = new Set<string>();
    const myDecs = new Map<string, DecInfo>();
    const teamMap = new Map<string, Map<string, DecInfo>>();
    let decRes = await decsP;
    if (decRes.error && codeErr) {
      // Before migration 0012 there is no inclusion_code_id column.
      decRes = await fetchDecs("record_id, decision, reason_id, decided_by");
    }
    if (decRes.error) {
      setError(decRes.error);
      return;
    }
    {
      decRes.rows.forEach((d) => {
        const info: DecInfo = {
          decision: d.decision as Decision,
          reason_id: d.reason_id,
          inclusion_code_id: d.inclusion_code_id ?? null,
        };
        const perUser = teamMap.get(d.record_id) ?? new Map<string, DecInfo>();
        perUser.set(d.decided_by, info);
        teamMap.set(d.record_id, perUser);
        if (d.decided_by === userId) {
          decided.add(d.record_id);
          myDecs.set(d.record_id, info);
        }
      });
    }
    setMyDecisions(myDecs);
    setTeamDecisions(teamMap);

    const [resMap, activeRows] = await Promise.all([resP, activeP]);
    setResolutions(resMap);
    const req = requiredFor(project, stage);
    const activeIds = new Set(activeRows.map((r) => r.id));
    // Screened = active records with at least one decision from anyone;
    // under independent screening only REVEALED records (quota reached
    // or resolved) belong here, since blinded ones must stay unseen.
    const screenedIds = [...teamMap.keys()].filter(
      (id) =>
        activeIds.has(id) &&
        (req <= 1 ||
          (teamMap.get(id)?.size ?? 0) >= req ||
          resMap.has(resKey(stage, id)))
    );
    setTeamScreened(screenedIds.length);

    // My decided records power the strip's left side, fetched in
    // parallel chunks of 100 ids.
    const myIds = [...decided].filter((id) => activeIds.has(id));
    const [aiRemoved, mineChunks] = await Promise.all([
      aiRemovedP,
      Promise.all(
        chunk(myIds, 100).map((ids) =>
          supabase
            .from("records")
            .select("*")
            .eq("status", "active")
            .in("id", ids)
        )
      ),
    ]);
    setAiRows(aiRemoved);
    const mineRows = mineChunks.flatMap((r) => (r.data ?? []) as RecordRow[]);
    mineRows.sort((a, b) => a.created_at.localeCompare(b.created_at));
    setDoneRows(mineRows);
    setInspectId(null);

    if (reviewing) {
      // Walk everything the team has decided at this stage, oldest
      // first, so any record can be revisited: your own decisions can
      // be changed in place, and records screened by others before you
      // joined can be read and given your own decision.
      const revChunks = await Promise.all(
        chunk(screenedIds, 100).map((ids) =>
          supabase
            .from("records")
            .select("*")
            .eq("project_id", project.id)
            .eq("status", "active")
            .in("id", ids)
        )
      );
      const revs = revChunks.flatMap((r) => (r.data ?? []) as RecordRow[]);
      // AI-removed records belong in review too: reviewable, and a
      // decision key overrules the removal in one step.
      revs.push(...aiRemoved);
      revs.sort((a, b) => a.created_at.localeCompare(b.created_at));
      setMineTotal(revs.length);
      setMineDone(revs.length);
      setError(null);
      setQueue(revs);
      setIdx(0);
      return;
    }

    if (stage === "full_text") {
      // Eligible records: team level outcome "included" at title/abstract.
      const taByRecord = new Map<string, { decision: string }[]>();
      const taDecs = await taDecsP!;
      if (taDecs.error) {
        setError(taDecs.error);
        return;
      }
      taDecs.rows.forEach((d) => {
        const list = taByRecord.get(d.record_id) ?? [];
        list.push(d);
        taByRecord.set(d.record_id, list);
      });
      // Eligible once the title/abstract outcome is SETTLED as included
      // (quota reached with agreement, or a conflict resolved include).
      const taReq = requiredFor(project, "title_abstract");
      const includeIds = [...activeIds].filter(
        (id) =>
          settledOutcome(
            taByRecord.get(id) ?? [],
            resMap.get(resKey("title_abstract", id)),
            taReq
          ) === "included"
      );

      const recChunks = await Promise.all(
        chunk(includeIds, 100).map((ids) =>
          supabase
            .from("records")
            .select("*")
            .eq("status", "active")
            .in("id", ids)
        )
      );
      const recs = recChunks.flatMap((r) => (r.data ?? []) as RecordRow[]);
      // Records marked unretrievable leave the queue (they are reported
      // separately in the PRISMA diagram).
      const retrievable = recs.filter(
        (r) => r.retrieval_status !== "not_retrieved"
      );
      // Under independent screening a record leaves everyone's queue
      // once it has its quota of opinions; assignment pools are ignored
      // because coverage is governed by the quota, not by handout.
      const needsMe = (r: RecordRow) =>
        !decided.has(r.id) &&
        (req <= 1 ||
          ((teamMap.get(r.id)?.size ?? 0) < req &&
            !resMap.has(resKey(stage, r.id))));
      const mineAssigned =
        req > 1
          ? retrievable
          : retrievable.filter((r) => r.ft_assigned_to === userId);
      const mineRemaining = mineAssigned.filter(needsMe);
      const pool =
        req > 1
          ? retrievable
          : retrievable.filter((r) => r.ft_assigned_to === null);
      const poolRemaining = pool.filter(needsMe);
      const eligible = mineRemaining.length > 0 ? mineAssigned : pool;
      const remaining =
        mineRemaining.length > 0 ? mineRemaining : poolRemaining;
      // Progress reflects whichever set feeds the queue; once everything
      // is decided, fall back to my assigned totals so a finished stage
      // reads 100% instead of 0 / 0.
      if (remaining.length > 0 || mineAssigned.length === 0) {
        setMineTotal(eligible.length);
        setMineDone(eligible.length - remaining.length);
      } else {
        setMineTotal(mineAssigned.length);
        setMineDone(mineAssigned.length);
      }
      // Collaboration door: full text records assigned to teammates
      // that nobody has decided yet. Any member may take them over.
      const othersFt =
        req > 1
          ? []
          : retrievable.filter(
              (r) =>
                r.ft_assigned_to !== null &&
                r.ft_assigned_to !== userId &&
                !teamMap.has(r.id) &&
                !resMap.has(resKey(stage, r.id))
            );
      setOthersRemaining(othersFt.length);
      if (helping && othersFt.length > 0) {
        const doneOnOthers = retrievable.filter(
          (r) =>
            r.ft_assigned_to !== null &&
            r.ft_assigned_to !== userId &&
            decided.has(r.id)
        ).length;
        setMineTotal(doneOnOthers + othersFt.length);
        setMineDone(doneOnOthers);
        othersFt.sort((a, b) => a.created_at.localeCompare(b.created_at));
        setError(null);
        setQueue(othersFt);
        setIdx(0);
        return;
      }
      remaining.sort((a, b) => a.created_at.localeCompare(b.created_at));
      setError(null);
      setQueue(remaining);
      setIdx(0);
      return;
    }

    if (req > 1) {
      setOthersRemaining(0);
      // Independent screening: one shared pool. My queue is every
      // active record I have not decided that is still below its
      // opinion quota; workload self-balances across reviewers and
      // assignment pools do not apply.
      const recs: RecordRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error: rErr } = await supabase
          .from("records")
          .select("*")
          .eq("project_id", project.id)
          .eq("status", "active")
          .order("created_at")
          .range(from, from + 999);
        if (rErr) {
          setError(rErr.message);
          return;
        }
        recs.push(...((data ?? []) as RecordRow[]));
        if (!data || data.length < 1000) break;
      }
      const remaining = recs.filter(
        (r) =>
          !decided.has(r.id) &&
          (teamMap.get(r.id)?.size ?? 0) < req &&
          !resMap.has(resKey(stage, r.id))
      );
      // Personal progress: what I decided, over what has ever been
      // available to me (my decisions plus records still needing me).
      const myActive = [...decided].filter((id) => activeIds.has(id)).length;
      setMineTotal(myActive + remaining.length);
      setMineDone(myActive);
      setError(null);
      setQueue(remaining.slice(0, QUEUE_PAGE));
      setIdx(0);
      return;
    }

    // Collaboration door: records assigned to teammates that nobody
    // has decided yet. Any member may take them over from the empty
    // queue screen; assignment is a plan, coverage is the goal.
    // Counted from the id/assignee list already in hand; full rows are
    // fetched only for the records the queue will actually show.
    const othersIds = activeRows.filter(
      (r) => r.assigned_to !== null && r.assigned_to !== userId
    );
    const othersOpen = othersIds.filter(
      (r) => !teamMap.has(r.id) && !resMap.has(resKey(stage, r.id))
    );
    setOthersRemaining(othersOpen.length);
    const fetchRows = async (ids: string[]) => {
      const res = await Promise.all(
        chunk(ids, 100).map((part) =>
          supabase
            .from("records")
            .select("*")
            .eq("project_id", project.id)
            .eq("status", "active")
            .in("id", part)
        )
      );
      const err = res.find((r) => r.error)?.error;
      if (err) return { rows: [] as RecordRow[], error: err.message };
      const rows = res.flatMap((r) => (r.data ?? []) as RecordRow[]);
      rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
      return { rows, error: null as string | null };
    };
    if (helping && othersOpen.length > 0) {
      const doneOnOthers = othersIds.filter((r) => decided.has(r.id)).length;
      const { rows, error: oErr } = await fetchRows(
        othersOpen.slice(0, QUEUE_PAGE).map((r) => r.id)
      );
      if (oErr) {
        setError(oErr);
        return;
      }
      setMineTotal(doneOnOthers + othersOpen.length);
      setMineDone(doneOnOthers);
      setError(null);
      setQueue(rows);
      setIdx(0);
      return;
    }

    // Queue mode: my undecided assigned records if any remain, otherwise
    // the unassigned pool (this also surfaces fresh imports, such as
    // snowball records, before anyone redistributes).
    const assigned = activeRows.filter((r) => r.assigned_to === userId);
    const pool = activeRows.filter((r) => r.assigned_to === null);
    const assignedOpen = assigned.filter((r) => !decided.has(r.id));
    const poolOpen = pool.filter((r) => !decided.has(r.id));
    const useAssigned = assignedOpen.length > 0;

    // activeRows is in created_at order, so the first QUEUE_PAGE open
    // ids are the oldest undecided records.
    const { rows: remaining, error: rErr } = await fetchRows(
      (useAssigned ? assignedOpen : poolOpen)
        .slice(0, QUEUE_PAGE)
        .map((r) => r.id)
    );
    if (rErr) {
      setError(rErr);
      return;
    }

    if (useAssigned) {
      setMineTotal(assigned.length);
      setMineDone(assigned.length - assignedOpen.length);
    } else if (pool.length > 0 || assigned.length === 0) {
      setMineTotal(pool.length);
      setMineDone(pool.length - poolOpen.length);
    } else {
      // Everything assigned to me is decided and no pool remains:
      // a finished stage should read 100%, not 0 / 0.
      setMineTotal(assigned.length);
      setMineDone(assigned.length);
    }
    setError(null);
    setQueue(remaining);
    setIdx(0);
    // requiredFor reads two scalar columns off the project row; the row
    // itself is a stable server prop, so project.id stands in for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, userId, stage, reviewing, helping]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStrip(localStorage.getItem("simpleslr-screen-strip") === "1");
    } catch {
      // Storage unavailable; the strip just starts off.
    }
  }, []);
  function toggleStrip() {
    setStrip((on) => {
      try {
        localStorage.setItem("simpleslr-screen-strip", on ? "0" : "1");
      } catch {
        // Preference just does not stick.
      }
      return !on;
    });
  }

  // With the strip on and no undecided records left, the first strip
  // item opens automatically: the strip never sits above a blank page.
  useEffect(() => {
    if (!strip || reviewing) return;
    if (queue === null || queue.length > 0) return;
    if (inspectId) return;
    const first = aiRows[0] ?? doneRows[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (first) setInspectId(first.id);
  }, [strip, reviewing, queue, inspectId, aiRows, doneRows]);

  const inspected = inspectId
    ? (queue?.find((r) => r.id === inspectId) ??
      doneRows.find((r) => r.id === inspectId) ??
      aiRows.find((r) => r.id === inspectId) ??
      null)
    : null;
  const current =
    inspected ??
    (queue && queue.length > 0 ? queue[Math.min(idx, queue.length - 1)] : null);

  // With the strip on, navigation walks EVERY record in strip order
  // (AI removals, then my decided, then undecided), not just the
  // undecided queue.
  const stripList = useMemo(
    () =>
      strip && !reviewing && queue
        ? [...aiRows, ...doneRows, ...queue]
        : null,
    [strip, reviewing, queue, aiRows, doneRows]
  );
  const openStripItem = useCallback(
    (r: RecordRow) => {
      const qi = queue?.findIndex((x) => x.id === r.id) ?? -1;
      if (qi >= 0) {
        setInspectId(null);
        setIdx(qi);
      } else {
        setInspectId(r.id);
      }
    },
    [queue]
  );

  useEffect(() => {
    let cancelled = false;
    // Reset viewer state when the record or stage changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPdfUrl(null);

    setShowAbstract(false);
    setPasteAbs("");
    setEditingAbs(false);
    if (stage === "full_text" && current?.fulltext_path) {
      signedFulltextUrl(current.fulltext_path).then((res) => {
        if (cancelled) return;
        if (res.url) setPdfUrl(res.url);
        else if (res.error) setError(res.error);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [current?.id, current?.fulltext_path, stage]);

  async function onPdfPicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !current) return;
    setUploadBusy(true);
    const err = await uploadFulltext(project.id, current.id, file);
    setUploadBusy(false);
    if (err) {
      setError(err);
      return;
    }
    const path = fulltextPathFor(project.id, current.id);
    const id = current.id;
    setQueue(
      (q) =>
        q?.map((r) => (r.id === id ? { ...r, fulltext_path: path } : r)) ?? q
    );
  }

  const goNext = useCallback(() => {
    if (stripList && current && stripList.length > 1) {
      const i = stripList.findIndex((r) => r.id === current.id);
      openStripItem(stripList[(Math.max(0, i) + 1) % stripList.length]);
      return;
    }
    if (inspectId) {
      setInspectId(null);
      return;
    }
    if (!queue || queue.length < 2) return;
    setIdx((i) => (i + 1) % queue.length);
  }, [queue, inspectId, stripList, current, openStripItem]);

  const goPrev = useCallback(() => {
    if (stripList && current && stripList.length > 1) {
      const i = stripList.findIndex((r) => r.id === current.id);
      openStripItem(
        stripList[(Math.max(0, i) - 1 + stripList.length) % stripList.length]
      );
      return;
    }
    if (inspectId) {
      setInspectId(null);
      return;
    }
    if (!queue || queue.length < 2) return;
    setIdx((i) => (i - 1 + queue.length) % queue.length);
  }, [queue, inspectId, stripList, current, openStripItem]);

  const decide = useCallback(
    async (
      decision: Decision,
      reasonId: string | null = null,
      inclusionCodeId: string | null = null
    ) => {
      if (!current || !queue || saving) return;
      setSaving(true);
      const supabase = createClient();
      // At the full text stage PRISMA wants a reason for every exclusion.
      if (stage === "full_text" && decision === "exclude" && !reasonId) return;
      // Overruling the AI prescreen in one step: the record returns to
      // human screening AND carries this decision; the vote record in
      // the records table stays for the audit trail.
      const overrulingAi = current.status === "prescreen_excluded";
      if (overrulingAi) {
        const { error: restoreErr } = await supabase
          .from("records")
          .update({ status: "active" })
          .eq("id", current.id);
        if (restoreErr) {
          setSaving(false);
          setError(restoreErr.message);
          return;
        }
      }
      const codeId = decision === "include" ? inclusionCodeId : null;
      const row: Record<string, unknown> = {
        project_id: project.id,
        record_id: current.id,
        stage,
        decision,
        reason_id: reasonId,
        decided_by: userId,
      };
      // Written separately so projects that have not run migration 0012
      // yet keep working: retry without the column if it is unknown.
      let insErr = (
        await supabase
          .from("screening_decisions")
          .upsert({ ...row, inclusion_code_id: codeId }, { onConflict: "record_id,stage,decided_by" })
      ).error;
      if (insErr && insErr.message.includes("inclusion_code_id")) {
        insErr = (
          await supabase
            .from("screening_decisions")
            .upsert(row, { onConflict: "record_id,stage,decided_by" })
        ).error;
      }
      setSaving(false);
      if (insErr) {
        setError(insErr.message);
        return;
      }
      const savedInfo = {
        decision,
        reason_id: reasonId,
        inclusion_code_id: codeId,
      };
      setMyDecisions((m) => {
        const next = new Map(m);
        next.set(current.id, savedInfo);
        return next;
      });
      setTeamDecisions((m) => {
        const next = new Map(m);
        const perUser = new Map(next.get(current.id) ?? []);
        perUser.set(userId, savedInfo);
        next.set(current.id, perUser);
        return next;
      });
      const at = Math.min(idx, queue.length - 1);
      const byCreated = (a: RecordRow, b: RecordRow) =>
        a.created_at.localeCompare(b.created_at);
      // With the strip on, an in-place change or AI overrule advances
      // to the NEXT record in strip order (computed against the
      // pre-mutation arrays; the moved record keeps its position).
      const stripAll =
        strip && !reviewing ? [...aiRows, ...doneRows, ...queue] : null;
      const stripNext = (() => {
        if (!stripAll || stripAll.length < 2) return null;
        const i = stripAll.findIndex((r) => r.id === current.id);
        return i === -1 ? null : stripAll[(i + 1) % stripAll.length];
      })();
      const advanceAfterInspect = () => {
        if (stripNext) {
          const qi = queue.findIndex((x) => x.id === stripNext.id);
          if (qi >= 0) {
            setInspectId(null);
            setIdx(qi);
          } else {
            setInspectId(stripNext.id);
          }
        } else {
          setInspectId(null);
        }
      };
      if (overrulingAi) {
        const restored = { ...current, status: "active" } as RecordRow;
        setAiRows((rows) => rows.filter((r) => r.id !== restored.id));
        setDoneRows((rows) =>
          [...rows.filter((r) => r.id !== restored.id), restored].sort(
            byCreated
          )
        );
        if (reviewing) {
          setQueue(
            (q) => q?.map((r) => (r.id === restored.id ? restored : r)) ?? q
          );
          setIdx(queue.length > 1 ? (at + 1) % queue.length : 0);
          setInspectId(null);
          return;
        }
        advanceAfterInspect();
        return;
      }
      if (reviewing || inspectId) {
        // Revisiting: the decision is updated in place and the record
        // stays where it is.
        if (inspectId) {
          setDoneRows((rows) =>
            rows.some((r) => r.id === current.id)
              ? rows
              : [...rows, current].sort(byCreated)
          );
          advanceAfterInspect();
        } else {
          setIdx(queue.length > 1 ? (at + 1) % queue.length : 0);
        }
        return;
      }
      undoStack.current.push({ rec: current, at });
      setCanUndo(true);
      setDoneRows((rows) =>
        [...rows.filter((r) => r.id !== current.id), current].sort(byCreated)
      );
      const nq = [...queue.slice(0, at), ...queue.slice(at + 1)];
      setQueue(nq);
      setIdx(at >= nq.length ? 0 : at);
      setMineDone((d) => d + 1);
      // The queue loads in pages; when a page is exhausted, fetch the next.
      if (nq.length === 0) load();
    },
    [
      current,
      saving,
      project.id,
      userId,
      queue,
      idx,
      load,
      stage,
      reviewing,
      inspectId,
      strip,
      aiRows,
      doneRows,
    ]
  );

  // The team's final verdict on a revealed conflict; any member may
  // record it after discussion, and the row logs who and when.
  const resolveConflict = useCallback(
    async (decision: Decision, reasonId: string | null = null) => {
      if (!current || resolveBusy) return;
      if (stage === "full_text" && decision === "exclude" && !reasonId) {
        return;
      }
      setResolveBusy(true);
      const supabase = createClient();
      const { data, error: rErr } = await supabase
        .from("screening_resolutions")
        .upsert(
          {
            project_id: project.id,
            record_id: current.id,
            stage,
            decision,
            reason_id: reasonId,
            resolved_by: userId,
          },
          { onConflict: "record_id,stage" }
        )
        .select()
        .single();
      setResolveBusy(false);
      if (rErr) {
        setError(rErr.message);
        return;
      }
      setResolutions((m) => {
        const next = new Map(m);
        next.set(
          resKey(stage, current.id),
          data as unknown as ScreeningResolution
        );
        return next;
      });
    },
    [current, resolveBusy, project.id, stage, userId]
  );

  const markNoAccess = useCallback(async () => {
    if (!current || !queue || saving || stage !== "full_text") return;
    setSaving(true);
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("records")
      .update({ retrieval_status: "not_retrieved" })
      .eq("id", current.id);
    setSaving(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    const at = Math.min(idx, queue.length - 1);
    if (reviewing) {
      setIdx(queue.length > 1 ? (at + 1) % queue.length : 0);
      return;
    }
    const nq = [...queue.slice(0, at), ...queue.slice(at + 1)];
    setQueue(nq);
    setIdx(at >= nq.length ? 0 : at);
    setMineTotal((t) => Math.max(0, t - 1));
    if (nq.length === 0) load();
  }, [current, queue, saving, stage, idx, load, reviewing]);

  const undo = useCallback(async () => {
    if (reviewing) return;
    const last = undoStack.current.pop();
    if (!last) return;
    const supabase = createClient();
    const { error: delErr } = await supabase
      .from("screening_decisions")
      .delete()
      .eq("record_id", last.rec.id)
      .eq("stage", stage)
      .eq("decided_by", userId);
    if (delErr) {
      setError(delErr.message);
      return;
    }
    const arr = queue ? [...queue] : [];
    const pos = Math.min(last.at, arr.length);
    arr.splice(pos, 0, last.rec);
    setQueue(arr);
    setIdx(pos);
    setDoneRows((rows) => rows.filter((r) => r.id !== last.rec.id));
    setMineDone((d) => Math.max(0, d - 1));
    setCanUndo(undoStack.current.length > 0);
  }, [userId, queue, stage, reviewing]);

  async function saveAbstract() {
    if (!current || !pasteAbs.trim() || pasteBusy) return;
    setPasteBusy(true);
    const supabase = createClient();
    const text = cleanQuote(pasteAbs);
    const { error: upErr } = await supabase
      .from("records")
      .update({ abstract: text })
      .eq("id", current.id);
    setPasteBusy(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setQueue((q) =>
      q
        ? q.map((r) => (r.id === current.id ? { ...r, abstract: text } : r))
        : q
    );
    setPasteAbs("");
    setEditingAbs(false);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;
      if (incDelete || incEditConfirm) return; // a dialog is open
      // The shared criteria editors open their own dialogs.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      const k = e.key.toLowerCase();
      if (e.key === "ArrowRight") {
        goNext();
        e.preventDefault();
      } else if (e.key === "ArrowLeft") {
        goPrev();
        e.preventDefault();
      } else if (k === "i") {
        decide("include");
      } else if (k === "e" && stage !== "full_text") {
        decide("exclude");
      } else if (k === "n" && stage === "full_text") {
        markNoAccess();
      } else if (k === "u") {
        undo();
      } else if (/^[a-z0-9]$/.test(k)) {
        // Reason keys (free digits by order plus custom keys), then
        // inclusion code keys.
        const keys = reasonKeyMap(reasons);
        const reason = reasons.find((r) => keys.get(r.id) === k);
        if (reason) {
          decide("exclude", reason.id);
          e.preventDefault();
          return;
        }
        const code = incCodes.find((c) => c.hotkey === k);
        if (code) decide("include", null, code.id);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reasons, incCodes, decide, undo, goNext, goPrev, markNoAccess, incDelete, incEditConfirm, stage]);

  // ----- inclusion code management -----

  function validIncKey(raw: string, ignoreId: string | null): string | null {
    const k = raw.trim().toLowerCase();
    if (!/^[a-z]$/.test(k)) return null;
    if (["i", "e", "n", "u", "m"].includes(k)) return null;
    if (incCodes.some((c) => c.hotkey === k && c.id !== ignoreId)) return null;
    if (reasons.some((r) => r.hotkey === k)) return null;
    return k;
  }

  function suggestIncKey(): string {
    const used = new Set(incCodes.map((c) => c.hotkey));
    return (
      "abcdfghjklopqrstvwxyz".split("").find((k) => !used.has(k)) ?? ""
    );
  }

  async function addIncCode(e: React.FormEvent) {
    e.preventDefault();
    const label = newIncLabel.trim();
    if (!label) return;
    const hotkey = validIncKey(newIncKey, null) ?? suggestIncKey();
    const supabase = createClient();
    const position =
      incCodes.length > 0
        ? Math.max(...incCodes.map((c) => c.position)) + 1
        : 0;
    const { data, error: insErr } = await supabase
      .from("inclusion_codes")
      .insert({ project_id: project.id, label, hotkey, position })
      .select("*")
      .single();
    if (insErr) {
      setError(
        insErr.message.includes("does not exist")
          ? "Inclusion codes need migration 0012_inclusion_codes.sql; run it in the Supabase SQL Editor first."
          : insErr.message
      );
      return;
    }
    setIncCodes((cs) => [...cs, data as InclusionCode]);
    setNewIncLabel("");
    setNewIncKey("");
  }

  async function incImpact(codeId: string): Promise<number> {
    const supabase = createClient();
    const { count } = await supabase
      .from("screening_decisions")
      .select("id", { count: "exact", head: true })
      .eq("inclusion_code_id", codeId);
    return count ?? 0;
  }

  async function applyIncUpdate(
    c: InclusionCode,
    label: string,
    hotkey: string
  ): Promise<boolean> {
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("inclusion_codes")
      .update({ label, hotkey })
      .eq("id", c.id);
    if (upErr) {
      setError(upErr.message);
      return false;
    }
    setIncCodes((cs) =>
      cs.map((x) => (x.id === c.id ? { ...x, label, hotkey } : x))
    );
    return true;
  }

  async function saveIncEdit(c: InclusionCode) {
    const label = editingIncLabel.trim();
    if (!label) return;
    const hotkey = validIncKey(editingIncKey, c.id) ?? c.hotkey;
    // A pure hotkey change is cosmetic; only a label change can mean
    // the code itself changed and the tagged papers need rejudging.
    if (label !== c.label) {
      const affected = await incImpact(c.id);
      if (affected > 0) {
        setIncEditConfirm({ code: c, newLabel: label, newKey: hotkey, affected });
        return;
      }
    }
    if (await applyIncUpdate(c, label, hotkey)) setEditingIncId(null);
  }

  async function confirmIncEdit(reset: boolean) {
    if (!incEditConfirm) return;
    const { code, newLabel, newKey } = incEditConfirm;
    if (!(await applyIncUpdate(code, newLabel, newKey))) {
      setIncEditConfirm(null);
      return;
    }
    if (reset) {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc("resolve_inclusion_code", {
        p_code: code.id,
        p_action: "reset",
        p_target: null,
        p_delete: false,
      });
      if (rpcErr) {
        setError(
          rpcErr.message.includes("Could not find the function")
            ? "This action needs migration 0013_inclusion_code_moves.sql; run it in the Supabase SQL Editor first."
            : rpcErr.message
        );
        setIncEditConfirm(null);
        return;
      }
    }
    setIncEditConfirm(null);
    setEditingIncId(null);
    load();
  }

  async function deleteIncCode(c: InclusionCode) {
    const affected = await incImpact(c.id);
    if (affected === 0) {
      const ok = window.confirm(
        `Delete the inclusion code "${c.label}"? No decisions currently use it.`
      );
      if (!ok) return;
      const supabase = createClient();
      const { error: delErr } = await supabase
        .from("inclusion_codes")
        .delete()
        .eq("id", c.id);
      if (delErr) {
        setError(delErr.message);
        return;
      }
      setIncCodes((cs) => cs.filter((x) => x.id !== c.id));
      return;
    }
    setIncMigrateTarget("");
    setIncDelete({ code: c, affected });
  }

  async function resolveIncDelete(action: "keep" | "migrate" | "reset") {
    if (!incDelete) return;
    const supabase = createClient();
    if (action === "keep") {
      // The foreign key is on delete set null, so a plain delete keeps
      // every include decision and just clears the tag. Works even
      // before migration 0013.
      const { error: delErr } = await supabase
        .from("inclusion_codes")
        .delete()
        .eq("id", incDelete.code.id);
      if (delErr) {
        setError(delErr.message);
        setIncDelete(null);
        return;
      }
    } else {
      const { error: rpcErr } = await supabase.rpc("resolve_inclusion_code", {
        p_code: incDelete.code.id,
        p_action: action,
        p_target: action === "migrate" ? incMigrateTarget : null,
        p_delete: true,
      });
      if (rpcErr) {
        setError(
          rpcErr.message.includes("Could not find the function")
            ? "This action needs migration 0013_inclusion_code_moves.sql; run it in the Supabase SQL Editor first."
            : rpcErr.message
        );
        setIncDelete(null);
        return;
      }
    }
    setIncDelete(null);
    setIncMigrateTarget("");
    load();
  }

  const pct = mineTotal > 0 ? Math.round((mineDone / mineTotal) * 100) : 0;
  const rKeys = reasonKeyMap(reasons);

  const btn =
    "rounded-md px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50";
  const sideCard =
    "rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900";
  const keyChip =
    "flex h-6 min-w-6 shrink-0 items-center justify-center rounded bg-zinc-100 px-1 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300";
  const inputCls =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
  const keyInputCls =
    "h-8 w-12 shrink-0 rounded-lg border border-zinc-300 bg-white py-0 text-center text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";


  return (
    <main
      className={`mx-auto flex w-full flex-1 flex-col px-6 py-6 ${
        stage === "full_text" ? "max-w-[1700px]" : "max-w-6xl"
      }`}
    >
      <input
        type="file"
        accept="application/pdf,.pdf"
        ref={fileRef}
        className="hidden"
        onChange={onPdfPicked}
      />
      <div className="mb-4 flex gap-2">
        {(
          [
            ["title_abstract", "Title and abstract"],
            ["full_text", "Full text"],
          ] as [Stage, string][]
        ).map(([s, label]) => (
          <button
            key={s}
            onClick={() => {
              if (s !== stage) {
                setStage(s);
                setReviewing(false);
                setHelping(false);
                setInspectId(null);
                setQueue(null);
                undoStack.current = [];
                setCanUndo(false);
              }
            }}
            className={`rounded-md px-4 py-1.5 text-sm transition-colors ${
              stage === s
                ? "bg-teal-700 text-white dark:bg-teal-400 dark:text-teal-950"
                : "border border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            {label}
          </button>
        ))}
        <button
          onClick={toggleStrip}
          className={`rounded-md px-3 py-1.5 text-xs transition-colors ${
            strip
              ? "bg-teal-700 text-white dark:bg-teal-400 dark:text-teal-950"
              : "border border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
          }`}
          title="Keep every record visible as a strip of squares: your decisions on the left, undecided on the right, AI removals in violet. Click any square to open that record."
        >
          Strip view
        </button>
        {project.pilot_enabled === true && stage === "title_abstract" && (
          <Link
            href={`/projects/${project.id}/pilot`}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
            title="All reviewers screen the same sample independently to calibrate the criteria before full screening."
          >
            Pilot round
          </Link>
        )}
        {stage === "title_abstract" && !reviewing && (
          <div className="ml-auto">
            <PrescreenPanel
              project={project}
              onDone={() => {
                setQueue(null);
                load();
              }}
            />
          </div>
        )}
      </div>

      <div className="mb-4">
        <div className="mb-1 flex items-center justify-between text-sm tabular-nums text-zinc-600 dark:text-zinc-400">
          <span>
            {stage === "full_text" ? "Full text screening" : "Title and abstract screening"}
            {" · "}
            {reviewing ? (
              <>
                reviewing {queue?.length ?? 0} screened record(s){" · "}
                <button
                  onClick={() => {
                    setReviewing(false);
                    setQueue(null);
                  }}
                  className="underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  back to the queue
                </button>
              </>
            ) : (
              <>
                {mineDone} / {mineTotal} done ({pct}%)
                {helping && " · helping with teammates' records"}
                {teamScreened > 0 && (
                  <>
                    {" · "}
                    <button
                      onClick={() => {
                        setReviewing(true);
                        setQueue(null);
                      }}
                      className="underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-200"
                      title="Walk through every record the team has screened at this stage"
                    >
                      review screened ({teamScreened})
                    </button>
                  </>
                )}
              </>
            )}
          </span>
          <span className="hidden items-center gap-1.5 lg:inline-flex">
            <kbd className={kbd}>1–9</kbd> exclude
            <kbd className={kbd}>I</kbd> include
            {stage !== "full_text" ? (
              <>
                <kbd className={kbd}>E</kbd> exclude
              </>
            ) : (
              <>
                <kbd className={kbd}>N</kbd> no access
              </>
            )}
            <kbd className={kbd}>←</kbd>
            <kbd className={kbd}>→</kbd> skip
            {!reviewing && (
              <>
                <kbd className={kbd}>U</kbd> undo
              </>
            )}
            {queue && queue.length > 1 && (
              <span className="ml-1">
                viewing {Math.min(idx, queue.length - 1) + 1} of {queue.length}{" "}
                {reviewing ? "screened" : "undecided"}
              </span>
            )}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
          <div
            className="h-full rounded-full bg-teal-600 transition-all"
            style={{ width: `${reviewing ? 100 : pct}%` }}
          />
        </div>
        {reviewing && current && (
          <div className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {(() => {
              const fmt = (d: {
                decision: Decision;
                reason_id: string | null;
                inclusion_code_id: string | null;
              }) => {
                if (d.decision === "include") {
                  const code = d.inclusion_code_id
                    ? incCodes.find((c) => c.id === d.inclusion_code_id)
                    : null;
                  return (
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      Include
                      {code
                        ? `: ${code.hotkey.toUpperCase()} (${code.label})`
                        : ""}
                    </span>
                  );
                }
                const ri = d.reason_id
                  ? reasons.findIndex((r) => r.id === d.reason_id)
                  : -1;
                return (
                  <span className="font-medium text-red-600 dark:text-red-400">
                    Exclude
                    {ri >= 0 ? `: E${ri + 1} (${reasons[ri].label})` : ""}
                  </span>
                );
              };
              const mine = myDecisions.get(current.id);
              const perUser = teamDecisions.get(current.id) ?? new Map();
              const res = resolutions.get(resKey(stage, current.id));
              // Blinded records never show teammates' decisions; the
              // review queue only holds revealed records under
              // independent screening, but guard here regardless.
              const revealed =
                required <= 1 || perUser.size >= required || Boolean(res);
              const others = revealed
                ? [...perUser].filter(([uid]) => uid !== userId)
                : [];
              const teamConflict =
                revealed && outcomeOf([...perUser.values()]) === "conflict";
              return (
                <>
                  {!revealed && (
                    <p>
                      Independent screening: teammates&apos; decisions stay
                      hidden until this record has {required} opinions.
                    </p>
                  )}
                  {others.length > 0 && (
                    <p>
                      Team decisions:{" "}
                      {others.map(([uid, d], i) => (
                        <span key={uid}>
                          {i > 0 && " · "}
                          {memberNames.get(uid) ?? "Member"}: {fmt(d)}
                        </span>
                      ))}
                    </p>
                  )}
                  <p>
                    Your decision:{" "}
                    {mine ? (
                      fmt(mine)
                    ) : (
                      <span className="font-medium">none recorded</span>
                    )}
                    {teamConflict && !res && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                        conflict
                      </span>
                    )}
                    {" · "}
                    {mine
                      ? "press a key to change it, arrows to move on."
                      : "press a key to add yours, arrows to move on."}
                  </p>
                  {res && (
                    <p>
                      Team resolution: {fmt({ decision: res.decision, reason_id: res.reason_id, inclusion_code_id: res.inclusion_code_id })}{" "}
                      recorded by {memberNames.get(res.resolved_by) ?? "a member"}.
                    </p>
                  )}
                  {teamConflict && !res && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span>Settle it for the team after discussing:</span>
                      <button
                        onClick={() => resolveConflict("include")}
                        disabled={resolveBusy}
                        className="rounded-md bg-emerald-700 px-2.5 py-0.5 text-xs font-medium text-white disabled:opacity-50"
                      >
                        Resolve: include
                      </button>
                      {stage === "full_text" ? (
                        <select
                          value=""
                          disabled={resolveBusy}
                          onChange={(e) => {
                            if (e.target.value) {
                              resolveConflict("exclude", e.target.value);
                            }
                          }}
                          className="h-6 rounded-lg border border-zinc-300 bg-white px-1 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                        >
                          <option value="">Resolve: exclude (reason)...</option>
                          {reasons.map((r, i) => (
                            <option key={r.id} value={r.id}>
                              E{i + 1} {r.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <button
                          onClick={() => resolveConflict("exclude")}
                          disabled={resolveBusy}
                          className="rounded-md border border-red-400 px-2.5 py-0.5 text-xs font-medium text-red-700 disabled:opacity-50 dark:border-red-700 dark:text-red-300"
                        >
                          Resolve: exclude
                        </button>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {strip && queue && reviewing && (
        <div
          className="mb-4 flex flex-wrap content-start gap-[3px]"
          aria-label="Every screened record: violet was removed by the AI prescreen, green and red are your decisions, gray was decided by teammates only"
        >
          {queue.map((r, i) => {
            const mineD = myDecisions.get(r.id);
            const color =
              r.status === "prescreen_excluded"
                ? "bg-violet-500"
                : mineD
                  ? mineD.decision === "include"
                    ? "bg-emerald-600"
                    : "bg-red-600"
                  : "bg-zinc-300 dark:bg-zinc-600";
            return (
              <button
                key={r.id}
                title={`${r.title} — ${
                  r.status === "prescreen_excluded"
                    ? "removed by the AI prescreen"
                    : mineD
                      ? `your decision: ${mineD.decision}`
                      : "decided by teammates"
                }`}
                onClick={() => setIdx(i)}
                className={`h-2.5 w-2.5 rounded-[2px] ${color} transition-transform hover:scale-125 ${
                  i === Math.min(idx, queue.length - 1)
                    ? "ring-2 ring-teal-600 ring-offset-1 dark:ring-teal-400"
                    : ""
                }`}
              />
            );
          })}
        </div>
      )}

      {strip && !reviewing && queue && (
        <div
          className="mb-4 flex flex-wrap content-start gap-[3px]"
          aria-label="Every record at this stage: violet was removed by the AI prescreen, green and red are your decisions, gray is undecided"
        >
          {aiRows.map((r) => (
            <button
              key={r.id}
              title={`${r.title} — removed by the AI prescreen; click to inspect or overrule`}
              onClick={() => setInspectId(r.id)}
              className={`h-2.5 w-2.5 rounded-[2px] bg-violet-500 transition-transform hover:scale-125 ${
                current?.id === r.id
                  ? "ring-2 ring-teal-600 ring-offset-1 dark:ring-teal-400"
                  : ""
              }`}
            />
          ))}
          {doneRows.map((r) => (
            <button
              key={r.id}
              title={`${r.title} — your decision: ${
                myDecisions.get(r.id)?.decision ?? "recorded"
              }; click to revisit`}
              onClick={() => setInspectId(r.id)}
              className={`h-2.5 w-2.5 rounded-[2px] ${
                myDecisions.get(r.id)?.decision === "include"
                  ? "bg-emerald-600"
                  : "bg-red-600"
              } transition-transform hover:scale-125 ${
                current?.id === r.id
                  ? "ring-2 ring-teal-600 ring-offset-1 dark:ring-teal-400"
                  : ""
              }`}
            />
          ))}
          {queue.map((r, i) => (
            <button
              key={r.id}
              title={`${r.title} — undecided; click to screen it`}
              onClick={() => {
                setInspectId(null);
                setIdx(i);
              }}
              className={`h-2.5 w-2.5 rounded-[2px] bg-zinc-300 transition-transform hover:scale-125 dark:bg-zinc-600 ${
                !inspectId && i === Math.min(idx, queue.length - 1)
                  ? "ring-2 ring-teal-600 ring-offset-1 dark:ring-teal-400"
                  : ""
              }`}
            />
          ))}
        </div>
      )}

      {strip && !reviewing && queue && queue.length === 0 && !helping &&
        othersRemaining > 0 && (
          <p className="-mt-2 mb-4 text-sm text-zinc-600 dark:text-zinc-400">
            Teammates still have {othersRemaining} undecided record(s).{" "}
            <button
              onClick={() => {
                setHelping(true);
                setQueue(null);
              }}
              className="underline underline-offset-2 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              Screen them
            </button>
          </p>
        )}

      <div className="flex flex-1 flex-col gap-4 lg:flex-row">
        {/* ---------------- Record ---------------- */}
        <div className="flex min-w-0 flex-1 flex-col">
          {queue === null ? (
            <p className="text-zinc-600 dark:text-zinc-400">Loading your queue...</p>
          ) : current === null ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <h2 className="font-serif text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
                Queue empty. Nice work.
              </h2>
              <p className="max-w-md text-zinc-600 dark:text-zinc-400">
                {reviewing
                  ? "Nobody on the team has screened any records at this stage yet."
                  : stage === "full_text"
                    ? "No records are waiting for full text screening. Records arrive here once the team includes them at the title and abstract stage."
                    : "You have screened everything currently assigned to you. Import more records, ask the owner to distribute unassigned ones, or review the results in the records table."}
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {!reviewing && !helping && othersRemaining > 0 && (
                  <button
                    onClick={() => {
                      setHelping(true);
                      setQueue(null);
                    }}
                    className={`${btn} bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300`}
                    title="These records are assigned to teammates and still undecided; your decisions count for the team"
                  >
                    Screen teammates&apos; remaining records ({othersRemaining})
                  </button>
                )}
                {!reviewing && teamScreened > 0 && (
                  <button
                    onClick={() => {
                      setReviewing(true);
                      setQueue(null);
                    }}
                    className={`${btn} border border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800`}
                  >
                    Review screened records ({teamScreened})
                  </button>
                )}
                <Link
                  href={`/projects/${project.id}`}
                  className={`${btn} bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300`}
                >
                  Back to project
                </Link>
                <Link
                  href={`/projects/${project.id}/records`}
                  className={`${btn} border border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800`}
                >
                  Records table
                </Link>
              </div>
            </div>
          ) : (
            <>
              <article className="mb-4 flex flex-1 flex-col overflow-y-auto rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="mb-2 font-serif text-[22px] font-semibold leading-snug text-zinc-900 dark:text-zinc-50">
                  <Highlighted
                    text={current.title}
                    include={kwInclude}
                    exclude={kwExclude}
                  />
                </h2>
                <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
                  {[current.authors, current.year, current.venue, current.source_label]
                    .filter(Boolean)
                    .join(" · ")}
                  {current.doi && (
                    <>
                      {" · "}
                      <a
                        className="underline underline-offset-2"
                        href={`https://doi.org/${current.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        DOI
                      </a>
                    </>
                  )}
                  {current.url && (
                    <>
                      {" · "}
                      <a
                        className="underline underline-offset-2"
                        href={current.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Link
                      </a>
                    </>
                  )}
                  {stage === "full_text" && (
                    <>
                      {" · "}
                      <button
                        onClick={() => fileRef.current?.click()}
                        disabled={uploadBusy}
                        className="underline underline-offset-2 disabled:opacity-50"
                      >
                        {uploadBusy
                          ? "Uploading..."
                          : current.fulltext_path
                            ? "Replace PDF"
                            : "Upload PDF"}
                      </button>
                      {pdfUrl && current.abstract && (
                        <>
                          {" · "}
                          <button
                            onClick={() => setShowAbstract(!showAbstract)}
                            className="underline underline-offset-2"
                          >
                            {showAbstract ? "Hide abstract" : "Show abstract"}
                          </button>
                        </>
                      )}
                      {pdfUrl && (
                        <>
                          {" · "}
                          <button
                            onClick={() =>
                              window.open(pdfUrl, "_blank", "noopener")
                            }
                            className="underline underline-offset-2"
                          >
                            Open in tab
                          </button>
                          {" · "}
                          <button
                            onClick={() => setPdfExpanded(!pdfExpanded)}
                            className="underline underline-offset-2"
                          >
                            {pdfExpanded ? "Exit wide view" : "Wide view"}
                          </button>
                        </>
                      )}
                    </>
                  )}
                </p>
                {current.status === "prescreen_excluded" && (
                  <p className="mb-3 rounded-md border border-violet-300 bg-violet-50 px-3 py-2 text-sm text-violet-800 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200">
                    Removed by the AI prescreen. Press a decision key (or
                    use the sidebar) to overrule: the record returns to
                    human screening with your decision recorded. The full
                    vote record stays in the records table.
                  </p>
                )}
                {Boolean(inspectId) &&
                  current.status !== "prescreen_excluded" &&
                  myDecisions.has(current.id) && (
                    <p className="mb-3 text-sm text-zinc-500 dark:text-zinc-400">
                      Your decision:{" "}
                      <span
                        className={
                          myDecisions.get(current.id)?.decision === "include"
                            ? "font-medium text-emerald-600 dark:text-emerald-400"
                            : "font-medium text-red-600 dark:text-red-400"
                        }
                      >
                        {myDecisions.get(current.id)?.decision}
                      </span>
                      {" · "}press a key to change it, or → to return to the
                      queue.
                    </p>
                  )}
                {(stage !== "full_text" || !pdfUrl || showAbstract) &&
                  (editingAbs ? (
                    <div className="mt-1 flex max-w-3xl flex-col gap-2">
                      <textarea
                        value={pasteAbs}
                        onChange={(e) => setPasteAbs(e.target.value)}
                        rows={6}
                        autoFocus
                        className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={saveAbstract}
                          disabled={pasteBusy || !pasteAbs.trim()}
                          className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          {pasteBusy ? "Saving..." : "Save abstract"}
                        </button>
                        <button
                          onClick={() => {
                            setEditingAbs(false);
                            setPasteAbs("");
                          }}
                          className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : current.abstract ? (
                    <div>
                      <p className="whitespace-pre-line text-[15px] leading-7 text-zinc-800 dark:text-zinc-200">
                        <Highlighted
                          text={current.abstract}
                          include={kwInclude}
                          exclude={kwExclude}
                        />
                      </p>
                      <button
                        onClick={() => {
                          setEditingAbs(true);
                          setPasteAbs(current.abstract ?? "");
                        }}
                        className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-300"
                        title="Fix an imported abstract that is wrong or garbled"
                      >
                        Edit abstract
                      </button>
                    </div>
                  ) : (
                    <div>
                      <p className="italic text-zinc-500 dark:text-zinc-500">
                        No abstract in the export for this record.
                      </p>
                      <div className="mt-2 flex max-w-2xl flex-col gap-2">
                        <textarea
                          value={pasteAbs}
                          onChange={(e) => setPasteAbs(e.target.value)}
                          placeholder="Found it elsewhere? Paste the abstract here and it stays with the record."
                          rows={3}
                          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                        />
                        {pasteAbs.trim() && (
                          <button
                            onClick={saveAbstract}
                            disabled={pasteBusy}
                            className="self-start rounded-md border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            {pasteBusy ? "Saving..." : "Save abstract"}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                <ZoteroPanel projectId={project.id} recordId={current.id} />
                {stage === "full_text" &&
                  (pdfUrl ? (
                    <iframe
                      ref={pdfFrameRef}
                      onLoad={reclaimFocusFromPdf}
                      src={`${pdfUrl}#view=FitH&navpanes=0`}
                      title="Full text PDF"
                      className="mt-3 h-[78vh] w-full rounded-lg border border-zinc-200 dark:border-zinc-700"
                    />
                  ) : current.fulltext_path ? (
                    <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">Loading PDF...</p>
                  ) : (
                    <p className="mt-3 rounded-lg border border-dashed border-zinc-300 p-3 text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                      No PDF uploaded for this record yet. Use the DOI or Link
                      above to retrieve it, then click Upload PDF to read it
                      here (and later in the concept matrix). If it cannot be
                      accessed at all, press N.
                    </p>
                  ))}
              </article>

              {/* Only the neutral actions live under the record; every
                  exclude control is a sidebar row, so the reason list
                  and the buttons are one thing, never two copies. */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 pb-2">
                <button
                  onClick={() => decide("include")}
                  disabled={saving}
                  className={`${btn} bg-emerald-700 text-white hover:bg-emerald-600`}
                >
                  Include (I)
                </button>
                <button
                  onClick={goNext}
                  disabled={saving || (queue?.length ?? 0) < 2}
                  className={`${btn} border border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800`}
                  title="Leave undecided and look at the next record; it stays in the queue"
                >
                  Skip (→)
                </button>
                <button
                  onClick={undo}
                  disabled={!canUndo}
                  className={`${btn} border border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800`}
                >
                  Undo (U)
                </button>
              </div>
            </>
          )}
        </div>

        {/* ---------------- Sidebar ---------------- */}
        <aside
          className={`flex w-full shrink-0 flex-col gap-4 lg:w-80 ${
            stage === "full_text" && pdfExpanded && pdfUrl ? "hidden" : ""
          }`}
        >
          <div className={sideCard}>
            <button
              onClick={() => setCriteriaOpen(!criteriaOpen)}
              className="flex w-full items-center justify-between text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400"
            >
              Criteria
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {criteriaOpen ? "hide" : "show"}
              </span>
            </button>
            {criteriaOpen && (
              <div className="mt-2 flex flex-col gap-2 text-sm">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-600">
                    Include when
                  </p>
                  <InclusionCriteriaEditor
                    projectId={project.id}
                    initial={project.inclusion_criteria}
                    canEdit={isOwner}
                    onRecordsRestored={load}
                    emptyText={
                      reasons.length > 0
                        ? "No inclusion criteria written down yet."
                        : "No criteria written down yet. Doing that before screening keeps the whole team calibrated."
                    }
                  />
                </div>
                {reasons.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-red-600">
                      Exclude when
                    </p>
                    <ul className="text-zinc-700 dark:text-zinc-300">
                      {reasons.map((rr, i) => (
                        <li key={rr.id}>
                          E{i + 1}: {rr.label}
                        </li>
                      ))}
                    </ul>
                    {isOwner && (
                      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        Edit these under manage, next to the exclude buttons.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <HighlightingCard
            project={project}
            canEdit={isOwner}
            onSaved={(inc, exc) => {
              setKwInclude(inc);
              setKwExclude(exc);
            }}
          />

          <div className={sideCard}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                Exclude with reason
              </h3>
              {isOwner && (<button
                onClick={() => setManageOpen(!manageOpen)}
                className="text-xs text-zinc-500 dark:text-zinc-400 underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-300"
              >
                {manageOpen ? "done" : "manage"}
              </button>)}
            </div>

            {manageOpen ? (
              <ExclusionReasonsEditor
                projectId={project.id}
                reasons={reasons}
                inclusionKeys={incCodes.map((c) => c.hotkey).filter(Boolean)}
                onChanged={loadReasons}
                onRecordsRestored={load}
              />
            ) : (
              <>
                {reasons.length === 0 && (
                  <p className="mb-2 text-sm italic text-zinc-500 dark:text-zinc-400">
                    No exclusion reasons yet. Add some to exclude with one
                    keypress.
                  </p>
                )}
                <div className="flex flex-col gap-1">
                  {reasons.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => decide("exclude", r.id)}
                      disabled={saving || !current}
                      className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-zinc-800 transition-colors hover:bg-red-50 disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-red-950"
                    >
                      <span
                        className={keyChip}
                        title={
                          rKeys.get(r.id)
                            ? undefined
                            : "No free key; assign one via manage"
                        }
                      >
                        {(rKeys.get(r.id) || "·").toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">{r.label}</span>
                    </button>
                  ))}
                </div>
                {reasons.some((r) => !rKeys.get(r.id)) && (
                  <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                    Reasons marked · have no key left: the free digits ran out.
                    Give them any free letter (or digit) via manage.
                  </p>
                )}
              </>
            )}

            <div className="mt-1 border-t border-zinc-100 pt-1 dark:border-zinc-800">
              {stage !== "full_text" ? (
                <button
                  onClick={() => decide("exclude")}
                  disabled={saving || !current}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-zinc-600 transition-colors hover:bg-red-50 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-red-950"
                >
                  <span className={keyChip}>E</span>
                  <span className="min-w-0 flex-1">Exclude, no reason</span>
                </button>
              ) : (
                <button
                  onClick={markNoAccess}
                  disabled={saving || !current}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  title="Full text could not be accessed; reported as 'not retrieved' in the PRISMA diagram"
                >
                  <span className={keyChip}>N</span>
                  <span className="min-w-0 flex-1">No access, not retrievable</span>
                </button>
              )}
            </div>
          </div>

          <div className={sideCard}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                Include
              </h3>
              <button
                onClick={() => setManageIncOpen(!manageIncOpen)}
                className="text-xs text-zinc-500 dark:text-zinc-400 underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-300"
              >
                {manageIncOpen ? "done" : "manage"}
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <button
                onClick={() => decide("include")}
                disabled={saving || !current}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-zinc-800 transition-colors hover:bg-emerald-50 disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-emerald-950"
              >
                <span className={keyChip}>I</span>
                <span className="min-w-0 flex-1">Include</span>
              </button>
              {incCodes.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  {editingIncId === c.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveIncEdit(c);
                      }}
                      className="flex flex-1 items-center gap-2"
                    >
                      <input
                        className={keyInputCls}
                        value={editingIncKey}
                        onChange={(e) => setEditingIncKey(e.target.value)}
                        maxLength={1}
                        title="Hotkey: one letter, not I/E/N/U or a digit"
                      />
                      <input
                        className={`${inputCls} h-8 min-w-0 flex-1 py-0`}
                        value={editingIncLabel}
                        onChange={(e) => setEditingIncLabel(e.target.value)}
                        autoFocus
                      />
                      <button type="submit" className="text-xs underline underline-offset-2">
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingIncId(null)}
                        className="text-xs text-zinc-500 dark:text-zinc-400 underline underline-offset-2"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        onClick={() => decide("include", null, c.id)}
                        disabled={saving || !current}
                        className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-zinc-800 transition-colors hover:bg-emerald-50 disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-emerald-950"
                      >
                        <span className={keyChip}>
                          {c.hotkey ? c.hotkey.toUpperCase() : "·"}
                        </span>
                        <span className="min-w-0 flex-1">{c.label}</span>
                      </button>
                      {manageIncOpen && (
                        <span className="flex shrink-0 gap-2">
                          <button
                            onClick={() => {
                              setEditingIncId(c.id);
                              setEditingIncLabel(c.label);
                              setEditingIncKey(c.hotkey);
                            }}
                            className="text-xs text-zinc-500 dark:text-zinc-400 underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-300"
                          >
                            edit
                          </button>
                          <button
                            onClick={() => deleteIncCode(c)}
                            className="text-xs text-zinc-500 dark:text-zinc-400 underline underline-offset-2 hover:text-red-600"
                          >
                            delete
                          </button>
                        </span>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>

            {manageIncOpen && (
              <form onSubmit={addIncCode} className="mt-2 flex gap-2">
                <input
                  className={keyInputCls}
                  placeholder={suggestIncKey().toUpperCase()}
                  value={newIncKey}
                  onChange={(e) => setNewIncKey(e.target.value)}
                  maxLength={1}
                  title="Hotkey: one letter, not I/E/N/U or a digit; blank picks the next free one"
                />
                <input
                  className={`${inputCls} h-8 min-w-0 flex-1 py-0`}
                  placeholder="New inclusion code"
                  value={newIncLabel}
                  onChange={(e) => setNewIncLabel(e.target.value)}
                />
                <button
                  type="submit"
                  className="rounded-md border border-zinc-300 px-3 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Add
                </button>
              </form>
            )}
            {manageIncOpen && (
              <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                Codes tag an include decision (I stays plain include).
                Hotkeys are single letters; digits and I/E/N/U are taken.
                Deleting a used code asks where its papers go: stay
                included, move to another code, or back to the queue.
              </p>
            )}
            {incCodesMissing && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                Inclusion codes need migration 0012_inclusion_codes.sql; run
                it in the Supabase SQL Editor.
              </p>
            )}
          </div>

          <div className={`${sideCard} text-xs text-zinc-600 dark:text-zinc-400`}>
            <p className="mb-1 font-semibold text-zinc-700 dark:text-zinc-300">
              Other keys
            </p>
            <p>
              I include · E exclude without reason · ← → skip through
              undecided · U undo
            </p>
          </div>
        </aside>
      </div>

      {/* ------------- Inclusion code delete dialog ------------- */}
      {incDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900">
            <h3 className="mb-2 font-semibold text-zinc-900 dark:text-zinc-50">
              Delete &quot;{incDelete.code.label}&quot;
            </h3>
            <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
              {incDelete.affected} include decision(s) across the team carry
              this code. Where should those papers go?
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => resolveIncDelete("keep")}
                className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-zinc-50 hover:bg-teal-800 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
              >
                Keep them included, just drop the code
              </button>
              <div className="flex gap-2">
                <select
                  value={incMigrateTarget}
                  onChange={(e) => setIncMigrateTarget(e.target.value)}
                  className={`${inputCls} h-10 min-w-0 flex-1 py-0`}
                >
                  <option value="">Move them to another code...</option>
                  {incCodes
                    .filter((x) => x.id !== incDelete.code.id)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.hotkey.toUpperCase()}: {x.label}
                      </option>
                    ))}
                </select>
                <button
                  onClick={() => resolveIncDelete("migrate")}
                  disabled={!incMigrateTarget}
                  className="rounded-md border border-zinc-300 px-4 text-sm text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Move
                </button>
              </div>
              <button
                onClick={() => resolveIncDelete("reset")}
                className="rounded-md border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
              >
                Unmark them: decisions removed, back to the screening queue
              </button>
              <button
                onClick={() => {
                  setIncDelete(null);
                  setIncMigrateTarget("");
                }}
                className="rounded-md px-4 py-2 text-sm text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Inclusion code edit impact dialog ---------- */}
      {incEditConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900">
            <h3 className="mb-2 font-semibold text-zinc-900 dark:text-zinc-50">
              This code has already been used
            </h3>
            <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
              {incEditConfirm.affected} include decision(s) across the team
              carry this code. If the edit is a small fix (typo, wording),
              keep them tagged. If the code&apos;s meaning changed, the
              affected papers should return to the screening queue and be
              judged again.
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => confirmIncEdit(false)}
                className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-zinc-50 hover:bg-teal-800 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
              >
                Keep the decisions (small fix)
              </button>
              <button
                onClick={() => confirmIncEdit(true)}
                className="rounded-md border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
              >
                Reset them: back to the screening queue
              </button>
              <button
                onClick={() => setIncEditConfirm(null)}
                className="rounded-md px-4 py-2 text-sm text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}
