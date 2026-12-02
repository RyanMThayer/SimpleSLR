"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import FulltextAiWarning, { type WarnPaper } from "@/components/project/FulltextAiWarning";
import {
  CLEARANCE_LABEL,
  aiClearance,
  needsAck,
  type AiClearance,
} from "@/lib/openAccess";
import { checkOpenAccess } from "@/lib/openAccessClient";

type Row = {
  id: string;
  title: string;
  doi: string | null;
  fulltext_path: string | null;
  oa_is_oa: boolean | null;
  oa_status: string | null;
  oa_license: string | null;
  oa_url: string | null;
  oa_checked_at: string | null;
};

const ORDER: AiClearance[] = ["open_license", "open_copy", "free_to_read", "closed", "unknown"];

/**
 * Project settings card: open access status of the review's papers
 * (OpenAlex, by DOI), and an up-front review of every PDF that would
 * trigger the full text warning, so a reviewer can decide in one place
 * instead of paper by paper in the reading room.
 */
export default function OpenAccessCard({
  projectId,
  userId,
}: {
  projectId: string;
  userId: string;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [decided, setDecided] = useState<Map<string, "proceed" | "skip">>(new Map());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const all: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("records")
        .select("id, title, doi, fulltext_path, oa_is_oa, oa_status, oa_license, oa_url, oa_checked_at")
        .eq("project_id", projectId)
        .eq("status", "active")
        .order("id")
        .range(from, from + 999);
      if (error) {
        setErr(
          /oa_|column|schema cache/i.test(error.message)
            ? "Open access checks need supabase/migrations/0028_open_access.sql. Run it in the Supabase SQL Editor, then reload."
            : error.message
        );
        setRows([]);
        return;
      }
      all.push(...((data ?? []) as Row[]));
      if (!data || data.length < 1000) break;
    }
    // This reviewer's latest choice per paper.
    const mine = new Map<string, "proceed" | "skip">();
    const { data: acks } = await supabase
      .from("ai_fulltext_acks")
      .select("record_id, decision, created_at")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .order("created_at", { ascending: true });
    for (const a of (acks ?? []) as { record_id: string; decision: "proceed" | "skip" }[]) {
      mine.set(a.record_id, a.decision);
    }
    setRows(all);
    setDecided(mine);
  }, [projectId, userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c = new Map<AiClearance, { all: number; pdf: number }>();
    for (const r of rows ?? []) {
      const k = aiClearance(r);
      const v = c.get(k) ?? { all: 0, pdf: 0 };
      v.all += 1;
      if (r.fulltext_path) v.pdf += 1;
      c.set(k, v);
    }
    return c;
  }, [rows]);

  const unchecked = (rows ?? []).filter((r) => !r.oa_checked_at).length;

  const toReview: WarnPaper[] = useMemo(
    () =>
      (rows ?? [])
        .filter((r) => r.fulltext_path)
        .map((r) => ({ ...r, clearance: aiClearance(r) }))
        .filter((r) => needsAck(r.clearance) && decided.get(r.id) !== "proceed")
        .map((r) => ({
          id: r.id,
          title: r.title,
          doi: r.doi,
          clearance: r.clearance,
          oa_status: r.oa_status,
          oa_license: r.oa_license,
          oa_url: r.oa_url,
        })),
    [rows, decided]
  );

  async function check(refresh: boolean) {
    setBusy(true);
    setErr(null);
    setMsg("Checking open access status with OpenAlex...");
    try {
      const total = await checkOpenAccess(projectId, {
        refresh,
        onProgress: (n, left) =>
          setMsg(`Checked ${n} record(s)${left ? `, ${left} to go` : ""}...`),
      });
      setMsg(total > 0 ? `Checked ${total} record(s).` : null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setMsg(null);
    }
    await load();
    setBusy(false);
  }

  // The check is automatic: whenever this card finds records that have
  // not been looked up yet (new imports, snowballing, AI just turned
  // on), it checks them straight away. Once per mount, so a failure
  // (OpenAlex down, migration missing) does not loop.
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || rows === null || err) return;
    if (!rows.some((r) => !r.oa_checked_at)) return;
    autoRan.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void check(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, err]);

  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <h2 className="mb-1 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Open access and AI
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          Open access status is checked automatically for every paper, by
          DOI in OpenAlex (which uses Unpaywall&apos;s data), and cached. This
          check cannot be turned off: the AI pass never sends the full text
          of a paper whose publisher version is not openly licensed until a
          reviewer has looked at the warning and chosen to proceed. Titles
          and abstracts sent by the AI prescreen are not checked paper by
          paper, since indexing services already share them openly.
        </p>
      </div>

      {rows && rows.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs">
          {ORDER.filter((k) => counts.get(k)).map((k) => (
            <li
              key={k}
              className="rounded-full border border-zinc-200 px-2.5 py-1 text-zinc-700 dark:border-zinc-700 dark:text-zinc-200"
              title={k === "unknown" && unchecked ? `${unchecked} not checked yet` : undefined}
            >
              {CLEARANCE_LABEL[k]}: {counts.get(k)!.all}
              <span className="text-zinc-500 dark:text-zinc-400">
                {" "}({counts.get(k)!.pdf} with PDF)
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-zinc-600 dark:text-zinc-300">
          {rows === null
            ? "Loading..."
            : busy
              ? "Checking..."
              : unchecked > 0
                ? `${unchecked} record(s) not checked yet`
                : "All records checked"}
        </span>
        <button
          type="button"
          disabled={busy || !rows?.length}
          onClick={() => check(true)}
          className="text-sm text-zinc-600 underline underline-offset-2 disabled:opacity-50 dark:text-zinc-300"
        >
          Re-check all
        </button>
        {toReview.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setReviewOpen(true)}
            className="rounded-md border border-amber-400 px-3 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-700 dark:text-amber-200 dark:hover:bg-amber-950"
          >
            {(() => {
              const fresh = toReview.filter((p) => !decided.has(p.id)).length;
              return fresh > 0
                ? `Review ${fresh} PDF(s) before AI`
                : `Revisit ${toReview.length} skipped PDF(s)`;
            })()}
          </button>
        )}
      </div>
      {msg && <span className="text-sm text-emerald-600 dark:text-emerald-400">{msg}</span>}
      {err && <span className="text-sm text-red-600 dark:text-red-400">{err}</span>}

      <FulltextAiWarning
        open={reviewOpen}
        projectId={projectId}
        papers={toReview}
        onCancel={() => setReviewOpen(false)}
        onDone={(ids) => {
          setReviewOpen(false);
          setMsg(
            `Saved. ${ids.length} paper(s) cleared for the AI pass, ${toReview.length - ids.length} skipped.`
          );
          void load();
        }}
      />
    </div>
  );
}
