"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import ApiKeysCard from "@/components/project/ApiKeysCard";
import TeamCard from "@/components/project/TeamCard";
import type { Project } from "@/lib/types";
import { aiEnabled } from "@/lib/projectSettings";
import AiTermsNotice from "@/components/project/AiTermsNotice";
import OpenProjectCard from "@/components/project/OpenProjectCard";
import ZoteroCard from "@/components/project/ZoteroCard";
import SnowballRuleBar from "@/components/project/SnowballRuleBar";
import { noAutofill } from "@/lib/ui";

export default function SettingsClient({
  project,
  userId,
}: {
  project: Project;
  userId: string;
}) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  // PRISMA 2020 item 24 (migration 0029).
  const [registration, setRegistration] = useState(project.registration ?? "");
  const [protocolUrl, setProtocolUrl] = useState(project.protocol_url ?? "");
  // AI on/off for the whole project (migration 0027).
  const [ai, setAi] = useState(aiEnabled(project));
  const [savingAi, setSavingAi] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  // Terms notice shown before AI is turned on (migration 0028 logs it).
  const [termsOpen, setTermsOpen] = useState(false);
  // Owners manage settings; members see them read only.
  const [isOwner, setIsOwner] = useState(true);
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
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Independent screening: opinions required per record and stage.
  const [reqTa, setReqTa] = useState(project.required_opinions_ta ?? 1);
  const [reqFt, setReqFt] = useState(project.required_opinions_ft ?? 1);
  const [savingReq, setSavingReq] = useState(false);
  const [reqMsg, setReqMsg] = useState<string | null>(null);
  const independent = reqTa > 1 || reqFt > 1;
  // Quality appraisal: on/off (migration 0026) and shared vs one set
  // per reviewer (migration 0025).
  const [appraisalOn, setAppraisalOn] = useState(
    project.appraisal_enabled === true
  );
  const [appraisalInd, setAppraisalInd] = useState(
    project.appraisal_independent === true
  );
  const [savingAppraisal, setSavingAppraisal] = useState(false);
  const [appraisalMsg, setAppraisalMsg] = useState<string | null>(null);

  async function saveOpinions(nextTa: number, nextFt: number) {
    setSavingReq(true);
    setReqMsg(null);
    setError(null);
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("projects")
      .update({
        required_opinions_ta: nextTa,
        required_opinions_ft: nextFt,
      })
      .eq("id", project.id);
    setSavingReq(false);
    if (upErr) {
      setError(
        upErr.message.includes("required_opinions")
          ? "Run supabase/migrations/0017_independent_screening.sql in the Supabase SQL Editor first, then save again."
          : upErr.message
      );
      return;
    }
    setReqTa(nextTa);
    setReqFt(nextFt);
    setReqMsg("Saved. Screening queues follow the new rule on next load.");
  }

  async function saveAi(next: boolean) {
    setSavingAi(true);
    setAiMsg(null);
    setError(null);
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("projects")
      .update({ ai_enabled: next })
      .eq("id", project.id);
    setSavingAi(false);
    if (upErr) {
      setError(
        upErr.message.includes("ai_enabled")
          ? "Run supabase/migrations/0027_project_setup.sql in the Supabase SQL Editor first, then try again."
          : upErr.message
      );
      return;
    }
    if (next) {
      // Record who confirmed the terms notice. Best effort: a database
      // without 0028 keeps working, it just does not log this.
      await supabase
        .from("projects")
        .update({
          ai_terms_acked_by: userId,
          ai_terms_acked_at: new Date().toISOString(),
        })
        .eq("id", project.id);
    }
    setAi(next);
    setAiMsg(next ? "AI features are on." : "AI features are off for everyone in this review.");
  }

  async function saveAppraisal(
    patch: { appraisal_enabled?: boolean; appraisal_independent?: boolean },
    done: string
  ) {
    setSavingAppraisal(true);
    setAppraisalMsg(null);
    setError(null);
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("projects")
      .update(patch)
      .eq("id", project.id);
    setSavingAppraisal(false);
    if (upErr) {
      setError(
        upErr.message.includes("appraisal_")
          ? "Run supabase/migrations/0025_appraisal.sql and 0026_appraisal_toggle.sql in the Supabase SQL Editor first, then save again."
          : upErr.message
      );
      return;
    }
    if (patch.appraisal_enabled !== undefined) {
      setAppraisalOn(patch.appraisal_enabled);
    }
    if (patch.appraisal_independent !== undefined) {
      setAppraisalInd(patch.appraisal_independent);
    }
    setAppraisalMsg(done);
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    setError(null);
    const supabase = createClient();
    const patch: Record<string, string | null> = {
      name: name.trim() || project.name,
      description: description.trim() || null,
    };
    // Only send the 0029 columns when something is entered, so saving
    // the name keeps working on databases that predate the migration.
    if (registration.trim() || project.registration) {
      patch.registration = registration.trim() || null;
    }
    if (protocolUrl.trim() || project.protocol_url) {
      patch.protocol_url = protocolUrl.trim() || null;
    }
    const { error: upErr } = await supabase
      .from("projects")
      .update(patch)
      .eq("id", project.id);
    setSaving(false);
    if (upErr) {
      setError(
        upErr.message.includes("description")
          ? "Run supabase/migrations/0027_project_setup.sql in the Supabase SQL Editor first, then save again."
          : upErr.message.includes("registration") ||
              upErr.message.includes("protocol_url")
            ? "Run supabase/migrations/0029_audit_trail.sql in the Supabase SQL Editor first, then save again."
            : upErr.message
      );
      return;
    }
    setMessage("Saved. Reload other pages to see the changes.");
  }

  const inputCls =
    "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
  const labelCls =
    "flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300";

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <h1 className="mb-6 font-serif text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
        Project settings
      </h1>

      <div className="mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          The research objective and questions live on the project page. The
          search string and limits live on the Discovery page. The inclusion
          and exclusion criteria, the exclusion reasons, and the screening
          highlight keywords live in the screening room, next to where
          decisions get made.
        </p>
        {!isOwner && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Owner only: project settings can be changed by project owners.
          </p>
        )}
        <label className={labelCls}>
          Name
          <input
            {...noAutofill}
            name="slr-project-name"
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={!isOwner}
          />
        </label>
        <label className={labelCls}>
          Description
          <textarea
            {...noAutofill}
            name="slr-project-description"
            className={`${inputCls} min-h-16`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={!isOwner}
            placeholder="What this review is for, e.g. the course, thesis chapter or paper it feeds."
          />
        </label>
        <label className={labelCls}>
          Registration (PRISMA item 24a)
          <input
            {...noAutofill}
            name="slr-registration"
            className={inputCls}
            value={registration}
            onChange={(e) => setRegistration(e.target.value)}
            disabled={!isOwner}
            placeholder="e.g. OSF Registries, 10.17605/OSF.IO/XXXXX, or: not registered"
          />
        </label>
        <label className={labelCls}>
          Protocol link (PRISMA item 24b)
          <input
            {...noAutofill}
            type="url"
            name="slr-protocol-url"
            className={inputCls}
            value={protocolUrl}
            onChange={(e) => setProtocolUrl(e.target.value)}
            disabled={!isOwner}
            placeholder="https://... where the review protocol can be read, if it was published"
          />
        </label>
        <div className="flex items-center gap-3">
          <button
            onClick={save}
            disabled={saving || !isOwner}
            className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
          >
            {saving ? "Saving..." : "Save"}
          </button>
          {message && (
            <span className="text-sm text-emerald-600 dark:text-emerald-400">{message}</span>
          )}
        </div>
      </div>

      <TeamCard projectId={project.id} userId={userId} />

      <OpenProjectCard project={project} userId={userId} />

      <ZoteroCard projectId={project.id} userId={userId} />

      <div className="mb-6 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="mb-2 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50">
          Snowballing
        </h2>
        <SnowballRuleBar project={project} userId={userId} />
      </div>

      <div className="mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div>
          <h2 className="mb-1 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50">
            Independent screening
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            With independent screening on, every record needs the set number
            of opinions before the team outcome exists, and until then
            nobody sees anyone else&apos;s decision on it, anywhere.
            Agreement becomes the team decision; disagreement becomes a
            conflict any member can settle after discussion, with the
            settlement logged. Queues balance themselves: each reviewer sees
            what still needs an opinion they have not given, so with four
            reviewers and two opinions per record, each covers about half
            the stack. This is what lets the team write that records were
            screened independently by multiple reviewers.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Independent screening
          </span>
          <button
            onClick={() =>
              independent ? saveOpinions(1, 1) : saveOpinions(2, 2)
            }
            disabled={savingReq || !isOwner}
            role="switch"
            aria-checked={independent}
            className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${
              independent
                ? "bg-teal-700 dark:bg-teal-400"
                : "bg-zinc-300 dark:bg-zinc-700"
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all dark:bg-zinc-950 ${
                independent ? "left-[22px]" : "left-0.5"
              }`}
            />
          </button>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {independent
              ? "On: both stages default to 2 opinions; adjust per stage below."
              : "Off: classic single screening (1 opinion per record)."}
          </span>
        </div>
        {independent && (
          <div className="flex flex-wrap gap-6">
            <label className={labelCls}>
              Title/abstract: opinions per record
              <select
                value={reqTa}
                onChange={(e) => saveOpinions(Number(e.target.value), reqFt)}
                disabled={savingReq || !isOwner}
                className={inputCls}
              >
                {[1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelCls}>
              Full text: opinions per record
              <select
                value={reqFt}
                onChange={(e) => saveOpinions(reqTa, Number(e.target.value))}
                disabled={savingReq || !isOwner}
                className={inputCls}
              >
                {[1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {reqMsg && (
          <span className="text-sm text-emerald-600 dark:text-emerald-400">
            {reqMsg}
          </span>
        )}
      </div>

      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="mb-1 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50">
              AI assistance
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-300">
              When off, the AI prescreen and the AI pass are hidden for every
              member and the server refuses to run them. Suggestions already
              made stay where they are.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ai}
            aria-label="AI features"
            disabled={savingAi || !isOwner}
            onClick={() => (ai ? saveAi(false) : setTermsOpen(true))}
            className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              ai ? "bg-teal-700 dark:bg-teal-400" : "bg-zinc-300 dark:bg-zinc-700"
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                ai ? "translate-x-5" : ""
              }`}
            />
          </button>
        </div>
        {aiMsg && (
          <span className="text-sm text-emerald-600 dark:text-emerald-400">{aiMsg}</span>
        )}
        {termsOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4"
            onClick={() => setTermsOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Turn on AI features"
              onClick={(e) => e.stopPropagation()}
              className="flex w-full max-w-xl flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
            >
              <h2 className="font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                Turn on AI features?
              </h2>
              <AiTermsNotice />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTermsOpen(false)}
                  className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingAi}
                  onClick={async () => {
                    await saveAi(true);
                    setTermsOpen(false);
                  }}
                  className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
                >
                  I understand, turn on AI
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div>
          <h2 className="mb-1 font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50">
            Quality appraisal
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Assess the quality of each study you read in full, following
            Kitchenham and Charters (2007): answer a checklist Yes /
            Partly / No for each study and report a quality score on
            the Report page (PRISMA item 11). Owners load the starter
            checklist in the reading room (the Dybå and Dingsøyr
            criteria for IS and eGovernment studies, or MMAT for mixed
            methods) and can edit every question. Appraisal is descriptive and
            never changes screening outcomes. Turning it off hides it
            everywhere but keeps any judgments already recorded.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Quality appraisal
          </span>
          <button
            onClick={() => 
              saveAppraisal(
                { appraisal_enabled: !appraisalOn },
                appraisalOn
                  ? "Appraisal turned off. Recorded judgments are kept."
                  : "Appraisal turned on. Open the reading room to choose a checklist."
              )}
            disabled={savingAppraisal || !isOwner}
            role="switch"
            aria-checked={appraisalOn}
            aria-label="Quality appraisal"
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              appraisalOn
                ? "bg-teal-700 dark:bg-teal-400"
                : "bg-zinc-300 dark:bg-zinc-700"
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all dark:bg-zinc-950 ${
                appraisalOn ? "left-[22px]" : "left-0.5"
              }`}
            />
          </button>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {appraisalOn ? "On" : "Off"}
          </span>
        </div>
        {appraisalOn && (
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Independent appraisal
            </span>
            <button
              onClick={() => 
                  saveAppraisal(
                    { appraisal_independent: !appraisalInd },
                    "Saved. The reading room and Report follow the new mode on next load."
                  )}
              disabled={savingAppraisal || !isOwner}
              role="switch"
              aria-checked={appraisalInd}
              aria-label="Independent appraisal"
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                appraisalInd
                  ? "bg-teal-700 dark:bg-teal-400"
                  : "bg-zinc-300 dark:bg-zinc-700"
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all dark:bg-zinc-950 ${
                  appraisalInd ? "left-[22px]" : "left-0.5"
                }`}
              />
            </button>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {appraisalInd
                ? "On: each reviewer appraises on their own; the Report marks disagreements."
                : "Off: the team keeps one shared appraisal per study."}
            </span>
          </div>
        )}
        {appraisalMsg && (
          <span className="text-sm text-emerald-600 dark:text-emerald-400">
            {appraisalMsg}
          </span>
        )}
      </div>

      {ai && <ApiKeysCard />}

      {error && (
        <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
    </main>
  );
}
