"use client";

import Link from "next/link";
import { Cite } from "@/components/MethodSources";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Decision, ExclusionReason, Profile, Project } from "@/lib/types";
import {
  DEFAULT_PILOT_SIZE,
  isDisagreement,
  kappaShort,
  pilotMethodsSentence,
  pilotStats,
  type PilotDecision,
  type PilotRound,
  type PilotStats,
} from "@/lib/pilot";
import PilotSources from "@/components/project/PilotSources";
import {
  badgeConflict,
  badgeExclude,
  badgeInclude,
  btnPrimary,
  btnSecondarySm,
  card,
  chipActive,
  headingSerif,
  noAutofill,
  thLabel,
} from "@/lib/ui";

type PilotRecord = {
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
  } | null;
};

/** Selected chip: btnSecondarySm's shape without its neutral colors. */
const chipBase = "rounded-md border px-3 py-1.5 text-sm transition-colors";

type Member = { user_id: string; role: string; name: string };

/**
 * Pilot screening round (migration 0038). Every reviewer screens the
 * same random sample blind; once a reviewer has decided every record,
 * or an owner closes the round, the decisions appear side by side
 * with agreement. The database enforces the blinding.
 */
export default function PilotClient({
  project,
  userId,
}: {
  project: Project;
  userId: string;
}) {
  const enabled = project.pilot_enabled === true;
  const size = project.pilot_size ?? DEFAULT_PILOT_SIZE;

  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rounds, setRounds] = useState<PilotRound[]>([]);
  const [items, setItems] = useState<PilotRecord[]>([]);
  const [decisions, setDecisions] = useState<PilotDecision[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [reasons, setReasons] = useState<ExclusionReason[]>([]);
  const [progress, setProgress] = useState<Map<string, number>>(new Map());
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isOwner = members.some((m) => m.user_id === userId && m.role === "owner");

  const load = useCallback(async () => {
    const supabase = createClient();
    setError(null);
    const roundsQ = await supabase
      .from("pilot_rounds")
      .select("*")
      .eq("project_id", project.id)
      .order("round_no");
    if (roundsQ.error) {
      if (/pilot_rounds|does not exist|schema cache/i.test(roundsQ.error.message)) {
        setMissing(true);
      } else {
        setError(roundsQ.error.message);
      }
      setLoading(false);
      return;
    }
    const rs = (roundsQ.data ?? []) as PilotRound[];
    const [itemsQ, decQ, memQ, reaQ] = await Promise.all([
      supabase
        .from("pilot_round_records")
        .select("round_id, record_id, position, records(id, title, authors, year, venue, abstract)")
        .eq("project_id", project.id)
        .order("position")
        .range(0, 4999),
      supabase
        .from("pilot_decisions")
        .select("*")
        .eq("project_id", project.id)
        .range(0, 9999),
      supabase
        .from("project_members")
        .select("user_id, role, profiles(id, email, display_name)")
        .eq("project_id", project.id),
      supabase
        .from("exclusion_reasons")
        .select("*")
        .eq("project_id", project.id)
        .order("position"),
    ]);
    const firstErr = itemsQ.error ?? decQ.error ?? memQ.error ?? reaQ.error;
    if (firstErr) setError(firstErr.message);
    setRounds(rs);
    setItems(
      ((itemsQ.data ?? []) as unknown as (Omit<PilotRecord, "records"> & {
        records: PilotRecord["records"] | PilotRecord["records"][];
      })[]).map((x) => ({
        ...x,
        records: Array.isArray(x.records) ? (x.records[0] ?? null) : x.records,
      }))
    );
    setDecisions((decQ.data ?? []) as PilotDecision[]);
    setMembers(
      ((memQ.data ?? []) as { user_id: string; role: string; profiles: Profile | Profile[] | null }[]).map(
        (m) => {
          const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
          return {
            user_id: m.user_id,
            role: m.role,
            name: p?.display_name || p?.email || "Reviewer",
          };
        }
      )
    );
    setReasons((reaQ.data ?? []) as ExclusionReason[]);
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

  // Progress per reviewer, without revealing decisions.
  useEffect(() => {
    if (!round) return;
    let gone = false;
    (async () => {
      const { data } = await createClient().rpc("pilot_progress", { p_round: round.id });
      if (gone) return;
      const m = new Map<string, number>();
      ((data ?? []) as { user_id: string; decided: number }[]).forEach((r) =>
        m.set(r.user_id, r.decided)
      );
      setProgress(m);
    })();
    return () => {
      gone = true;
    };
  }, [round, decisions]);

  const roundItems = useMemo(
    () => (round ? items.filter((i) => i.round_id === round.id) : []),
    [items, round]
  );
  const roundDecisions = useMemo(
    () => (round ? decisions.filter((d) => d.round_id === round.id) : []),
    [decisions, round]
  );
  const mine = useMemo(() => {
    const m = new Map<string, PilotDecision>();
    roundDecisions.filter((d) => d.decided_by === userId).forEach((d) => m.set(d.record_id, d));
    return m;
  }, [roundDecisions, userId]);

  const revealed =
    !!round && (!!round.closed_at || (roundItems.length > 0 && mine.size >= roundItems.length));

  // Stats for every round whose decisions this reviewer can see.
  const statsByRound = useMemo(() => {
    const out = new Map<string, PilotStats>();
    for (const r of rounds) {
      const ds = decisions.filter((d) => d.round_id === r.id);
      out.set(r.id, pilotStats(r.sample_size, ds));
    }
    return out;
  }, [rounds, decisions]);

  const sentence = useMemo(
    () =>
      pilotMethodsSentence(
        rounds.map((r) => ({ round: r, stats: statsByRound.get(r.id)! }))
      ),
    [rounds, statsByRound]
  );

  const nameOf = (uid: string | null) =>
    members.find((m) => m.user_id === uid)?.name ?? "Former member";
  const reasonLabel = (id: string | null) =>
    reasons.find((r) => r.id === id)?.label ?? null;

  async function startRound() {
    setBusy(true);
    setError(null);
    const { error: e } = await createClient().rpc("start_pilot_round", {
      p_project: project.id,
      p_size: size,
    });
    setBusy(false);
    if (e) {
      setError(e.message);
      return;
    }
    setSelected(null);
    await load();
  }

  async function decide(recordId: string, decision: Decision | null, reasonId: string | null = null) {
    if (!round) return;
    setError(null);
    const supabase = createClient();
    const prev = mine.get(recordId);
    if (decision === null) {
      if (!prev) return;
      const { error: e } = await supabase.from("pilot_decisions").delete().eq("id", prev.id);
      if (e) setError(e.message);
    } else {
      const { error: e } = await supabase.from("pilot_decisions").upsert(
        {
          project_id: project.id,
          round_id: round.id,
          record_id: recordId,
          decision,
          reason_id: decision === "exclude" ? reasonId : null,
          decided_by: userId,
          decided_at: new Date().toISOString(),
        },
        { onConflict: "round_id,record_id,decided_by" }
      );
      if (e) setError(e.message);
    }
    await load();
  }

  async function updateRound(patch: Partial<PilotRound>) {
    if (!round) return;
    setBusy(true);
    setError(null);
    const { error: e } = await createClient()
      .from("pilot_rounds")
      .update(patch)
      .eq("id", round.id);
    setBusy(false);
    if (e) setError(e.message);
    await load();
  }

  async function discardRound() {
    if (!round) return;
    setBusy(true);
    const { error: e } = await createClient().from("pilot_rounds").delete().eq("id", round.id);
    setBusy(false);
    if (e) setError(e.message);
    setSelected(null);
    await load();
  }

  const lead = "text-sm text-zinc-600 dark:text-zinc-400";

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className={`${headingSerif} text-2xl text-zinc-900 dark:text-zinc-50`}>
          Pilot screening
        </h1>
        <Link
          href={`/projects/${project.id}/screen`}
          className="text-sm text-zinc-600 underline-offset-4 hover:underline dark:text-zinc-400"
        >
          Screening room &rarr;
        </Link>
      </div>
      <p className={`${lead} mb-6 max-w-3xl`}>
        All reviewers screen the same random sample independently. Decisions
        are compared to calibrate the eligibility criteria before full
        screening <Cite ids={["kitchenham2007"]} />. Pilot decisions are not
        carried into the main screening or the PRISMA counts.
      </p>
      <PilotSources className="mb-6 max-w-3xl" />

      {missing && (
        <p className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          Run supabase/migrations/0038_pilot_screening.sql in the Supabase SQL
          Editor, then reload this page.
        </p>
      )}
      {!missing && !enabled && (
        <p className="mb-6 rounded-lg border border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
          The pilot round is off for this review. A project owner can turn it
          on in{" "}
          <Link href={`/projects/${project.id}/settings#screening`} className="underline underline-offset-2">
            Settings, Screening
          </Link>
          .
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
          {/* Round selector and owner controls */}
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
                <span className="ml-1.5 text-xs opacity-80">
                  {r.closed_at ? "closed" : "open"}
                </span>
              </button>
            ))}
            {enabled && isOwner && !openRound && (
              <button type="button" onClick={startRound} disabled={busy} className={btnPrimary}>
                {busy
                  ? "Drawing sample..."
                  : `Start round ${rounds.length + 1} (${size} records)`}
              </button>
            )}
            {enabled && !isOwner && rounds.length === 0 && (
              <p className={lead}>A project owner starts the first round.</p>
            )}
          </div>

          {sentence && (
            <MethodsCard sentence={sentence} />
          )}

          {round && (
            <RoundView
              key={round.id}
              round={round}
              items={roundItems}
              decisions={roundDecisions}
              mine={mine}
              revealed={revealed}
              stats={statsByRound.get(round.id) ?? null}
              members={members}
              progress={progress}
              reasons={reasons}
              isOwner={isOwner}
              busy={busy}
              projectId={project.id}
              nameOf={nameOf}
              reasonLabel={reasonLabel}
              onDecide={decide}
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
      <p className="font-serif text-[15px] leading-7 text-zinc-800 dark:text-zinc-200">
        {sentence}
      </p>
      <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
        Covers closed rounds only. The Report page carries the same summary.
      </p>
    </div>
  );
}

function RoundView({
  round,
  items,
  decisions,
  mine,
  revealed,
  stats,
  members,
  progress,
  reasons,
  isOwner,
  busy,
  projectId,
  nameOf,
  reasonLabel,
  onDecide,
  onSaveNote,
  onClose,
  onReopen,
  onDiscard,
}: {
  round: PilotRound;
  items: PilotRecord[];
  decisions: PilotDecision[];
  mine: Map<string, PilotDecision>;
  revealed: boolean;
  stats: PilotStats | null;
  members: Member[];
  progress: Map<string, number>;
  reasons: ExclusionReason[];
  isOwner: boolean;
  busy: boolean;
  projectId: string;
  nameOf: (uid: string | null) => string;
  reasonLabel: (id: string | null) => string | null;
  onDecide: (recordId: string, d: Decision | null, reasonId?: string | null) => void;
  onSaveNote: (note: string) => void;
  onClose: (note: string) => void;
  onReopen: () => void;
  onDiscard: () => void;
}) {
  const [note, setNote] = useState(round.outcome_note ?? "");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const open = !round.closed_at;
  const n = items.length;
  const finished = members.filter((m) => (progress.get(m.user_id) ?? 0) >= n).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Progress */}
        <section className={card}>
          <h2 className={`${thLabel} mb-3`}>Round {round.round_no} progress</h2>
          <ul className="flex flex-col gap-1.5 text-sm">
            {members.map((m) => {
              const done = progress.get(m.user_id) ?? 0;
              return (
                <li key={m.user_id} className="flex items-center justify-between gap-3">
                  <span className="truncate text-zinc-700 dark:text-zinc-300">{m.name}</span>
                  <span className="tabular-nums text-zinc-600 dark:text-zinc-400">
                    {done} / {n}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
            Started {new Date(round.started_at).toLocaleDateString()}
            {round.closed_at && <> · closed {new Date(round.closed_at).toLocaleDateString()}</>}
          </p>
        </section>

        {/* Agreement */}
        <section className={card}>
          <h2 className={`${thLabel} mb-3`}>Agreement</h2>
          {!revealed || !stats ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Hidden until you have decided every record in this round, or an
              owner closes it.
            </p>
          ) : stats.compared === 0 ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              No record has two reviewers&apos; decisions yet.
            </p>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-zinc-600 dark:text-zinc-400">
                {stats.kappa?.statistic === "fleiss" ? "Fleiss' kappa" : "Cohen's kappa"}
              </dt>
              <dd className="font-medium tabular-nums text-zinc-900 dark:text-zinc-50">
                {kappaShort(stats.kappa) ?? "needs two or more compared records"}
              </dd>
              <dt className="text-zinc-600 dark:text-zinc-400">Raw agreement</dt>
              <dd className="tabular-nums text-zinc-900 dark:text-zinc-50">
                {stats.agreed} of {stats.compared} records
                {stats.agreement !== null && ` (${Math.round(stats.agreement * 100)}%)`}
              </dd>
              <dt className="text-zinc-600 dark:text-zinc-400">Reviewers</dt>
              <dd className="tabular-nums text-zinc-900 dark:text-zinc-50">{stats.reviewers}</dd>
            </dl>
          )}
          {revealed && open && (
            <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">
              Provisional while the round is open: {finished} of {members.length} reviewers
              finished.
            </p>
          )}
        </section>

        {/* Criteria under test */}
        <section className={card}>
          <h2 className={`${thLabel} mb-3`}>Criteria tested</h2>
          <p className="whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-300">
            {round.inclusion_criteria?.trim() || "No inclusion criteria were recorded."}
          </p>
          {round.exclusion_reasons.length > 0 && (
            <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
              Exclusion reasons: {round.exclusion_reasons.join("; ")}
            </p>
          )}
          <Link
            href={`/projects/${projectId}/screen`}
            className="mt-3 inline-block text-xs font-medium text-teal-700 underline-offset-4 hover:underline dark:text-teal-400"
          >
            Edit the criteria in the screening room
          </Link>
        </section>
      </div>

      {/* Outcome note and owner actions */}
      {(isOwner || round.outcome_note) && (
        <section className={card}>
          <h2 className={`${thLabel} mb-2`}>What changed after this round</h2>
          {isOwner ? (
            <>
              <textarea
                {...noAutofill}
                name="slr-pilot-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Clarified that eGovernment covers municipal services; added an exclusion reason for opinion pieces."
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
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={busy}
                      onClick={() => onClose(note)}
                    >
                      Close round
                    </button>
                    {finished < members.length && (
                      <span className="text-xs text-amber-700 dark:text-amber-300">
                        {members.length - finished} reviewer(s) have not finished.
                        Closing reveals all decisions and ends the round.
                      </span>
                    )}
                    <span className="ml-auto">
                      {confirmDiscard ? (
                        <span className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                          Delete this round and its decisions?
                          <button
                            type="button"
                            className="font-medium text-red-700 underline dark:text-red-400"
                            onClick={onDiscard}
                            disabled={busy}
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            className="underline"
                            onClick={() => setConfirmDiscard(false)}
                          >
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
            <p className="whitespace-pre-line text-sm text-zinc-700 dark:text-zinc-300">
              {round.outcome_note}
            </p>
          )}
        </section>
      )}

      {revealed ? (
        <Comparison
          items={items}
          decisions={decisions}
          nameOf={nameOf}
          reasonLabel={reasonLabel}
        />
      ) : (
        <MyScreening items={items} mine={mine} reasons={reasons} onDecide={onDecide} />
      )}
    </div>
  );
}

function MyScreening({
  items,
  mine,
  reasons,
  onDecide,
}: {
  items: PilotRecord[];
  mine: Map<string, PilotDecision>;
  reasons: ExclusionReason[];
  onDecide: (recordId: string, d: Decision | null, reasonId?: string | null) => void;
}) {
  const left = items.length - mine.size;
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={`${headingSerif} text-lg text-zinc-900 dark:text-zinc-50`}>
          Your decisions
        </h2>
        <p className="text-sm tabular-nums text-zinc-600 dark:text-zinc-400">
          {mine.size} / {items.length} decided
        </p>
      </div>
      <p className="mb-4 text-xs text-zinc-600 dark:text-zinc-400">
        Other reviewers cannot see your decisions, and you cannot see theirs.
        {left === 1
          ? " One record left: your decisions lock when you decide it, and the comparison opens."
          : " Your decisions lock when you decide the last record, and the comparison opens."}
      </p>
      <ol className="flex flex-col gap-3">
        {items.map((it, i) => {
          const r = it.records;
          const d = mine.get(it.record_id);
          return (
            <li key={it.record_id} className={`${card} flex flex-col gap-3 md:flex-row md:gap-6`}>
              <div className="min-w-0 flex-1">
                <p className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{i + 1}</p>
                <h3 className="font-serif text-[15px] font-semibold leading-6 text-zinc-900 dark:text-zinc-50">
                  {r?.title ?? "(record removed)"}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                  {[r?.authors, r?.year, r?.venue].filter(Boolean).join(" · ")}
                </p>
                <Abstract text={r?.abstract ?? null} />
              </div>
              <div className="flex shrink-0 flex-col gap-2 md:w-56">
                <div className="flex gap-2">
                  <button
                    type="button"
                    aria-pressed={d?.decision === "include"}
                    onClick={() => onDecide(it.record_id, d?.decision === "include" ? null : "include")}
                    className={`flex-1 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${
                      d?.decision === "include"
                        ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600"
                        : "border-zinc-300 text-zinc-700 hover:bg-emerald-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-emerald-950"
                    }`}
                  >
                    Include
                  </button>
                  <button
                    type="button"
                    aria-pressed={d?.decision === "exclude"}
                    onClick={() => onDecide(it.record_id, d?.decision === "exclude" ? null : "exclude")}
                    className={`flex-1 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${
                      d?.decision === "exclude"
                        ? "border-red-700 bg-red-700 text-white dark:border-red-500 dark:bg-red-600"
                        : "border-zinc-300 text-zinc-700 hover:bg-red-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-red-950"
                    }`}
                  >
                    Exclude
                  </button>
                </div>
                {d?.decision === "exclude" && reasons.length > 0 && (
                  <select
                    aria-label="Exclusion reason"
                    value={d.reason_id ?? ""}
                    onChange={(e) => onDecide(it.record_id, "exclude", e.target.value || null)}
                    className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                  >
                    <option value="">Reason (optional)</option>
                    {reasons.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                )}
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
  if (!text) {
    return <p className="mt-2 text-sm italic text-zinc-500 dark:text-zinc-400">No abstract.</p>;
  }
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

function Comparison({
  items,
  decisions,
  nameOf,
  reasonLabel,
}: {
  items: PilotRecord[];
  decisions: PilotDecision[];
  nameOf: (uid: string | null) => string;
  reasonLabel: (id: string | null) => string | null;
}) {
  const [onlyDisagree, setOnlyDisagree] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const reviewers = useMemo(
    () =>
      [...new Set(decisions.map((d) => d.decided_by))].sort((a, b) =>
        nameOf(a).localeCompare(nameOf(b))
      ),
    [decisions, nameOf]
  );
  const byRecord = useMemo(() => {
    const m = new Map<string, Map<string, PilotDecision>>();
    for (const d of decisions) {
      const inner = m.get(d.record_id) ?? new Map<string, PilotDecision>();
      inner.set(d.decided_by, d);
      m.set(d.record_id, inner);
    }
    return m;
  }, [decisions]);
  const disagree = (recordId: string) => {
    const inner = byRecord.get(recordId);
    if (!inner) return false;
    return isDisagreement(new Map([...inner].map(([k, v]) => [k, v.decision])));
  };
  const nDis = items.filter((i) => disagree(i.record_id)).length;
  const shown = onlyDisagree ? items.filter((i) => disagree(i.record_id)) : items;

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className={`${headingSerif} text-lg text-zinc-900 dark:text-zinc-50`}>
          Decisions side by side
        </h2>
        <div className="flex gap-2">
          <button
            type="button"
            className={!onlyDisagree ? `${chipBase} ${chipActive}` : btnSecondarySm}
            onClick={() => setOnlyDisagree(false)}
          >
            All ({items.length})
          </button>
          <button
            type="button"
            className={onlyDisagree ? `${chipBase} ${chipActive}` : btnSecondarySm}
            onClick={() => setOnlyDisagree(true)}
          >
            Disagreements ({nDis})
          </button>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-100/70 text-left dark:border-zinc-800 dark:bg-zinc-800/40">
              <th className={`${thLabel} w-10 px-4 py-2`}>#</th>
              <th className={`${thLabel} px-4 py-2`}>Record</th>
              {reviewers.map((uid) => (
                <th key={uid} className={`${thLabel} px-4 py-2 whitespace-nowrap`}>
                  {nameOf(uid)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((it) => {
              const inner = byRecord.get(it.record_id);
              const dis = disagree(it.record_id);
              const idx = items.indexOf(it) + 1;
              return (
                <tr
                  key={it.record_id}
                  className={`border-b border-zinc-100 align-top last:border-0 dark:border-zinc-800 ${
                    dis ? "bg-amber-50/70 dark:bg-amber-950/30" : ""
                  }`}
                >
                  <td className="px-4 py-2.5 tabular-nums text-zinc-500 dark:text-zinc-400">{idx}</td>
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => setExpanded(expanded === it.record_id ? null : it.record_id)}
                      className="text-left font-medium text-zinc-900 hover:underline dark:text-zinc-50"
                    >
                      {it.records?.title ?? "(record removed)"}
                    </button>
                    {dis && <span className={`${badgeConflict} ml-2`}>differs</span>}
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      {[it.records?.authors, it.records?.year].filter(Boolean).join(" · ")}
                    </p>
                    {expanded === it.record_id && <Abstract text={it.records?.abstract ?? null} />}
                  </td>
                  {reviewers.map((uid) => {
                    const d = inner?.get(uid);
                    return (
                      <td key={uid} className="px-4 py-2.5">
                        {!d ? (
                          <span className="text-xs text-zinc-500 dark:text-zinc-500">not decided</span>
                        ) : (
                          <>
                            <span className={d.decision === "include" ? badgeInclude : badgeExclude}>
                              {d.decision === "include" ? "Include" : "Exclude"}
                            </span>
                            {d.decision === "exclude" && reasonLabel(d.reason_id) && (
                              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                                {reasonLabel(d.reason_id)}
                              </p>
                            )}
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={2 + reviewers.length} className="px-4 py-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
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
