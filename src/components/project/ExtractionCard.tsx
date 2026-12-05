"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { btnSecondarySm, noAutofill } from "@/lib/ui";
import { citeNarrative, refById } from "@/lib/references";
import {
  KIND_LABELS,
  missingPresetFields,
  presetFieldFor,
  formatValue,
  isAnswered,
  kindHasOptions,
  valueKey,
} from "@/lib/extraction";
import type {
  ExtractionField,
  ExtractionFieldKind,
  ExtractionStatus,
  ExtractionStep,
  ExtractionValue,
  ExtractionValueData,
  Project,
} from "@/lib/types";

type Member = { user_id: string; name: string };

const inputCls =
  "w-full rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-900 outline-none focus:border-teal-600 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
const chip = (on: boolean) =>
  `rounded-md border px-2 py-0.5 text-xs font-medium transition-colors ${
    on
      ? "border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600"
      : "border-zinc-300 text-zinc-600 hover:border-zinc-500 dark:border-zinc-700 dark:text-zinc-400"
  }`;
const linkBtn =
  "text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:hover:text-zinc-200";

/**
 * Data extraction card in the reading room sidebar, beside the
 * appraisal card. Owners define the form here (Manage), with an
 * eGovernment starter set. The mode comes from Project settings
 * (Kitchenham and Charters 2007, section 6.4.3): one extractor, an
 * extractor and a checker (the checker's edits are logged as
 * corrections), or independent extraction, where each reviewer fills
 * their own copy, the database hides the others' until you are done,
 * and the team settles a consensus value per field.
 */
export default function ExtractionCard({
  project,
  userId,
  recordId,
}: {
  project: Project;
  userId: string;
  recordId: string;
}) {
  const enabled = project.extraction_enabled === true;
  const mode = project.extraction_mode ?? "single";
  const independent = mode === "independent";
  const [available, setAvailable] = useState(true);
  const [isOwner, setIsOwner] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [fields, setFields] = useState<ExtractionField[]>([]);
  const [values, setValues] = useState<ExtractionValue[]>([]);
  const [statuses, setStatuses] = useState<ExtractionStatus[]>([]);
  const [pilotClosedAt, setPilotClosedAt] = useState(
    project.extraction_pilot_closed_at ?? null
  );
  const [managing, setManaging] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [fRes, mRes] = await Promise.all([
      supabase
        .from("extraction_fields")
        .select("*")
        .eq("project_id", project.id)
        .order("position")
        .order("created_at"),
      supabase
        .from("project_members")
        .select("user_id, role, profiles(display_name, email)")
        .eq("project_id", project.id),
    ]);
    if (fRes.error) {
      // Table missing until migration 0044 runs; card stays quiet.
      setAvailable(false);
      return;
    }
    setAvailable(true);
    setFields((fRes.data ?? []) as ExtractionField[]);
    type Row = {
      user_id: string;
      role: string;
      profiles:
        | { display_name: string | null; email: string | null }
        | { display_name: string | null; email: string | null }[]
        | null;
    };
    const rows = (mRes.data ?? []) as Row[];
    setMembers(
      rows.map((r) => {
        const p = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
        return {
          user_id: r.user_id,
          name: p?.display_name || p?.email || "Former member",
        };
      })
    );
    setIsOwner(rows.find((r) => r.user_id === userId)?.role === "owner");
  }, [project.id, userId]);

  const loadRecord = useCallback(async () => {
    const supabase = createClient();
    const [vRes, sRes] = await Promise.all([
      supabase
        .from("extraction_values")
        .select("*")
        .eq("project_id", project.id)
        .eq("record_id", recordId),
      supabase
        .from("extraction_status")
        .select("*")
        .eq("project_id", project.id)
        .eq("record_id", recordId),
    ]);
    if (vRes.error || sRes.error) return;
    setValues((vRes.data ?? []) as ExtractionValue[]);
    setStatuses((sRes.data ?? []) as ExtractionStatus[]);
  }, [project.id, recordId]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enabled) load();
  }, [enabled, load]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enabled && available) loadRecord();
  }, [enabled, available, loadRecord]);

  const nameOf = useCallback(
    (uid: string | null) =>
      (uid && members.find((m) => m.user_id === uid)?.name) || "Former member",
    [members]
  );

  const stepUsers = (step: ExtractionStep) =>
    statuses.filter((s) => s.step === step).map((s) => s.user_id);
  const extractedBy = stepUsers("extracted");
  const checkedBy = stepUsers("checked");
  const resolvedBy = stepUsers("resolved");
  const iAmDone = extractedBy.includes(userId);

  /** The rows this user is editing on the card. */
  const myExtractor = independent ? userId : null;
  const myRows = useMemo(() => {
    const m = new Map<string, ExtractionValue>();
    for (const v of values) {
      if (v.extractor_id === myExtractor) m.set(v.field_id, v);
    }
    return m;
  }, [values, myExtractor]);

  async function writeValue(
    fieldId: string,
    extractorId: string | null,
    value: ExtractionValueData,
    notReported: boolean,
    log?: "correction" | "resolution"
  ) {
    setError(null);
    const supabase = createClient();
    const existing = values.find(
      (v) => v.field_id === fieldId && v.extractor_id === extractorId
    );
    const before = existing
      ? { value: existing.value, not_reported: existing.not_reported }
      : null;
    const after = { value, not_reported: notReported };
    if (before && valueKey(before) === valueKey(after)) return;
    const now = new Date().toISOString();
    if (existing) {
      const { error: upErr } = await supabase
        .from("extraction_values")
        .update({
          value,
          not_reported: notReported,
          updated_by: userId,
          updated_at: now,
        })
        .eq("id", existing.id);
      if (upErr) {
        setError(upErr.message);
        return;
      }
      setValues((vs) =>
        vs.map((v) =>
          v.id === existing.id
            ? { ...v, value, not_reported: notReported, updated_by: userId, updated_at: now }
            : v
        )
      );
    } else {
      const { data, error: insErr } = await supabase
        .from("extraction_values")
        .insert({
          project_id: project.id,
          record_id: recordId,
          field_id: fieldId,
          extractor_id: extractorId,
          value,
          not_reported: notReported,
          updated_by: userId,
        })
        .select()
        .single();
      if (insErr) {
        setError(insErr.message);
        return;
      }
      setValues((vs) => [...vs, data as ExtractionValue]);
    }
    if (log) {
      await supabase.from("extraction_log").insert({
        project_id: project.id,
        record_id: recordId,
        field_id: fieldId,
        kind: log,
        before,
        after,
        changed_by: userId,
      });
    }
  }

  async function addStep(step: ExtractionStep) {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data, error: insErr } = await supabase
      .from("extraction_status")
      .insert({ project_id: project.id, record_id: recordId, user_id: userId, step })
      .select()
      .single();
    setBusy(false);
    if (insErr) {
      setError(insErr.message);
      return;
    }
    setStatuses((ss) => [...ss, data as ExtractionStatus]);
    // Finishing an independent extraction unlocks the others' values.
    if (step === "extracted" && independent) loadRecord();
  }

  async function reopen() {
    if (
      !window.confirm(
        "Reopen this study? Every done, checked and resolved mark for it is removed; recorded values are kept."
      )
    ) {
      return;
    }
    const supabase = createClient();
    const { error: delErr } = await supabase
      .from("extraction_status")
      .delete()
      .eq("project_id", project.id)
      .eq("record_id", recordId);
    if (delErr) setError(delErr.message);
    else loadRecord();
  }

  if (!enabled || !available) return null;
  if (fields.length === 0 && !isOwner) return null;

  // Checker mode: once someone else marked the study extracted, your
  // edits are corrections and land in the log.
  const correcting =
    mode === "checker" && extractedBy.length > 0 && !extractedBy.includes(userId);
  const locked = independent && iAmDone;
  const answered = fields.filter((f) => isAnswered(myRows.get(f.id))).length;
  const pilotOpen = !pilotClosedAt;

  let statusLine: React.ReactNode = null;
  let action: React.ReactNode = null;
  if (mode === "single") {
    if (extractedBy.length > 0) {
      statusLine = <>Extracted by {extractedBy.map(nameOf).join(", ")}</>;
    } else {
      action = (
        <button onClick={() => addStep("extracted")} disabled={busy || answered === 0} className={btnSecondarySm}>
          Mark extracted
        </button>
      );
    }
  } else if (mode === "checker") {
    if (extractedBy.length === 0) {
      action = (
        <button onClick={() => addStep("extracted")} disabled={busy || answered === 0} className={btnSecondarySm}>
          Mark extracted
        </button>
      );
    } else if (checkedBy.length === 0) {
      statusLine = <>Extracted by {extractedBy.map(nameOf).join(", ")}; waiting for a checker</>;
      if (!extractedBy.includes(userId)) {
        action = (
          <button onClick={() => addStep("checked")} disabled={busy} className={btnSecondarySm}>
            Mark checked
          </button>
        );
      }
    } else {
      statusLine = (
        <>
          Extracted by {extractedBy.map(nameOf).join(", ")}, checked by{" "}
          {checkedBy.map(nameOf).join(", ")}
        </>
      );
    }
  } else {
    const n = extractedBy.length;
    statusLine =
      resolvedBy.length > 0 ? (
        <>Resolved by {resolvedBy.map(nameOf).join(", ")}</>
      ) : (
        <>
          {n} {n === 1 ? "reviewer" : "reviewers"} done
          {iAmDone && n < 2 ? "; waiting for a second extractor" : ""}
        </>
      );
    if (!iAmDone) {
      action = (
        <button
          onClick={() => {
            if (
              window.confirm(
                "Mark your extraction of this study as done? Your values lock, and you can then see your teammates' values."
              )
            ) {
              addStep("extracted");
            }
          }}
          disabled={busy || answered === 0}
          className={btnSecondarySm}
        >
          Mark done
        </button>
      );
    } else if (n >= 2) {
      action = (
        <button onClick={() => setComparing(true)} className={btnSecondarySm}>
          {resolvedBy.length > 0 ? "Compare" : "Resolve"}
        </button>
      );
    }
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Extraction
        </p>
        {isOwner && (
          <button onClick={() => setManaging(true)} className={linkBtn}>
            Manage
          </button>
        )}
      </div>
      {fields.length === 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            No extraction form yet. Add the fields your review questions
            need under Manage, or start from the published IS dimensions
            below and adapt them.
          </p>
          <PresetButton
            existing={fields}
            busy={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const { added, error: insErr } = await insertPreset(project.id, []);
              setBusy(false);
              if (insErr) setError(insErr);
              else setFields(added);
            }}
          />
        </div>
      ) : (
        <>
          {pilotOpen && (
            <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">
              Pilot: extract a few studies, refine the fields, then
              finish the pilot under Manage.
            </p>
          )}
          {correcting && checkedBy.length === 0 && (
            <p className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">
              You are checking this study. Each value you change is
              logged as a correction.
            </p>
          )}
          {locked ? (
            <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1">
              {fields.map((f) => (
                <div key={f.id}>
                  <p className="text-[13px] leading-snug text-zinc-700 dark:text-zinc-300">
                    {f.label}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {formatValue(myRows.get(f.id)) || "—"}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex max-h-80 flex-col gap-2.5 overflow-y-auto pr-1">
              {fields.map((f) => (
                <FieldInput
                  key={f.id}
                  field={f}
                  row={myRows.get(f.id)}
                  onSave={(v, nr) =>
                    writeValue(
                      f.id,
                      myExtractor,
                      v,
                      nr,
                      correcting ? "correction" : undefined
                    )
                  }
                />
              ))}
            </div>
          )}
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-100 pt-2 dark:border-zinc-800">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {answered}/{fields.length} answered
              {statusLine && <> · {statusLine}</>}
              {isOwner && statuses.length > 0 && (
                <>
                  {" "}
                  ·{" "}
                  <button onClick={reopen} className={linkBtn}>
                    Reopen
                  </button>
                </>
              )}
            </p>
            {action}
          </div>
        </>
      )}
      {error && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>
      )}

      {managing && (
        <ManageFields
          project={project}
          fields={fields}
          setFields={setFields}
          pilotClosedAt={pilotClosedAt}
          onPilotClosed={setPilotClosedAt}
          onClose={() => setManaging(false)}
        />
      )}
      {comparing && (
        <CompareDialog
          fields={fields}
          values={values}
          extractors={extractedBy}
          nameOf={nameOf}
          resolved={resolvedBy.length > 0}
          busy={busy}
          onWrite={(fieldId, v, nr, log) => writeValue(fieldId, null, v, nr, log)}
          onResolve={() => addStep("resolved")}
          onClose={() => setComparing(false)}
        />
      )}
    </div>
  );
}

/** Append the eGovernment starter fields after the current ones. */
async function insertPreset(
  projectId: string,
  existing: ExtractionField[]
): Promise<{ added: ExtractionField[]; error: string | null }> {
  // Fields whose name is already on the form are skipped.
  const missing = missingPresetFields(existing);
  if (missing.length === 0) return { added: [], error: null };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("extraction_fields")
    .insert(
      missing.map((p, i) => ({
        project_id: projectId,
        label: p.label,
        definition: p.definition,
        kind: p.kind,
        options: p.options ?? [],
        position: existing.length + i,
      }))
    )
    .select();
  if (error) return { added: [], error: error.message };
  return {
    added: ((data ?? []) as ExtractionField[]).sort(
      (a, b) => a.position - b.position
    ),
    error: null,
  };
}

function PresetButton({
  existing,
  busy,
  onClick,
}: {
  existing: ExtractionField[];
  busy: boolean;
  onClick: () => void;
}) {
  const missing = missingPresetFields(existing).length;
  const cite = (id: string, where: string) => citeNarrative(refById(id), where);
  return (
    <button
      onClick={onClick}
      disabled={busy || missing === 0}
      className="rounded-lg border border-zinc-300 px-2 py-1.5 text-left text-xs text-zinc-700 hover:border-teal-600 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
    >
      <span className="block font-medium">IS literature review dimensions</span>
      <span className="block text-zinc-500 dark:text-zinc-400">
        The 14 dimensions of {cite("bandara2015", "Figure 2")} and a
        notes field from {cite("kitchenham2007", "section 6.4.2")}.{" "}
        {missing === 0
          ? "All of them are already on the form."
          : existing.length > 0
            ? `Adds the ${missing} not yet on the form.`
            : ""}
      </span>
    </button>
  );
}

/** Caret that shows or hides a field's definition. */
function Caret({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-expanded={open}
      aria-label={open ? "Hide definition" : "Show definition"}
      className="w-4 shrink-0 text-sm leading-5 text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
    >
      {/* One glyph turned, so open and closed are the same size; the
          same caret as the app's other menus. */}
      <span className={`inline-block transition-transform ${open ? "" : "-rotate-90"}`}>▾</span>
    </button>
  );
}

/** A field's definition, choices and, for starter fields, its source. */
function FieldDetails({ field }: { field: ExtractionField }) {
  const preset = presetFieldFor(field.label);
  return (
    <div className="mt-1 flex flex-col gap-0.5 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
      <p>{field.definition?.trim() || "No definition yet. Write one under Edit so every reviewer fills this field the same way."}</p>
      {field.options.length > 0 && <p>Choices: {field.options.join(", ")}</p>}
      {preset && (
        <p>
          Source: {citeNarrative(refById(preset.source.id), preset.source.where)}
        </p>
      )}
    </div>
  );
}

/** One form field; text kinds save when the input loses focus. */
function FieldInput({
  field,
  row,
  onSave,
}: {
  field: ExtractionField;
  row: ExtractionValue | undefined;
  onSave: (value: ExtractionValueData, notReported: boolean) => void;
}) {
  const nr = row?.not_reported ?? false;
  const v = row?.value ?? null;
  const [showDef, setShowDef] = useState(false);
  const textNow = typeof v === "string" || typeof v === "number" ? String(v) : "";
  const [draft, setDraft] = useState(textNow);
  // Follow the stored value when another study or a save changes it.
  const [seen, setSeen] = useState(textNow);
  if (seen !== textNow) {
    setSeen(textNow);
    setDraft(textNow);
  }

  const commitText = () => {
    if (draft === textNow) return;
    if (field.kind === "number") {
      const t = draft.trim();
      const num = Number(t.replace(",", "."));
      onSave(t === "" ? null : Number.isFinite(num) ? num : t, false);
    } else {
      onSave(draft.trim() === "" ? null : draft, false);
    }
  };

  let control: React.ReactNode;
  switch (field.kind) {
    case "long_text":
      control = (
        <textarea
          value={draft}
          disabled={nr}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitText}
          className={`${inputCls} min-h-14`}
        />
      );
      break;
    case "single":
      control = (
        <select
          value={typeof v === "string" ? v : ""}
          disabled={nr}
          onChange={(e) => onSave(e.target.value || null, false)}
          className={inputCls}
        >
          <option value="">—</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          {typeof v === "string" && v && !field.options.includes(v) && (
            <option value={v}>{v}</option>
          )}
        </select>
      );
      break;
    case "multi": {
      const picked = Array.isArray(v) ? v : [];
      control = (
        <div className="flex flex-wrap gap-1">
          {field.options.map((o) => {
            const on = picked.includes(o);
            return (
              <button
                key={o}
                disabled={nr}
                onClick={() =>
                  onSave(on ? picked.filter((x) => x !== o) : [...picked, o], false)
                }
                className={`${chip(on)} disabled:opacity-50`}
              >
                {o}
              </button>
            );
          })}
        </div>
      );
      break;
    }
    case "yes_no":
      control = (
        <div className="flex gap-1">
          {[true, false].map((b) => (
            <button
              key={String(b)}
              disabled={nr}
              onClick={() => onSave(v === b ? null : b, false)}
              className={`${chip(v === b)} disabled:opacity-50`}
            >
              {b ? "Yes" : "No"}
            </button>
          ))}
        </div>
      );
      break;
    default:
      control = (
        <input
          {...noAutofill}
          type="text"
          inputMode={field.kind === "number" ? "decimal" : undefined}
          value={draft}
          disabled={nr}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitText}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className={inputCls}
        />
      );
  }

  return (
    <div>
      <div className="mb-1 flex items-start justify-between gap-2">
        <div className="flex items-start gap-1">
          <Caret open={showDef} onClick={() => setShowDef((o) => !o)} />
          <p className="text-[13px] leading-snug text-zinc-700 dark:text-zinc-300">
            {field.label}
          </p>
        </div>
        <label className="flex shrink-0 items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
          <input
            type="checkbox"
            checked={nr}
            onChange={() => onSave(null, !nr)}
            className="accent-teal-700"
          />
          Not reported
        </label>
      </div>
      {showDef && (
        <p className="mb-1 pl-4 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
          {field.definition?.trim() ||
            "No definition yet. An owner can add one under Manage."}
        </p>
      )}
      {control}
    </div>
  );
}

function ManageFields({
  project,
  fields,
  setFields,
  pilotClosedAt,
  onPilotClosed,
  onClose,
}: {
  project: Project;
  fields: ExtractionField[];
  setFields: React.Dispatch<React.SetStateAction<ExtractionField[]>>;
  pilotClosedAt: string | null;
  onPilotClosed: (at: string) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<ExtractionField | "new" | null>(null);
  const [label, setLabel] = useState("");
  const [definition, setDefinition] = useState("");
  const [kind, setKind] = useState<ExtractionFieldKind>("text");
  const [options, setOptions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const toggleOpen = (id: string) =>
    setOpenIds((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  function startEdit(f: ExtractionField | "new") {
    setEditing(f);
    setLabel(f === "new" ? "" : f.label);
    setDefinition(f === "new" ? "" : (f.definition ?? ""));
    setKind(f === "new" ? "text" : f.kind);
    setOptions(f === "new" ? "" : f.options.join("\n"));
  }

  async function saveField() {
    if (!editing || !label.trim()) return;
    const opts = kindHasOptions(kind)
      ? options.split("\n").map((o) => o.trim()).filter(Boolean)
      : [];
    if (kindHasOptions(kind) && opts.length < 2) {
      setError("List at least two choices, one per line.");
      return;
    }
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const patch = {
      label: label.trim(),
      definition: definition.trim() || null,
      kind,
      options: opts,
    };
    if (editing === "new") {
      const { data, error: insErr } = await supabase
        .from("extraction_fields")
        .insert({ ...patch, project_id: project.id, position: fields.length })
        .select()
        .single();
      setBusy(false);
      if (insErr) return setError(insErr.message);
      setFields((fs) => [...fs, data as ExtractionField]);
    } else {
      const id = editing.id;
      const { error: upErr } = await supabase
        .from("extraction_fields")
        .update(patch)
        .eq("id", id);
      setBusy(false);
      if (upErr) return setError(upErr.message);
      setFields((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)));
    }
    setEditing(null);
  }

  async function deleteField(f: ExtractionField) {
    if (
      !window.confirm(
        `Delete "${f.label}"? Every value recorded for it across the team is removed with it.`
      )
    ) {
      return;
    }
    const supabase = createClient();
    const { error: delErr } = await supabase
      .from("extraction_fields")
      .delete()
      .eq("id", f.id);
    if (delErr) return setError(delErr.message);
    setFields((fs) => fs.filter((x) => x.id !== f.id));
  }

  async function move(f: ExtractionField, dir: -1 | 1) {
    const idx = fields.findIndex((x) => x.id === f.id);
    const swap = fields[idx + dir];
    if (!swap) return;
    const next = [...fields];
    next[idx] = swap;
    next[idx + dir] = f;
    setFields(next);
    const supabase = createClient();
    await Promise.all([
      supabase.from("extraction_fields").update({ position: idx + dir }).eq("id", f.id),
      supabase.from("extraction_fields").update({ position: idx }).eq("id", swap.id),
    ]);
  }

  async function addPreset() {
    const missing = missingPresetFields(fields).length;
    if (
      fields.length > 0 &&
      !window.confirm(
        `Add the ${missing} starter ${missing === 1 ? "field" : "fields"} not yet on the form after your current ${fields.length}?`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    const { added, error: insErr } = await insertPreset(project.id, fields);
    setBusy(false);
    if (insErr) return setError(insErr);
    setFields((fs) => [...fs, ...added]);
  }

  async function finishPilot() {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data, error: sErr } = await supabase
      .from("extraction_status")
      .select("record_id")
      .eq("project_id", project.id)
      .eq("step", "extracted");
    if (sErr) {
      setBusy(false);
      return setError(sErr.message);
    }
    const studies = new Set((data ?? []).map((r) => r.record_id)).size;
    if (
      !window.confirm(
        studies > 0
          ? `Finish the pilot? The Report will say the form was piloted on ${studies} ${studies === 1 ? "study" : "studies"}. Keep editing fields afterward only when you must, and re-check the pilot studies if you do.`
          : "No study has been marked extracted yet, so the Report will not mention a pilot. Finish anyway?"
      )
    ) {
      setBusy(false);
      return;
    }
    const at = new Date().toISOString();
    const { error: upErr } = await supabase
      .from("projects")
      .update({ extraction_pilot_closed_at: at, extraction_pilot_studies: studies })
      .eq("id", project.id);
    setBusy(false);
    if (upErr) return setError(upErr.message);
    onPilotClosed(at);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
        <div className="max-h-[80vh] overflow-y-auto p-5">
          <h3 className="mb-1 font-serif font-semibold text-zinc-900 dark:text-zinc-50">
            Extraction form
          </h3>
          <p className="mb-3 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
            Define each field so that every reviewer fills it the same
            way; the definitions are listed on the Report as the data
            items. How the team extracts (one extractor, extractor and
            checker, or independent) is set in Project Settings.
            Deleting a field deletes its values team-wide.
          </p>

          {editing ? (
            <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Field name
                <input
                  {...noAutofill}
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Definition
                <textarea
                  value={definition}
                  onChange={(e) => setDefinition(e.target.value)}
                  placeholder="What to record and how"
                  className="min-h-14 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Answer type
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as ExtractionFieldKind)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                >
                  {(Object.keys(KIND_LABELS) as ExtractionFieldKind[]).map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
              {kindHasOptions(kind) && (
                <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Choices, one per line
                  <textarea
                    value={options}
                    onChange={(e) => setOptions(e.target.value)}
                    className="min-h-20 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                  />
                </label>
              )}
              <div className="flex justify-end gap-2">
                <button onClick={() => setEditing(null)} className={btnSecondarySm}>
                  Cancel
                </button>
                <button
                  onClick={saveField}
                  disabled={busy || !label.trim()}
                  className={btnSecondarySm}
                >
                  Save field
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                {fields.map((f, i) => (
                  <div
                    key={f.id}
                    className="rounded-lg border border-zinc-200 px-2 py-1.5 text-sm dark:border-zinc-800"
                  >
                  <div className="flex items-center gap-2">
                    <Caret open={openIds.has(f.id)} onClick={() => toggleOpen(f.id)} />
                    <span className="flex-1 text-zinc-800 dark:text-zinc-200">
                      {f.label}
                      <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">
                        {KIND_LABELS[f.kind]}
                      </span>
                    </span>
                    <button
                      onClick={() => move(f, -1)}
                      disabled={i === 0}
                      className="text-xs text-zinc-500 disabled:opacity-30"
                      aria-label="Move up"
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => move(f, 1)}
                      disabled={i === fields.length - 1}
                      className="text-xs text-zinc-500 disabled:opacity-30"
                      aria-label="Move down"
                    >
                      ↓
                    </button>
                    <button onClick={() => startEdit(f)} className="text-xs text-zinc-600 dark:text-zinc-400">
                      Edit
                    </button>
                    <button
                      onClick={() => deleteField(f)}
                      className="text-xs text-red-600 dark:text-red-400"
                    >
                      Delete
                    </button>
                  </div>
                  {openIds.has(f.id) && (
                    <div className="pl-5">
                      <FieldDetails field={f} />
                    </div>
                  )}
                  </div>
                ))}
              </div>
              <div className="mt-3">
                <button onClick={() => startEdit("new")} className={btnSecondarySm}>
                  Add a field
                </button>
              </div>
              <div className="mt-4 flex flex-col gap-1.5">
                <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Add a starter form
                </p>
                <PresetButton existing={fields} busy={busy} onClick={addPreset} />
              </div>
              <div className="mt-4 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Pilot
                </p>
                {pilotClosedAt ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Finished on {new Date(pilotClosedAt).toLocaleDateString()}
                    {project.extraction_pilot_studies
                      ? `, after ${project.extraction_pilot_studies} studies`
                      : ""}
                    .
                  </p>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Extract a few studies with the draft form, compare
                      results, and adjust the fields. Then finish the
                      pilot so the Report can say so.
                    </p>
                    <button
                      onClick={finishPilot}
                      disabled={busy || fields.length === 0}
                      className={`${btnSecondarySm} shrink-0 whitespace-nowrap`}
                    >
                      Finish pilot
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
          {error && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>
          )}
          <div className="mt-4 flex justify-end">
            <button onClick={onClose} className={btnSecondarySm}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Independent extraction: each finished reviewer's value side by side
 * with the consensus value the team keeps. Choosing or editing a
 * consensus value where reviewers disagreed is logged as a
 * resolution.
 */
function CompareDialog({
  fields,
  values,
  extractors,
  nameOf,
  resolved,
  busy,
  onWrite,
  onResolve,
  onClose,
}: {
  fields: ExtractionField[];
  values: ExtractionValue[];
  extractors: string[];
  nameOf: (uid: string | null) => string;
  resolved: boolean;
  busy: boolean;
  onWrite: (
    fieldId: string,
    value: ExtractionValueData,
    notReported: boolean,
    log?: "resolution"
  ) => Promise<void>;
  onResolve: () => void;
  onClose: () => void;
}) {
  const rowsFor = (fieldId: string) =>
    extractors.map((u) => ({
      user: u,
      row: values.find((v) => v.field_id === fieldId && v.extractor_id === u),
    }));
  const finalFor = (fieldId: string) =>
    values.find((v) => v.field_id === fieldId && v.extractor_id === null);
  const disagrees = (fieldId: string) =>
    new Set(rowsFor(fieldId).map((r) => valueKey(r.row))).size > 1;

  const agreedOpen = fields.filter(
    (f) =>
      !disagrees(f.id) &&
      isAnswered(rowsFor(f.id)[0]?.row) &&
      !isAnswered(finalFor(f.id))
  );
  const openDisagreements = fields.filter(
    (f) => disagrees(f.id) && !isAnswered(finalFor(f.id))
  ).length;

  async function copyAgreed() {
    for (const f of agreedOpen) {
      const r = rowsFor(f.id)[0].row!;
      await onWrite(f.id, r.value, r.not_reported);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
        <div className="max-h-[80vh] overflow-y-auto p-5">
          <h3 className="mb-1 font-serif font-semibold text-zinc-900 dark:text-zinc-50">
            Compare extractions
          </h3>
          <p className="mb-3 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
            Each reviewer&apos;s values, then the consensus value the
            Report shows. Discuss disagreements and choose or write the
            consensus; each one is logged. Values that match can be
            copied in one step.
          </p>
          {agreedOpen.length > 0 && (
            <button onClick={copyAgreed} disabled={busy} className={`${btnSecondarySm} mb-3`}>
              Copy {agreedOpen.length} agreed{" "}
              {agreedOpen.length === 1 ? "value" : "values"}
            </button>
          )}
          <div className="flex flex-col gap-3">
            {fields.map((f) => {
              const rows = rowsFor(f.id);
              const differ = disagrees(f.id);
              const fin = finalFor(f.id);
              return (
                <div
                  key={f.id}
                  className="rounded-lg border border-zinc-200 p-2 dark:border-zinc-800"
                >
                  <p className="mb-1 text-sm font-medium text-zinc-800 dark:text-zinc-200">
                    {f.label}
                  </p>
                  <div className="mb-2 flex flex-col gap-1">
                    {rows.map(({ user, row }) => (
                      <div
                        key={user}
                        className={`flex items-start justify-between gap-2 rounded px-1.5 py-0.5 text-xs ${
                          differ
                            ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                            : "text-zinc-600 dark:text-zinc-400"
                        }`}
                      >
                        <span>
                          <span className="font-medium">{nameOf(user)}:</span>{" "}
                          {formatValue(row) || "—"}
                        </span>
                        {differ && row && isAnswered(row) && (
                          <button
                            onClick={() =>
                              onWrite(f.id, row.value, row.not_reported, "resolution")
                            }
                            className={linkBtn}
                          >
                            Use
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <FieldInput
                    field={{ ...f, label: "Consensus" }}
                    row={fin}
                    onSave={(v, nr) =>
                      onWrite(f.id, v, nr, differ ? "resolution" : undefined)
                    }
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex items-center justify-end gap-2">
            {!resolved && (
              <button
                onClick={() => {
                  onResolve();
                  onClose();
                }}
                disabled={busy || openDisagreements > 0}
                title={
                  openDisagreements > 0
                    ? "Set a consensus value for every disagreement first"
                    : undefined
                }
                className={btnSecondarySm}
              >
                Mark resolved
              </button>
            )}
            <button onClick={onClose} className={btnSecondarySm}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
