"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { btnSecondarySm, noAutofill } from "@/lib/ui";
import {
  APPRAISAL_PRESETS,
  VERDICT_SCORE,
  isScored,
  verdictGlyph,
  VERDICT_ORDER,
  type AppraisalPreset,
} from "@/lib/appraisal";
import { refById } from "@/lib/references";
import type {
  AppraisalJudgment,
  AppraisalNote,
  AppraisalQuestion,
  AppraisalVerdict,
  Project,
} from "@/lib/types";

/**
 * Critical appraisal card in the reading room sidebar. Team-defined
 * questions (owners manage them here, naming the instrument they
 * adapted), judged Yes/No/Unclear/NA per study with a study note.
 * Shared mode edits one team appraisal; independent mode shows only
 * your own judgments plus a count of teammates who appraised.
 * Appraisal is descriptive: the Report shows it for included
 * studies, and nothing here changes screening outcomes.
 */
export default function AppraisalCard({
  project,
  userId,
  recordId,
}: {
  project: Project;
  userId: string;
  recordId: string;
}) {
  const enabled = project.appraisal_enabled === true;
  const independent = project.appraisal_independent === true;
  const [available, setAvailable] = useState(true);
  const [isOwner, setIsOwner] = useState(false);
  const [questions, setQuestions] = useState<AppraisalQuestion[]>([]);
  const [judgments, setJudgments] = useState<AppraisalJudgment[]>([]);
  const [noteRow, setNoteRow] = useState<AppraisalNote | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [managing, setManaging] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [instrument, setInstrument] = useState(
    project.appraisal_instrument ?? ""
  );
  // Shown under the card header; updated when a preset is loaded.
  const [instrumentLabel, setInstrumentLabel] = useState(
    project.appraisal_instrument ?? ""
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [qRes, roleRes] = await Promise.all([
      supabase
        .from("appraisal_questions")
        .select("*")
        .eq("project_id", project.id)
        .order("position")
        .order("created_at"),
      supabase
        .from("project_members")
        .select("role")
        .eq("project_id", project.id)
        .eq("user_id", userId)
        .maybeSingle(),
    ]);
    if (qRes.error) {
      // Table missing until migration 0025 runs; card stays quiet.
      setAvailable(false);
      return;
    }
    setAvailable(true);
    setQuestions((qRes.data ?? []) as AppraisalQuestion[]);
    setIsOwner(roleRes.data?.role === "owner");
  }, [project.id, userId]);

  const loadRecord = useCallback(async () => {
    const supabase = createClient();
    const [jRes, nRes] = await Promise.all([
      supabase
        .from("appraisal_judgments")
        .select("*")
        .eq("project_id", project.id)
        .eq("record_id", recordId),
      supabase
        .from("appraisal_notes")
        .select("*")
        .eq("project_id", project.id)
        .eq("record_id", recordId),
    ]);
    if (jRes.error || nRes.error) return;
    setJudgments((jRes.data ?? []) as AppraisalJudgment[]);
    const notes = (nRes.data ?? []) as AppraisalNote[];
    const mine = independent
      ? (notes.find((n) => n.appraiser_id === userId) ?? null)
      : (notes.find((n) => n.appraiser_id === null) ?? null);
    setNoteRow(mine);
    setNoteDraft(mine?.note ?? "");
  }, [project.id, recordId, userId, independent]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enabled) load();
  }, [enabled, load]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enabled && available) loadRecord();
  }, [enabled, available, loadRecord]);

  const mine = judgments.filter((j) =>
    independent ? j.appraiser_id === userId : j.appraiser_id === null
  );
  const others = independent
    ? new Set(
        judgments
          .filter((j) => j.appraiser_id && j.appraiser_id !== userId)
          .map((j) => j.appraiser_id)
      ).size
    : 0;
  const myByQuestion = new Map(mine.map((j) => [j.question_id, j]));

  async function setVerdict(questionId: string, verdict: AppraisalVerdict) {
    setError(null);
    const supabase = createClient();
    const existing = myByQuestion.get(questionId);
    if (existing) {
      const { error: upErr } = await supabase
        .from("appraisal_judgments")
        .update({ verdict, updated_at: new Date().toISOString() })
        .eq("id", existing.id);
      if (upErr) {
        setError(upErr.message);
        return;
      }
      setJudgments((js) =>
        js.map((j) => (j.id === existing.id ? { ...j, verdict } : j))
      );
    } else {
      const { data, error: insErr } = await supabase
        .from("appraisal_judgments")
        .insert({
          project_id: project.id,
          record_id: recordId,
          question_id: questionId,
          appraiser_id: independent ? userId : null,
          verdict,
        })
        .select()
        .single();
      if (insErr) {
        setError(insErr.message);
        return;
      }
      setJudgments((js) => [...js, data as AppraisalJudgment]);
    }
  }

  async function saveNote() {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const text = noteDraft.trim();
    if (noteRow) {
      if (!text) {
        const { error: delErr } = await supabase
          .from("appraisal_notes")
          .delete()
          .eq("id", noteRow.id);
        if (delErr) setError(delErr.message);
        else setNoteRow(null);
      } else {
        const { error: upErr } = await supabase
          .from("appraisal_notes")
          .update({ note: text, updated_at: new Date().toISOString() })
          .eq("id", noteRow.id);
        if (upErr) setError(upErr.message);
        else setNoteRow({ ...noteRow, note: text });
      }
    } else if (text) {
      const { data, error: insErr } = await supabase
        .from("appraisal_notes")
        .insert({
          project_id: project.id,
          record_id: recordId,
          appraiser_id: independent ? userId : null,
          note: text,
        })
        .select()
        .single();
      if (insErr) setError(insErr.message);
      else setNoteRow(data as AppraisalNote);
    }
    setBusy(false);
  }

  async function addQuestion() {
    const label = newLabel.trim();
    if (!label) return;
    setBusy(true);
    const supabase = createClient();
    const { data, error: insErr } = await supabase
      .from("appraisal_questions")
      .insert({
        project_id: project.id,
        label,
        position: questions.length,
      })
      .select()
      .single();
    setBusy(false);
    if (insErr) {
      setError(insErr.message);
      return;
    }
    setQuestions((qs) => [...qs, data as AppraisalQuestion]);
    setNewLabel("");
  }

  async function deleteQuestion(q: AppraisalQuestion) {
    if (
      !window.confirm(
        `Delete "${q.label}"? Every recorded judgment for it across the team is removed with it.`
      )
    ) {
      return;
    }
    const supabase = createClient();
    const { error: delErr } = await supabase
      .from("appraisal_questions")
      .delete()
      .eq("id", q.id);
    if (delErr) {
      setError(delErr.message);
      return;
    }
    setQuestions((qs) => qs.filter((x) => x.id !== q.id));
    setJudgments((js) => js.filter((j) => j.question_id !== q.id));
  }

  async function moveQuestion(q: AppraisalQuestion, dir: -1 | 1) {
    const idx = questions.findIndex((x) => x.id === q.id);
    const swap = questions[idx + dir];
    if (!swap) return;
    const supabase = createClient();
    const next = [...questions];
    next[idx] = swap;
    next[idx + dir] = q;
    setQuestions(next);
    await Promise.all([
      supabase.from("appraisal_questions").update({ position: idx + dir }).eq("id", q.id),
      supabase.from("appraisal_questions").update({ position: idx }).eq("id", swap.id),
    ]);
  }

  async function saveInstrument() {
    setBusy(true);
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("projects")
      .update({ appraisal_instrument: instrument.trim() || null })
      .eq("id", project.id);
    setBusy(false);
    if (upErr) setError(upErr.message);
    else setInstrumentLabel(instrument.trim());
  }

  /** Append a preset's questions and name its instrument. */
  async function loadPreset(preset: AppraisalPreset) {
    if (
      questions.length > 0 &&
      !window.confirm(
        `Add the ${preset.questions.length} "${preset.name}" questions after your current ${questions.length}?`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data, error: insErr } = await supabase
      .from("appraisal_questions")
      .insert(
        preset.questions.map((q, i) => ({
          project_id: project.id,
          label: q.label,
          guidance: q.guidance,
          position: questions.length + i,
        }))
      )
      .select();
    if (insErr) {
      setBusy(false);
      setError(insErr.message);
      return;
    }
    const added = ((data ?? []) as AppraisalQuestion[]).sort(
      (a, b) => a.position - b.position
    );
    setQuestions((qs) => [...qs, ...added]);
    if (!instrument.trim()) {
      const { error: upErr } = await supabase
        .from("projects")
        .update({ appraisal_instrument: preset.instrument })
        .eq("id", project.id);
      if (!upErr) {
        setInstrument(preset.instrument);
        setInstrumentLabel(preset.instrument);
      }
    }
    setBusy(false);
  }

  if (!enabled || !available) return null;
  if (questions.length === 0 && !isOwner) return null;

  const answered = questions.filter((q) => myByQuestion.has(q.id)).length;
  // Your own running Kitchenham and Charters score for this study.
  let myScore = 0;
  let myMax = 0;
  for (const q of questions) {
    const v = myByQuestion.get(q.id)?.verdict;
    const pts = v ? VERDICT_SCORE[v] : null;
    if (pts === null) continue;
    myScore += pts;
    myMax += 1;
  }
  const scored = isScored(instrumentLabel || null);

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Appraisal
        </p>
        {isOwner && (
          <button
            onClick={() => setManaging(true)}
            className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            Manage
          </button>
        )}
      </div>
      {instrumentLabel && (
        <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">
          {instrumentLabel}
        </p>
      )}
      {questions.length === 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            No appraisal checklist yet. Start from a preset and edit it
            under Manage, or write your own questions there.
          </p>
          {APPRAISAL_PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => loadPreset(p)}
              disabled={busy}
              className="rounded-lg border border-zinc-300 px-2 py-1.5 text-left text-xs text-zinc-700 hover:border-teal-600 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
            >
              <span className="block font-medium">{p.name}</span>
              <span className="block text-zinc-500 dark:text-zinc-400">
                {p.questions.length} questions ·{" "}
                {p.refIds.map((id) => refById(id).cite).join(", ")}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {questions.map((q) => {
              const current = myByQuestion.get(q.id)?.verdict;
              return (
                <div key={q.id}>
                  <p
                    className="mb-1 text-[13px] leading-snug text-zinc-700 dark:text-zinc-300"
                    title={q.guidance ?? undefined}
                  >
                    {q.label}
                  </p>
                  <div className="flex gap-1">
                    {VERDICT_ORDER.map((v) => (
                      <button
                        key={v}
                        onClick={() => setVerdict(q.id, v)}
                        className={`rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
                          current === v
                            ? "border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600"
                            : "border-zinc-300 text-zinc-600 hover:border-zinc-500 dark:border-zinc-700 dark:text-zinc-400"
                        }`}
                        title={v === "na" ? "Not applicable" : v}
                      >
                        {verdictGlyph(v)}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 border-t border-zinc-100 pt-2 dark:border-zinc-800">
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Study note (limitations, context)"
              className="min-h-14 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            />
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {answered}/{questions.length} answered
                {scored && myMax > 0 && <> · score {myScore}/{myMax}</>}
                {independent && others > 0 && (
                  <> · {others} teammate{others === 1 ? "" : "s"} appraised</>
                )}
              </p>
              {(noteDraft.trim() !== (noteRow?.note ?? "")) && (
                <button onClick={saveNote} disabled={busy} className={btnSecondarySm}>
                  Save note
                </button>
              )}
            </div>
          </div>
        </>
      )}
      {error && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>
      )}

      {managing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
            <div className="max-h-[80vh] overflow-y-auto p-5">
              <h3 className="mb-1 font-serif font-semibold text-zinc-900 dark:text-zinc-50">
                Appraisal questions
              </h3>
              <p className="mb-3 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                Write the questions from the instrument your team chose
                and name it below; cite the instrument itself in your
                manuscript. Whether reviewers appraise independently or
                share one team appraisal is set in Project Settings.
                Deleting a question deletes its judgments team-wide.
              </p>
              <label className="mb-3 flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Instrument (shown on the Report)
                <div className="flex gap-2">
                  <input
                    {...noAutofill}
                    type="text"
                    value={instrument}
                    onChange={(e) => setInstrument(e.target.value)}
                    placeholder="e.g. MMAT 2018, adapted"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                  />
                  <button
                    onClick={saveInstrument}
                    disabled={busy}
                    className={btnSecondarySm}
                  >
                    Save
                  </button>
                </div>
              </label>
              <div className="flex flex-col gap-1.5">
                {questions.map((q, i) => (
                  <div
                    key={q.id}
                    className="flex items-center gap-2 rounded-lg border border-zinc-200 px-2 py-1.5 text-sm dark:border-zinc-800"
                  >
                    <span className="flex-1 text-zinc-800 dark:text-zinc-200">
                      {q.label}
                    </span>
                    <button
                      onClick={() => moveQuestion(q, -1)}
                      disabled={i === 0}
                      className="text-xs text-zinc-500 disabled:opacity-30"
                      aria-label="Move up"
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => moveQuestion(q, 1)}
                      disabled={i === questions.length - 1}
                      className="text-xs text-zinc-500 disabled:opacity-30"
                      aria-label="Move down"
                    >
                      ↓
                    </button>
                    <button
                      onClick={() => deleteQuestion(q)}
                      className="text-xs text-red-600 dark:text-red-400"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-col gap-1.5">
                <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Add a preset checklist
                </p>
                {APPRAISAL_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => loadPreset(p)}
                    disabled={busy}
                    className="rounded-lg border border-zinc-300 px-2 py-1.5 text-left text-xs text-zinc-700 hover:border-teal-600 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
                  >
                    <span className="block font-medium">
                      {p.name} ({p.questions.length} questions)
                    </span>
                    <span className="block text-zinc-500 dark:text-zinc-400">
                      {p.summary} Cite{" "}
                      {p.refIds.map((id) => refById(id).cite).join(" and ")}.
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  {...noAutofill}
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addQuestion();
                  }}
                  placeholder="New question"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                />
                <button
                  onClick={addQuestion}
                  disabled={busy || !newLabel.trim()}
                  className={btnSecondarySm}
                >
                  Add
                </button>
              </div>
              <div className="mt-4 flex justify-end">
                <button
                  onClick={() => setManaging(false)}
                  className={btnSecondarySm}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
