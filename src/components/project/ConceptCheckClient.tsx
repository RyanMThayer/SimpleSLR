"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import MethodSources, { Cite } from "@/components/MethodSources";
import StageTabs from "@/components/project/StageTabs";
import { createClient } from "@/lib/supabase/client";
import { signedFulltextUrl } from "@/lib/fulltext";
import { treeOrder } from "@/lib/concepts";
import { citeParenthetical, refById } from "@/lib/references";
import { loadSynthesisPapers } from "@/lib/synthesisPapers";
import {
  checkMethodsSentence,
  checkStats,
  kappaLabel,
  type CheckCode,
  type CheckDone,
  type CheckRound,
  type CheckStats,
  type CodebookEntry,
} from "@/lib/conceptCheck";
import {
  badgeConflict,
  btnPrimary,
  btnSecondarySm,
  card,
  chipActive,
  headingSerif,
  noAutofill,
  thLabel,
} from "@/lib/ui";
import type { Concept, Profile, Project } from "@/lib/types";

type CheckPaper = {
  round_id: string;
  record_id: string;
  position: number;
  records: {
    id: string;
    title: string;
    authors: string | null;
    year: number | null;
    venue: string | null;
    abstract: string | null;
    fulltext_path: string | null;
  } | null;
};

type Member = { user_id: string; role: string; name: string };

const SIZES = [5, 10, 15, 20] as const;
const chipBase = "rounded-md border px-3 py-1.5 text-sm transition-colors";
const lead = "text-sm text-zinc-600 dark:text-zinc-400";

/**
 * Coding agreement check for the concept codebook (migration 0045),
 * after Bandara et al. (2015, p. 177): two or more coders code the
 * same sample of papers on their own, agreement is compared per
 * concept, the coding rules are revised, and the check is repeated
 * until coding is consistent. Mirrors the screening pilot: the
 * database hides other coders' codes until you finish every paper in
 * the round, or an owner closes it. Check codes never enter the
 * concept matrix.
 */
export default function ConceptCheckClient({
  project,
  userId,
}: {
  project: Project;
  userId: string;
}) {
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rounds, setRounds] = useState<CheckRound[]>([]);
  const [papers, setPapers] = useState<CheckPaper[]>([]);
  const [codes, setCodes] = useState<CheckCode[]>([]);
  const [done, setDone] = useState<CheckDone[]>([]);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [progress, setProgress] = useState<Map<string, number>>(new Map());
  const [selected, setSelected] = useState<string | null>(null);
  const [size, setSize] = useState<number>(10);
  const [busy, setBusy] = useState(false);

  const isOwner = members.some((m) => m.user_id === userId && m.role === "owner");

  const load = useCallback(async () => {
    const supabase = createClient();
    setError(null);
    const roundsQ = await supabase
      .from("concept_check_rounds")
      .select("*")
      .eq("project_id", project.id)
      .order("round_no");
    if (roundsQ.error) {
      if (/concept_check_rounds|does not exist|schema cache/i.test(roundsQ.error.message)) {
        setMissing(true);
      } else {
        setError(roundsQ.error.message);
      }
      setLoading(false);
      return;
    }
    const rs = (roundsQ.data ?? []) as CheckRound[];
    const [papersQ, codesQ, doneQ, conQ, memQ] = await Promise.all([
      supabase
        .from("concept_check_records")
        .select("round_id, record_id, position, records(id, title, authors, year, venue, abstract, fulltext_path)")
        .eq("project_id", project.id)
        .order("position")
        .range(0, 4999),
      supabase
        .from("concept_check_codes")
        .select("round_id, record_id, concept_id, coded_by")
        .eq("project_id", project.id)
        .range(0, 49999),
      supabase
        .from("concept_check_done")
        .select("round_id, record_id, user_id, done_at")
        .eq("project_id", project.id)
        .range(0, 9999),
      supabase
        .from("concepts")
        .select("*")
        .eq("project_id", project.id)
        .order("position")
        .order("created_at"),
      supabase
        .from("project_members")
        .select("user_id, role, profiles(id, email, display_name)")
        .eq("project_id", project.id),
    ]);
    const firstErr = papersQ.error ?? codesQ.error ?? doneQ.error ?? conQ.error ?? memQ.error;
    if (firstErr) setError(firstErr.message);
    setRounds(rs);
    setPapers(
      ((papersQ.data ?? []) as unknown as (Omit<CheckPaper, "records"> & {
        records: CheckPaper["records"] | CheckPaper["records"][];
      })[]).map((x) => ({
        ...x,
        records: Array.isArray(x.records) ? (x.records[0] ?? null) : x.records,
      }))
    );
    setCodes((codesQ.data ?? []) as CheckCode[]);
    setDone((doneQ.data ?? []) as CheckDone[]);
    setConcepts((conQ.data ?? []) as Concept[]);
    setMembers(
      ((memQ.data ?? []) as { user_id: string; role: string; profiles: Profile | Profile[] | null }[]).map(
        (m) => {
          const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
          return { user_id: m.user_id, role: m.role, name: p?.display_name || p?.email || "Coder" };
        }
      )
    );
    setSelected((cur) =>
      cur && rs.some((r) => r.id === cur) ? cur : (rs[rs.length - 1]?.id ?? null)
    );
    setLoading(false);
  }, [project.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const round = rounds.find((r) => r.id === selected) ?? null;
  const openRound = rounds.find((r) => !r.closed_at) ?? null;

  useEffect(() => {
    if (!round) return;
    let gone = false;
    (async () => {
      const { data } = await createClient().rpc("concept_check_progress", { p_round: round.id });
      if (gone) return;
      const m = new Map<string, number>();
      ((data ?? []) as { user_id: string; done: number }[]).forEach((r) => m.set(r.user_id, r.done));
      setProgress(m);
    })();
    return () => {
      gone = true;
    };
  }, [round, done]);

  const roundPapers = useMemo(
    () => (round ? papers.filter((p) => p.round_id === round.id) : []),
    [papers, round]
  );
  const myDone = useMemo(
    () =>
      new Set(
        done.filter((d) => d.round_id === round?.id && d.user_id === userId).map((d) => d.record_id)
      ),
    [done, round, userId]
  );
  const revealed =
    !!round && (!!round.closed_at || (roundPapers.length > 0 && myDone.size >= roundPapers.length));

  // The concepts a round is scored on: those in its codebook snapshot
  // that still exist (a deleted concept's check codes are gone too).
  const conceptIdsFor = useCallback(
    (r: CheckRound) => {
      const live = new Set(concepts.map((c) => c.id));
      return (r.codebook ?? []).map((e) => e.id).filter((id) => live.has(id));
    },
    [concepts]
  );

  const statsByRound = useMemo(() => {
    const out = new Map<string, CheckStats>();
    for (const r of rounds) {
      out.set(
        r.id,
        checkStats(
          r.sample_size,
          conceptIdsFor(r),
          codes.filter((c) => c.round_id === r.id),
          done.filter((d) => d.round_id === r.id)
        )
      );
    }
    return out;
  }, [rounds, codes, done, conceptIdsFor]);

  const sentence = useMemo(() => {
    const s = checkMethodsSentence(
      rounds.map((r) => ({ round: r, stats: statsByRound.get(r.id)! }))
    );
    return s ? `${s.slice(0, -1)} (${citeParenthetical(refById("bandara2015"))}).` : null;
  }, [rounds, statsByRound]);

  const nameOf = (uid: string | null) =>
    members.find((m) => m.user_id === uid)?.name ?? "Former member";

  async function startRound() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const got = await loadSynthesisPapers(supabase, project);
      const pool =
        got.ftIncluded.size >= 2
          ? got.records.filter((r) => got.ftIncluded.has(r.id))
          : got.records;
      const used = new Set(papers.map((p) => p.record_id));
      const fresh = pool.filter((r) => !used.has(r.id));
      const from = fresh.length >= Math.min(size, pool.length) ? fresh : pool;
      const sample = [...from]
        .map((r) => ({ r, k: Math.random() }))
        .sort((a, b) => a.k - b.k)
        .slice(0, size)
        .map((x) => x.r.id);
      const { error: e } = await supabase.rpc("start_concept_check_round", {
        p_project: project.id,
        p_records: sample,
      });
      if (e) throw new Error(e.message);
      setSelected(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the round.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleCode(recordId: string, conceptId: string, on: boolean) {
    if (!round) return;
    setError(null);
    const supabase = createClient();
    if (on) {
      const { error: e } = await supabase.from("concept_check_codes").insert({
        project_id: project.id,
        round_id: round.id,
        record_id: recordId,
        concept_id: conceptId,
        coded_by: userId,
      });
      if (e) return setError(e.message);
      setCodes((cs) => [...cs, { round_id: round.id, record_id: recordId, concept_id: conceptId, coded_by: userId }]);
    } else {
      const { error: e } = await supabase
        .from("concept_check_codes")
        .delete()
        .eq("round_id", round.id)
        .eq("record_id", recordId)
        .eq("concept_id", conceptId)
        .eq("coded_by", userId);
      if (e) return setError(e.message);
      setCodes((cs) =>
        cs.filter(
          (c) =>
            !(c.round_id === round.id && c.record_id === recordId && c.concept_id === conceptId && c.coded_by === userId)
        )
      );
    }
  }

  async function markDone(recordId: string) {
    if (!round) return;
    setError(null);
    const { error: e } = await createClient().from("concept_check_done").insert({
      project_id: project.id,
      round_id: round.id,
      record_id: recordId,
      user_id: userId,
    });
    if (e) return setError(e.message);
    await load();
  }

  async function updateRound(patch: Partial<CheckRound>) {
    if (!round) return;
    setBusy(true);
    setError(null);
    const { error: e } = await createClient()
      .from("concept_check_rounds")
      .update(patch)
      .eq("id", round.id);
    setBusy(false);
    if (e) setError(e.message);
    await load();
  }

  async function discardRound() {
    if (!round) return;
    setBusy(true);
    const { error: e } = await createClient().from("concept_check_rounds").delete().eq("id", round.id);
    setBusy(false);
    if (e) setError(e.message);
    setSelected(null);
    await load();
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <StageTabs
        stage="Synthesize"
        tabs={[
          { href: `/projects/${project.id}/read`, label: "Reading room", active: false },
          { href: `/projects/${project.id}/concepts`, label: "Concept matrix", active: false },
          { href: `/projects/${project.id}/concepts/check`, label: "Coding check", active: true },
        ]}
      />
      <h1 className={`${headingSerif} mb-1 text-2xl text-zinc-900 dark:text-zinc-50`}>
        Coding check
      </h1>
      <p className={`${lead} mb-4 max-w-3xl`}>
        Test the coding guidelines before coding all papers. Two or more
        coders code the same sample of papers on their own against the
        concepts&apos; definitions and rules. The team then compares the
        coding, revises the rules where agreement is low, and runs another
        round, until the coding is consistent{" "}
        <Cite ids={["bandara2015"]} />. Coding done here stays here: it
        never enters the concept matrix.
      </p>
      <MethodSources
        sources={[{ id: "bandara2015", where: "p. 177" }]}
        className="mb-6 max-w-3xl"
      />

      {missing && (
        <p className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          Run supabase/migrations/0045_concept_codebook.sql in the Supabase SQL
          Editor, then reload this page.
        </p>
      )}
      {error && (
        <p className="mb-6 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {loading ? (
        <p className={lead}>Loading...</p>
      ) : missing ? null : (
        <>
          <div className="mb-6 flex flex-wrap items-center gap-2">
            {rounds.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelected(r.id)}
                aria-current={r.id === selected ? "true" : undefined}
                className={r.id === selected ? `${chipBase} ${chipActive}` : btnSecondarySm}
              >
                Round {r.round_no}
                <span className="ml-1.5 text-xs opacity-80">{r.closed_at ? "closed" : "open"}</span>
              </button>
            ))}
            {isOwner && !openRound && (
              <>
                <select
                  aria-label="Papers in the round"
                  value={size}
                  onChange={(e) => setSize(Number(e.target.value))}
                  className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                >
                  {SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n} papers
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={startRound}
                  disabled={busy || concepts.length === 0}
                  className={btnPrimary}
                >
                  {busy ? "Drawing papers..." : `Start round ${rounds.length + 1}`}
                </button>
                <span className="text-xs text-zinc-600 dark:text-zinc-400">
                  {concepts.length === 0
                    ? "Add concepts with definitions in the concept matrix first."
                    : "Papers are drawn at random from those included after full text (or the whole reading set before that)."}
                </span>
              </>
            )}
            {!isOwner && rounds.length === 0 && (
              <p className={lead}>A project owner starts the first round.</p>
            )}
          </div>

          {sentence && <MethodsCard sentence={sentence} />}

          {round && (
            <RoundView
              key={round.id}
              round={round}
              papers={roundPapers}
              codes={codes.filter((c) => c.round_id === round.id)}
              done={done.filter((d) => d.round_id === round.id)}
              myDone={myDone}
              revealed={revealed}
              stats={statsByRound.get(round.id) ?? null}
              concepts={concepts}
              members={members}
              progress={progress}
              isOwner={isOwner}
              busy={busy}
              userId={userId}
              projectId={project.id}
              nameOf={nameOf}
              onToggle={toggleCode}
              onDone={markDone}
              onSaveNote={(note) => updateRound({ outcome_note: note.trim() || null })}
              onClose={(note) =>
                updateRound({
                  outcome_note: note.trim() || null,
                  closed_at: new Date().toISOString(),
                  closed_by: userId,
                })
              }
              onReopen={() => updateRound({ closed_at: null, closed_by: null })}
              onDiscard={discardRound}
            />
          )}
        </>
      )}
    </main>
  );
}

function MethodsCard({ sentence }: { sentence: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={`${card} mb-6`}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className={thLabel}>For the methods section</h2>
        <button
          type="button"
          className={btnSecondarySm}
          onClick={async () => {
            await navigator.clipboard.writeText(sentence);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="font-serif text-[15px] leading-7 text-zinc-800 dark:text-zinc-200">{sentence}</p>
      <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">Covers closed rounds only.</p>
    </div>
  );
}

function RoundView({
  round,
  papers,
  codes,
  done,
  myDone,
  revealed,
  stats,
  concepts,
  members,
  progress,
  isOwner,
  busy,
  userId,
  projectId,
  nameOf,
  onToggle,
  onDone,
  onSaveNote,
  onClose,
  onReopen,
  onDiscard,
}: {
  round: CheckRound;
  papers: CheckPaper[];
  codes: CheckCode[];
  done: CheckDone[];
  myDone: Set<string>;
  revealed: boolean;
  stats: CheckStats | null;
  concepts: Concept[];
  members: Member[];
  progress: Map<string, number>;
  isOwner: boolean;
  busy: boolean;
  userId: string;
  projectId: string;
  nameOf: (uid: string | null) => string;
  onToggle: (recordId: string, conceptId: string, on: boolean) => void;
  onDone: (recordId: string) => void;
  onSaveNote: (note: string) => void;
  onClose: (note: string) => void;
  onReopen: () => void;
  onDiscard: () => void;
}) {
  const [note, setNote] = useState(round.outcome_note ?? "");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const open = !round.closed_at;
  const n = papers.length;
  const finished = members.filter((m) => (progress.get(m.user_id) ?? 0) >= n).length;

  // The codebook as tested in this round, in tree order, with current
  // labels for concepts renamed since.
  const tested: CodebookEntry[] = useMemo(() => round.codebook ?? [], [round.codebook]);
  const testedTree = useMemo(
    () =>
      treeOrder(
        tested.map((e, i) => ({
          id: e.id,
          project_id: projectId,
          label: e.label,
          description: e.description,
          coding_rules: e.coding_rules,
          parent_id: e.parent_id,
          position: i,
          created_by: null,
          created_at: "",
        }))
      ),
    [tested, projectId]
  );
  const live = new Set(concepts.map((c) => c.id));
  const labelOf = (id: string) =>
    concepts.find((c) => c.id === id)?.label ?? tested.find((e) => e.id === id)?.label ?? "Deleted concept";

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <section className={card}>
          <h2 className={`${thLabel} mb-3`}>Round {round.round_no} progress</h2>
          <ul className="flex flex-col gap-1.5 text-sm">
            {members.map((m) => (
              <li key={m.user_id} className="flex items-center justify-between gap-3">
                <span className="truncate text-zinc-700 dark:text-zinc-300">{m.name}</span>
                <span className="tabular-nums text-zinc-600 dark:text-zinc-400">
                  {progress.get(m.user_id) ?? 0} / {n}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
            Started {new Date(round.started_at).toLocaleDateString()}
            {round.closed_at && <> · closed {new Date(round.closed_at).toLocaleDateString()}</>}
          </p>
        </section>

        <section className={card}>
          <h2 className={`${thLabel} mb-3`}>Agreement</h2>
          {!revealed || !stats ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Hidden until you have finished every paper in this round, or an owner closes it.
            </p>
          ) : stats.compared === 0 ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              No paper has been finished by two coders yet.
            </p>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-zinc-600 dark:text-zinc-400">
                {stats.pooled.kappa?.statistic === "fleiss" ? "Fleiss' kappa" : "Cohen's kappa"}
              </dt>
              <dd className="font-medium tabular-nums text-zinc-900 dark:text-zinc-50">
                {kappaLabel(stats.pooled.kappa) ?? "needs more compared papers"}
              </dd>
              <dt className="text-zinc-600 dark:text-zinc-400">Raw agreement</dt>
              <dd className="tabular-nums text-zinc-900 dark:text-zinc-50">
                {stats.pooled.agreed} of {stats.pooled.compared} paper-concept pairs
                {stats.pooled.agreement !== null && ` (${Math.round(stats.pooled.agreement * 100)}%)`}
              </dd>
              <dt className="text-zinc-600 dark:text-zinc-400">Papers compared</dt>
              <dd className="tabular-nums text-zinc-900 dark:text-zinc-50">{stats.compared}</dd>
              <dt className="text-zinc-600 dark:text-zinc-400">Coders</dt>
              <dd className="tabular-nums text-zinc-900 dark:text-zinc-50">{stats.coders}</dd>
            </dl>
          )}
          {revealed && open && (
            <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
              Provisional while the round is open: {finished} of {members.length} coders finished.
            </p>
          )}
        </section>

        <section className={card}>
          <h2 className={`${thLabel} mb-3`}>Codebook tested</h2>
          {testedTree.length === 0 ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">No concepts were recorded.</p>
          ) : (
            <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto text-sm">
              {testedTree.map(({ concept: e, depth }) => (
                <li key={e.id} style={depth ? { marginLeft: `${Math.min(depth, 4)}rem` } : undefined}>
                  <span className="text-zinc-800 dark:text-zinc-200">{e.label}</span>
                  {(e.description || e.coding_rules) && (
                    <span className="block text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                      {[e.description, e.coding_rules && `Rules: ${e.coding_rules}`].filter(Boolean).join(" ")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Link
            href={`/projects/${projectId}/concepts`}
            className="mt-3 inline-block text-xs font-medium text-teal-700 underline-offset-4 hover:underline dark:text-teal-400"
          >
            Edit definitions and rules in the concept matrix
          </Link>
        </section>
      </div>

      {(isOwner || round.outcome_note) && (
        <section className={card}>
          <h2 className={`${thLabel} mb-2`}>What changed in the coding rules after this round</h2>
          {isOwner ? (
            <>
              <textarea
                {...noAutofill}
                name="slr-check-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Narrowed the definition of Trust to citizens' trust in the service provider; split Usability into two child concepts."
                className="min-h-20 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={btnSecondarySm}
                  disabled={busy || note === (round.outcome_note ?? "")}
                  onClick={() => onSaveNote(note)}
                >
                  Save note
                </button>
                {open ? (
                  <>
                    <button type="button" className={btnPrimary} disabled={busy} onClick={() => onClose(note)}>
                      Close round
                    </button>
                    {finished < members.length && (
                      <span className="text-xs text-amber-700 dark:text-amber-300">
                        {members.length - finished} coder(s) have not finished. Closing reveals all
                        coding and ends the round.
                      </span>
                    )}
                    <span className="ml-auto">
                      {confirmDiscard ? (
                        <span className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                          Delete this round and its coding?
                          <button
                            type="button"
                            className="font-medium text-red-700 underline dark:text-red-400"
                            onClick={onDiscard}
                            disabled={busy}
                          >
                            Delete
                          </button>
                          <button type="button" className="underline" onClick={() => setConfirmDiscard(false)}>
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="text-xs text-zinc-600 underline underline-offset-2 dark:text-zinc-400"
                          onClick={() => setConfirmDiscard(true)}
                        >
                          Discard round
                        </button>
                      )}
                    </span>
                  </>
                ) : (
                  <button type="button" className={btnSecondarySm} disabled={busy} onClick={onReopen}>
                    Reopen round
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-300">{round.outcome_note}</p>
          )}
        </section>
      )}

      {revealed && stats ? (
        <>
          <PerConcept stats={stats} labelOf={labelOf} />
          <Comparison papers={papers} codes={codes} done={done} labelOf={labelOf} nameOf={nameOf} />
        </>
      ) : (
        <MyCoding
          papers={papers}
          tree={testedTree.filter((x) => live.has(x.concept.id))}
          labelOf={labelOf}
          mine={new Set(codes.filter((c) => c.coded_by === userId).map((c) => `${c.record_id}:${c.concept_id}`))}
          myDone={myDone}
          open={open}
          onToggle={onToggle}
          onDone={onDone}
        />
      )}
    </div>
  );
}

function MyCoding({
  papers,
  tree,
  labelOf,
  mine,
  myDone,
  open,
  onToggle,
  onDone,
}: {
  papers: CheckPaper[];
  tree: { concept: Concept; depth: number }[];
  labelOf: (id: string) => string;
  mine: Set<string>;
  myDone: Set<string>;
  open: boolean;
  onToggle: (recordId: string, conceptId: string, on: boolean) => void;
  onDone: (recordId: string) => void;
}) {
  const [pdfError, setPdfError] = useState<string | null>(null);
  async function openPdf(path: string) {
    setPdfError(null);
    const { url, error } = await signedFulltextUrl(path);
    if (error || !url) setPdfError(error ?? "No PDF link.");
    else window.open(url, "_blank", "noopener");
  }
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={`${headingSerif} text-lg text-zinc-900 dark:text-zinc-50`}>Your coding</h2>
        <p className="text-sm tabular-nums text-zinc-600 dark:text-zinc-400">
          {myDone.size} / {papers.length} finished
        </p>
      </div>
      <p className="mb-4 text-xs text-zinc-600 dark:text-zinc-400">
        Other coders cannot see your coding, and you cannot see theirs. Tick
        every concept the paper discusses, then mark the paper finished: it
        locks, and concepts you left unticked count as absent. The comparison
        opens when you finish the last paper.
      </p>
      {pdfError && <p className="mb-3 text-xs text-red-700 dark:text-red-400">{pdfError}</p>}
      <ol className="flex flex-col gap-3">
        {papers.map((p, i) => {
          const r = p.records;
          const locked = myDone.has(p.record_id) || !open;
          return (
            <li key={p.record_id} className={`${card} flex flex-col gap-3 md:flex-row md:gap-6`}>
              <div className="min-w-0 flex-1">
                <p className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{i + 1}</p>
                <h3 className="font-serif text-[15px] font-semibold leading-6 text-zinc-900 dark:text-zinc-50">
                  {r?.title ?? "(paper removed)"}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                  {[r?.authors, r?.year, r?.venue].filter(Boolean).join(" · ")}
                </p>
                <Abstract text={r?.abstract ?? null} />
                {r?.fulltext_path && (
                  <button
                    type="button"
                    onClick={() => openPdf(r.fulltext_path!)}
                    className="mt-2 text-xs font-medium text-teal-700 underline-offset-2 hover:underline dark:text-teal-400"
                  >
                    Open the PDF in a new tab
                  </button>
                )}
              </div>
              <div className="flex shrink-0 flex-col gap-2 md:w-72">
                <ul className="flex flex-col gap-1">
                  {tree.map(({ concept: c, depth }) => {
                    const on = mine.has(`${p.record_id}:${c.id}`);
                    return (
                      <li key={c.id} style={depth ? { marginLeft: `${Math.min(depth, 4)}rem` } : undefined}>
                        <label
                          className="flex cursor-pointer items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300"
                          title={[c.description, c.coding_rules && `Rules: ${c.coding_rules}`].filter(Boolean).join("\n") || undefined}
                        >
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={on}
                            disabled={locked}
                            onChange={() => onToggle(p.record_id, c.id, !on)}
                          />
                          {labelOf(c.id)}
                        </label>
                      </li>
                    );
                  })}
                </ul>
                {myDone.has(p.record_id) ? (
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">Finished</p>
                ) : open ? (
                  <button type="button" className={btnSecondarySm} onClick={() => onDone(p.record_id)}>
                    Mark paper finished
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Abstract({ text }: { text: string | null }) {
  const [open, setOpen] = useState(false);
  if (!text) return <p className="mt-2 text-sm italic text-zinc-500 dark:text-zinc-400">No abstract.</p>;
  const long = text.length > 420;
  return (
    <p className="mt-2 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
      {long && !open ? `${text.slice(0, 420).trimEnd()}... ` : `${text} `}
      {long && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="text-xs font-medium text-teal-700 underline-offset-2 hover:underline dark:text-teal-400"
        >
          {open ? "less" : "more"}
        </button>
      )}
    </p>
  );
}

function PerConcept({ stats, labelOf }: { stats: CheckStats; labelOf: (id: string) => string }) {
  return (
    <section>
      <h2 className={`${headingSerif} mb-3 text-lg text-zinc-900 dark:text-zinc-50`}>Agreement per concept</h2>
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-100/70 text-left dark:border-zinc-800 dark:bg-zinc-800/40">
              <th className={`${thLabel} px-4 py-2`}>Concept</th>
              <th className={`${thLabel} px-4 py-2`}>Assigned by any coder</th>
              <th className={`${thLabel} px-4 py-2`}>Agreement</th>
              <th className={`${thLabel} px-4 py-2`}>Kappa</th>
            </tr>
          </thead>
          <tbody>
            {stats.perConcept.map((c) => (
              <tr key={c.conceptId} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                <td className="px-4 py-2.5 text-zinc-900 dark:text-zinc-50">{labelOf(c.conceptId)}</td>
                <td className="px-4 py-2.5 tabular-nums text-zinc-700 dark:text-zinc-300">
                  {c.assigned} of {c.compared} papers
                </td>
                <td className="px-4 py-2.5 tabular-nums text-zinc-700 dark:text-zinc-300">
                  {c.agreed} of {c.compared}
                  {c.agreement !== null && ` (${Math.round(c.agreement * 100)}%)`}
                </td>
                <td className="px-4 py-2.5 tabular-nums text-zinc-700 dark:text-zinc-300">
                  {kappaLabel(c.kappa) ?? "needs two or more compared papers"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
        Each concept is scored as present or absent on each paper that two
        or more coders finished. Kappa is undefined when no coder, or every
        coder, assigned the concept to every paper.
      </p>
    </section>
  );
}

function Comparison({
  papers,
  codes,
  done,
  labelOf,
  nameOf,
}: {
  papers: CheckPaper[];
  codes: CheckCode[];
  done: CheckDone[];
  labelOf: (id: string) => string;
  nameOf: (uid: string | null) => string;
}) {
  const [onlyDisagree, setOnlyDisagree] = useState(true);
  const rows = papers.map((p) => {
    const coders = [...new Set(done.filter((d) => d.record_id === p.record_id).map((d) => d.user_id))];
    const byConcept = new Map<string, Set<string>>();
    for (const c of codes) {
      if (c.record_id !== p.record_id || !coders.includes(c.coded_by)) continue;
      const s = byConcept.get(c.concept_id) ?? new Set<string>();
      s.add(c.coded_by);
      byConcept.set(c.concept_id, s);
    }
    const differs = [...byConcept.entries()].filter(([, s]) => coders.length >= 2 && s.size < coders.length);
    const agreed = [...byConcept.entries()].filter(([, s]) => coders.length >= 2 && s.size === coders.length);
    return { p, coders, differs, agreed };
  });
  const shown = onlyDisagree ? rows.filter((r) => r.differs.length > 0) : rows;
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className={`${headingSerif} text-lg text-zinc-900 dark:text-zinc-50`}>Coding side by side</h2>
        <div className="flex gap-2">
          <button
            type="button"
            className={!onlyDisagree ? `${chipBase} ${chipActive}` : btnSecondarySm}
            onClick={() => setOnlyDisagree(false)}
          >
            All ({rows.length})
          </button>
          <button
            type="button"
            className={onlyDisagree ? `${chipBase} ${chipActive}` : btnSecondarySm}
            onClick={() => setOnlyDisagree(true)}
          >
            Disagreements ({rows.filter((r) => r.differs.length > 0).length})
          </button>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-100/70 text-left dark:border-zinc-800 dark:bg-zinc-800/40">
              <th className={`${thLabel} px-4 py-2`}>Paper</th>
              <th className={`${thLabel} px-4 py-2`}>All coders assigned</th>
              <th className={`${thLabel} px-4 py-2`}>Coders differ</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ p, coders, differs, agreed }) => (
              <tr
                key={p.record_id}
                className={`border-b border-zinc-100 align-top last:border-0 dark:border-zinc-800 ${
                  differs.length ? "bg-amber-50/70 dark:bg-amber-950/30" : ""
                }`}
              >
                <td className="px-4 py-2.5">
                  <span className="font-medium text-zinc-900 dark:text-zinc-50">
                    {p.records?.title ?? "(paper removed)"}
                  </span>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {coders.length < 2
                      ? "Finished by fewer than two coders"
                      : `Coded by ${coders.map((u) => nameOf(u)).join(", ")}`}
                  </p>
                </td>
                <td className="px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                  {agreed.length ? agreed.map(([id]) => labelOf(id)).join("; ") : "None"}
                </td>
                <td className="px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                  {differs.length === 0
                    ? "None"
                    : differs.map(([id, who]) => (
                        <p key={id}>
                          <span className={`${badgeConflict} mr-1`}>differs</span>
                          {labelOf(id)}: assigned by {[...who].map((u) => nameOf(u)).join(", ")}
                        </p>
                      ))}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
                  No disagreements in this round.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
