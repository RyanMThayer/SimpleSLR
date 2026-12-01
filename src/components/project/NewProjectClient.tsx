"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { parseEmails } from "@/lib/projectSettings";
import AiTermsNotice from "@/components/project/AiTermsNotice";
import { noAutofill } from "@/lib/ui";

/**
 * Optional review modules shown on the setup screen. Each writes one
 * boolean project column, saved separately so a database that lacks
 * the column (its migration not yet run) only loses that one setting.
 */
const OPTIONAL_MODULES: {
  column: string;
  title: string;
  description: string;
  migration: string;
}[] = [
  {
    column: "appraisal_enabled",
    title: "Source quality appraisal",
    description:
      "Rate the quality of each included study against a checklist, so the report can show how much weight each source carries.",
    migration: "0026_appraisal_toggle.sql",
  },
];

type Step = "form" | "creating" | "done";

export default function NewProjectClient({ userEmail }: { userEmail?: string | null }) {
  const router = useRouter();

  // Basics
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [objective, setObjective] = useState("");

  // AI
  const [ai, setAi] = useState(true);
  // The AI terms notice must be confirmed while AI is on.
  const [aiTermsOk, setAiTermsOk] = useState(false);

  // Team
  const [emailDraft, setEmailDraft] = useState("");
  const [emails, setEmails] = useState<string[]>([]);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [opinions, setOpinions] = useState<1 | 2>(1);

  // Optional modules, keyed by project column; all off by default.
  const [modules, setModules] = useState<Record<string, boolean>>({});

  // Submit
  const [step, setStep] = useState<Step>("form");
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);

  const me = userEmail?.trim().toLowerCase() ?? null;

  function addEmails() {
    const { valid, invalid } = parseEmails(emailDraft);
    const fresh = valid.filter((e) => e !== me && !emails.includes(e));
    if (valid.includes(me ?? "")) {
      setEmailError("You are added automatically as the owner.");
    } else if (invalid.length > 0) {
      setEmailError(`Not an email address: ${invalid.join(", ")}`);
    } else {
      setEmailError(null);
    }
    if (fresh.length > 0) setEmails((cur) => [...cur, ...fresh]);
    setEmailDraft(invalid.join(" "));
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || step !== "form" || (ai && !aiTermsOk)) return;
    // Pick up an address typed but not yet added.
    const pending = parseEmails(emailDraft).valid.filter(
      (x) => x !== me && !emails.includes(x)
    );
    const invitees = [...emails, ...pending];

    setStep("creating");
    setError(null);
    const supabase = createClient();
    const { data: id, error: createErr } = await supabase.rpc("create_project", {
      p_name: name.trim(),
    });
    if (createErr || !id) {
      setError(createErr?.message ?? "The review could not be created.");
      setStep("form");
      return;
    }
    const newId = id as string;
    setProjectId(newId);
    const out: string[] = [];

    // Settings. The base fields exist since 0001/0017; description and
    // ai_enabled need 0027, so retry without them if that has not run.
    const base: Record<string, unknown> = {
      research_objective: objective.trim() || null,
      required_opinions_ta: opinions,
      required_opinions_ft: opinions,
    };
    const full = {
      ...base,
      description: description.trim() || null,
      ai_enabled: ai,
    };
    const { error: upErr } = await supabase.from("projects").update(full).eq("id", newId);
    if (upErr) {
      const missingCol = /description|ai_enabled|column|schema cache/i.test(upErr.message);
      if (missingCol) {
        const { error: retryErr } = await supabase
          .from("projects")
          .update(base)
          .eq("id", newId);
        out.push(
          "The description and the AI setting were not saved because the database needs migration 0027_project_setup.sql. Run it in the Supabase SQL Editor, then set them in Project settings."
        );
        if (retryErr) out.push(`Some settings were not saved: ${retryErr.message}`);
      } else {
        out.push(`Some settings were not saved: ${upErr.message}`);
      }
    }

    if (ai) {
      // Log who confirmed the AI terms notice. Best effort: before
      // migration 0028 the columns do not exist and this is skipped.
      const { data: u } = await supabase.auth.getUser();
      if (u.user) {
        await supabase
          .from("projects")
          .update({
            ai_terms_acked_by: u.user.id,
            ai_terms_acked_at: new Date().toISOString(),
          })
          .eq("id", newId);
      }
    }

    for (const m of OPTIONAL_MODULES) {
      if (!modules[m.column]) continue;
      const { error: modErr } = await supabase
        .from("projects")
        .update({ [m.column]: true })
        .eq("id", newId);
      if (modErr) {
        out.push(
          `${m.title} was not turned on (${modErr.message}). If the database needs migration ${m.migration}, run it in the Supabase SQL Editor, then turn it on in Project settings.`
        );
      }
    }

    // Invites, one at a time so each gets its own result.
    for (const email of invitees) {
      try {
        const res = await fetch("/api/invite", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ projectId: newId, email }),
        });
        const data = await res.json().catch(() => null);
        if (!data || data.error) {
          out.push(`${email}: ${data?.error ?? "the invite could not be sent."}`);
        } else if (data.note && !data.emailSent) {
          out.push(`${email}: ${data.note}`);
        }
      } catch {
        out.push(`${email}: the invite could not be sent.`);
      }
    }

    if (out.length === 0) {
      router.push(`/projects/${newId}`);
      return;
    }
    setNotes(out);
    setStep("done");
  }

  const inputCls =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
  const labelCls =
    "flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300";
  const hintCls = "text-xs font-normal text-zinc-500 dark:text-zinc-400";
  const cardCls =
    "flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900";
  const primaryBtn =
    "rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300";
  const ghostBtn =
    "rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

  if (step === "done" && projectId) {
    return (
      <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-8">
        <div className={cardCls}>
          <h1 className="font-serif text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
            Review created
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            &ldquo;{name.trim()}&rdquo; is ready. A few things need a look:
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-zinc-700 dark:text-zinc-300">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <div>
            <button className={primaryBtn} onClick={() => router.push(`/projects/${projectId}`)}>
              Open the review
            </button>
          </div>
        </div>
      </main>
    );
  }

  const busy = step === "creating";

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-8">
      <div className="mb-6">
        <h1 className="font-serif text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Set up a new review
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Only the name is required. Everything here can be changed later in
          Project settings.
        </p>
      </div>

      <form onSubmit={create} className="flex flex-col gap-6">
        {/* 1. Basics */}
        <section className={cardCls} aria-labelledby="setup-basics">
          <SectionTitle id="setup-basics" n={1} title="The review" />
          <label className={labelCls}>
            Name
            <input
              {...noAutofill}
              name="slr-project-name"
              className={inputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Digital identity adoption in EU eGovernment"
              required
              autoFocus
              disabled={busy}
            />
          </label>
          <label className={labelCls}>
            <span>
              Description <span className={hintCls}>(optional)</span>
            </span>
            <textarea
              className={`${inputCls} min-h-16`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="One or two sentences so teammates know what this review is for, e.g. the course, thesis chapter or paper it feeds."
              disabled={busy}
            />
          </label>
          <label className={labelCls}>
            <span>
              Research objective <span className={hintCls}>(optional)</span>
            </span>
            <textarea
              className={`${inputCls} min-h-16`}
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="What the review sets out to find. The research questions and criteria come next, on the project page."
              disabled={busy}
            />
          </label>
        </section>

        {/* 2. AI */}
        <section className={cardCls} aria-labelledby="setup-ai">
          <SectionTitle id="setup-ai" n={2} title="AI assistance" />
          <Toggle
            checked={ai}
            onChange={setAi}
            disabled={busy}
            label={ai ? "AI features on" : "AI features off"}
            ariaLabel="AI features"
          />
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            {ai
              ? "The AI prescreen can suggest exclusions at title and abstract stage, and the AI pass can propose coded excerpts while reading. Every AI suggestion stays quarantined until a person accepts it, and each reviewer uses their own API key."
              : "No AI features appear anywhere in this review, for any member. Choose this when your course, supervisor or journal does not allow AI assisted screening, or when you want a fully manual protocol."}
          </p>
          {ai && (
            <>
              <AiTermsNotice />
              <label className="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-200">
                <input
                  type="checkbox"
                  checked={aiTermsOk}
                  onChange={(e) => setAiTermsOk(e.target.checked)}
                  disabled={busy}
                  className="mt-0.5 h-4 w-4 accent-teal-700"
                />
                <span>
                  I have read this and will check the terms for papers that are
                  not openly licensed before sending them to AI.
                </span>
              </label>
            </>
          )}
        </section>

        {/* 3. Team */}
        <section className={cardCls} aria-labelledby="setup-team">
          <SectionTitle id="setup-team" n={3} title="Team" />
          <div className={labelCls}>
            <span>
              Invite teammates <span className={hintCls}>(optional)</span>
            </span>
            <div className="flex gap-2">
              <input
                {...noAutofill}
                name="slr-invite-emails"
                className={inputCls}
                value={emailDraft}
                onChange={(e) => setEmailDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addEmails();
                  }
                }}
                placeholder="name@university.edu, paste several at once"
                disabled={busy}
                type="text"
                inputMode="email"
              />
              <button type="button" className={ghostBtn} onClick={addEmails} disabled={busy}>
                Add
              </button>
            </div>
            {emailError && (
              <span className="text-xs font-normal text-red-600 dark:text-red-400">
                {emailError}
              </span>
            )}
            <span className={hintCls}>
              Invitees join automatically the next time they sign in with that
              address. You also get an invite code to share once the review
              exists.
            </span>
          </div>
          {emails.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {emails.map((e) => (
                <li
                  key={e}
                  className="flex items-center gap-1 rounded-full bg-zinc-100 py-1 pl-3 pr-1 text-sm text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                >
                  {e}
                  <button
                    type="button"
                    onClick={() => setEmails((cur) => cur.filter((x) => x !== e))}
                    aria-label={`Remove ${e}`}
                    className="rounded-full px-1.5 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-800 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                    disabled={busy}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <fieldset className="flex flex-col gap-2" disabled={busy}>
            <legend className="mb-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Screening
            </legend>
            <Choice
              checked={opinions === 1}
              onSelect={() => setOpinions(1)}
              title="Single screening"
              body="One decision per record. Fastest; fine for a solo review or a scoping exercise."
            />
            <Choice
              checked={opinions === 2}
              onSelect={() => setOpinions(2)}
              title="Independent dual screening"
              body="Two reviewers decide each record without seeing each other's call; disagreements become conflicts to settle. This is what lets you report that screening was done independently by two reviewers."
            />
          </fieldset>
        </section>

        {/* 4. Optional modules */}
        <section className={cardCls} aria-labelledby="setup-modules">
          <SectionTitle id="setup-modules" n={4} title="Optional modules" />
          {OPTIONAL_MODULES.map((m) => (
            <div key={m.column} className="flex items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-medium text-zinc-800 dark:text-zinc-200">
                  {m.title}
                </p>
                <p className="text-sm text-zinc-600 dark:text-zinc-400">{m.description}</p>
              </div>
              <Toggle
                checked={!!modules[m.column]}
                onChange={(v) => setModules((cur) => ({ ...cur, [m.column]: v }))}
                disabled={busy}
                label=""
                ariaLabel={m.title}
              />
            </div>
          ))}
        </section>

        {error && (
          <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <Link href="/dashboard" className={ghostBtn}>
            Cancel
          </Link>
          <button type="submit" className={primaryBtn} disabled={busy || !name.trim() || (ai && !aiTermsOk)}
            title={ai && !aiTermsOk ? "Confirm the AI notice above, or turn AI off" : undefined}
          >
            {busy ? "Creating..." : "Create review"}
          </button>
        </div>
      </form>
    </main>
  );
}

function SectionTitle({ id, n, title }: { id: string; n: number; title: string }) {
  return (
    <h2
      id={id}
      className="flex items-center gap-2 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50"
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 font-sans text-xs text-zinc-50 dark:bg-teal-400 dark:text-teal-950">
        {n}
      </span>
      {title}
    </h2>
  );
}

function Toggle({
  checked,
  onChange,
  disabled,
  label,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
  ariaLabel?: string;
}) {
  return (
    <span className="inline-flex shrink-0 items-center gap-3 text-sm font-medium text-zinc-800 has-[:disabled]:opacity-50 dark:text-zinc-200">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel ?? label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed ${
          checked ? "bg-teal-700 dark:bg-teal-400" : "bg-zinc-300 dark:bg-zinc-700"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </button>
      {label && <span aria-hidden>{label}</span>}
    </span>
  );
}

function Choice({
  checked,
  onSelect,
  title,
  body,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  body: string;
}) {
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition-colors ${
        checked
          ? "border-teal-600 bg-teal-50 dark:border-teal-400 dark:bg-teal-950/40"
          : "border-zinc-200 hover:border-zinc-400 dark:border-zinc-800 dark:hover:border-zinc-600"
      }`}
    >
      <input type="radio" name="screening" checked={checked} onChange={onSelect} className="mt-1 accent-teal-700" />
      <span>
        <span className="block font-medium text-zinc-800 dark:text-zinc-200">{title}</span>
        <span className="block text-zinc-600 dark:text-zinc-400">{body}</span>
      </span>
    </label>
  );
}
