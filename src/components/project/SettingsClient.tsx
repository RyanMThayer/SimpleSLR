"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import ApiKeysCard from "@/components/project/ApiKeysCard";
import TeamCard from "@/components/project/TeamCard";
import type { ExtractionMode, Project } from "@/lib/types";
import { MODE_LABELS } from "@/lib/extraction";
import { aiEnabled } from "@/lib/projectSettings";
import AiTransparency from "@/components/project/AiTransparency";
import AiTermsNotice from "@/components/project/AiTermsNotice";
import OpenProjectCard from "@/components/project/OpenProjectCard";
import CalendarFeedCard from "@/components/project/CalendarFeedCard";
import ZoteroCard from "@/components/project/ZoteroCard";
import MendeleyCard from "@/components/project/MendeleyCard";
import ScheduleEditor from "@/components/project/ScheduleEditor";
import { resyncOpenProject } from "@/components/project/OpenProjectAutoSync";
import SnowballRuleBar from "@/components/project/SnowballRuleBar";
import DeleteReviewCard from "@/components/project/DeleteReviewCard";
import { noAutofill } from "@/lib/ui";
import Link from "next/link";
import { DEFAULT_PILOT_SIZE, PILOT_SIZES } from "@/lib/pilot";
import PilotSources from "@/components/project/PilotSources";
import MethodSources from "@/components/MethodSources";
import ResearchQuestionsCard from "@/components/project/protocol/ResearchQuestionsCard";
import SearchSetupEditor from "@/components/project/protocol/SearchSetupEditor";
import EligibilityCriteria from "@/components/project/protocol/EligibilityCriteria";
import HighlightingCard from "@/components/project/HighlightingCard";
import { hydrateConfig } from "@/lib/searchQuery";
import type { SearchConfig } from "@/lib/types";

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
  // Review updates: the previous version's included studies and
  // reports, for the flow diagram's "Previous studies" column (0041).
  const [prevStudies, setPrevStudies] = useState(
    project.previous_studies != null ? String(project.previous_studies) : ""
  );
  const [prevReports, setPrevReports] = useState(
    project.previous_reports != null ? String(project.previous_reports) : ""
  );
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
  // Which section is showing. Follows the URL hash (#ai, #team, ...)
  // so other pages can link straight to a section.
  const [tab, setTab] = useState<SectionId>("protocol");
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      // "#general" was this section's name before the protocol joined it.
      if (h === "general") setTab("protocol");
      else if (isSection(h)) setTab(h);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  function pick(id: SectionId) {
    setTab(id);
    window.history.replaceState(null, "", `#${id}`);
  }
  const [message, setMessage] = useState<string | null>(null);
  // Search setup, shared with the Discovery page's editor.
  const [searchConfig, setSearchConfig] = useState<SearchConfig>(() =>
    hydrateConfig(project.search_config)
  );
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

  // Pilot screening round: on/off and sample size (migration 0038).
  const [extractionOn, setExtractionOn] = useState(
    project.extraction_enabled === true
  );
  const [extractionMode, setExtractionMode] = useState<ExtractionMode>(
    project.extraction_mode ?? "single"
  );
  const [savingExtraction, setSavingExtraction] = useState(false);
  const [extractionMsg, setExtractionMsg] = useState<string | null>(null);

  const [pilotOn, setPilotOn] = useState(project.pilot_enabled === true);
  const [pilotSize, setPilotSize] = useState(
    project.pilot_size ?? DEFAULT_PILOT_SIZE
  );
  const [savingPilot, setSavingPilot] = useState(false);
  const [pilotMsg, setPilotMsg] = useState<string | null>(null);

  async function savePilot(
    patch: { pilot_enabled?: boolean; pilot_size?: number },
    done: string
  ) {
    setSavingPilot(true);
    setPilotMsg(null);
    setError(null);
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("projects")
      .update(patch)
      .eq("id", project.id);
    setSavingPilot(false);
    if (upErr) {
      setError(
        upErr.message.includes("pilot_")
          ? "Run supabase/migrations/0038_pilot_screening.sql in the Supabase SQL Editor first, then save again."
          : upErr.message
      );
      return;
    }
    if (patch.pilot_enabled !== undefined) setPilotOn(patch.pilot_enabled);
    if (patch.pilot_size !== undefined) setPilotSize(patch.pilot_size);
    setPilotMsg(done);
  }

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
    // Quotas decide which records count as screened, so OpenProject
    // progress follows the new rule straight away.
    resyncOpenProject(project.id);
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
    resyncOpenProject(project.id);
    setAppraisalMsg(done);
  }

  async function saveExtraction(
    patch: { extraction_enabled?: boolean; extraction_mode?: ExtractionMode },
    done: string
  ) {
    setSavingExtraction(true);
    setExtractionMsg(null);
    setError(null);
    const supabase = createClient();
    const { error: upErr } = await supabase
      .from("projects")
      .update(patch)
      .eq("id", project.id);
    setSavingExtraction(false);
    if (upErr) {
      setError(
        upErr.message.includes("extraction_")
          ? "Run supabase/migrations/0044_extraction.sql in the Supabase SQL Editor first, then save again."
          : upErr.message
      );
      return;
    }
    if (patch.extraction_enabled !== undefined) {
      setExtractionOn(patch.extraction_enabled);
    }
    if (patch.extraction_mode !== undefined) {
      setExtractionMode(patch.extraction_mode);
    }
    setExtractionMsg(done);
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    setError(null);
    const supabase = createClient();
    const patch: Record<string, string | number | null> = {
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
    // Likewise the 0041 columns.
    const count = (v: string) => {
      const n = parseInt(v, 10);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    if (prevStudies.trim() || project.previous_studies != null) {
      patch.previous_studies = count(prevStudies);
    }
    if (prevReports.trim() || project.previous_reports != null) {
      patch.previous_reports = count(prevReports);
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
          : upErr.message.includes("previous_")
            ? "Run supabase/migrations/0041_prisma2020.sql in the Supabase SQL Editor first, then save again."
          : upErr.message.includes("registration") ||
              upErr.message.includes("protocol_url")
            ? "Run supabase/migrations/0029_audit_trail.sql in the Supabase SQL Editor first, then save again."
            : upErr.message
      );
      return;
    }
    setMessage("Saved.");
  }

  const inputCls =
    "rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
  const labelCls =
    "flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300";
  const panel =
    "mb-6 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900";
  const h2 =
    "font-serif text-base font-semibold text-zinc-900 dark:text-zinc-50";
  const lead = "text-sm text-zinc-600 dark:text-zinc-300";
  const hint = "text-xs text-zinc-600 dark:text-zinc-400";
  const ok = "text-sm text-emerald-600 dark:text-emerald-400";

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-serif text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
          Project settings
        </h1>
        {!isOwner && (
          <p className={hint}>
            Read only: project settings can be changed by project owners.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-8">
        <nav
          aria-label="Settings sections"
          className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:sticky md:top-6 md:mx-0 md:w-48 md:shrink-0 md:flex-col md:overflow-visible md:pb-0"
        >
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => pick(s.id)}
              aria-current={tab === s.id ? "page" : undefined}
              className={`shrink-0 rounded-md px-3 py-2 text-left text-sm transition-colors ${
                tab === s.id
                  ? "bg-teal-50 font-medium text-teal-800 dark:bg-teal-950 dark:text-teal-200"
                  : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-900"
              }`}
            >
              {s.label}
              <span className="hidden text-xs font-normal text-zinc-500 md:block dark:text-zinc-400">
                {s.blurb}
              </span>
            </button>
          ))}
        </nav>

        <div className="min-w-0 flex-1">
          {error && (
            <p className="mb-6 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
              {error}
            </p>
          )}

          {/* Every section stays mounted so unsaved input and loaded
              integration state survive switching tabs. */}
          <section hidden={tab !== "protocol"} aria-label="Review protocol">
            <p className={`${lead} mb-6`}>
              The plan the team follows, in one place. Each part below is the
              same data, and the same editor, as on the page where it is used:
              a change made here shows there, and the other way around.
            </p>

            <div className={panel}>
              <div>
                <h2 className={h2}>About this review</h2>
                <p className={lead}>
                  The name and description appear on the dashboard and the
                  project page. Registration and protocol link are reported
                  under PRISMA 2020 item 24. For an update of an earlier review,
                  the previous version&apos;s counts add a &ldquo;Previous
                  studies&rdquo; column to the flow diagram.
                </p>
              </div>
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
                  className={`${inputCls} min-h-20`}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={!isOwner}
                  placeholder="What this review is for, e.g. the course, thesis chapter or paper it feeds."
                />
              </label>
              <div className="grid gap-4 lg:grid-cols-2">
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
                <label className={labelCls}>
                  Studies included in the previous version (review updates only)
                  <input
                    {...noAutofill}
                    type="number"
                    min={0}
                    name="slr-previous-studies"
                    className={inputCls}
                    value={prevStudies}
                    onChange={(e) => setPrevStudies(e.target.value)}
                    disabled={!isOwner}
                    placeholder="Leave empty for a new review"
                  />
                </label>
                <label className={labelCls}>
                  Reports of those studies
                  <input
                    {...noAutofill}
                    type="number"
                    min={0}
                    name="slr-previous-reports"
                    className={inputCls}
                    value={prevReports}
                    onChange={(e) => setPrevReports(e.target.value)}
                    disabled={!isOwner}
                    placeholder="Same as studies if left empty"
                  />
                </label>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={save}
                  disabled={saving || !isOwner}
                  className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
                {message && <span className={ok}>{message}</span>}
              </div>
            </div>

            <ProtocolGroup title="Research aim" usedOn="Project page" href={`/projects/${project.id}`}>
              <ResearchQuestionsCard
                projectId={project.id}
                initialObjective={project.research_objective}
                initialQuestions={project.research_question}
                canEdit={isOwner}
              />
            </ProtocolGroup>

            <ProtocolGroup title="Search strategy" usedOn="Discovery" href={`/projects/${project.id}/discovery`}>
              <SearchSetupEditor
                projectId={project.id}
                config={searchConfig}
                onConfigChange={setSearchConfig}
                readOnly={!isOwner}
              />
            </ProtocolGroup>

            <ProtocolGroup title="Eligibility criteria" usedOn="Screening room" href={`/projects/${project.id}/screen`}>
              <div className={panel}>
                <p className={lead}>
                  The exclusion criteria are the exclusion reasons: each one
                  is an exclude button and hotkey in the screening room, and
                  the reasons the PRISMA diagram counts at full text.
                </p>
                <EligibilityCriteria
                  projectId={project.id}
                  initialInclusion={project.inclusion_criteria}
                  isOwner={isOwner}
                />
              </div>
            </ProtocolGroup>

            <ProtocolGroup title="Highlight keywords" usedOn="Screening room" href={`/projects/${project.id}/screen`}>
              <div className={panel}>
                <p className={lead}>
                  Marked in titles and abstracts while screening: include
                  terms in green, exclude terms in red. A reading aid only;
                  they never decide a record.
                </p>
                <HighlightingCard project={project} alwaysOpen canEdit={isOwner} />
              </div>
            </ProtocolGroup>

            {isOwner && (
              <DeleteReviewCard projectId={project.id} projectName={project.name} />
            )}
          </section>

          <section hidden={tab !== "team"} aria-label="Team">
            <TeamCard projectId={project.id} userId={userId} />
            <ScheduleEditor project={project} userId={userId} isOwner={isOwner} />
          </section>

          <section hidden={tab !== "screening"} aria-label="Screening">
            <div className={panel}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className={h2}>Pilot screening round</h2>
                  <p className={lead}>
                    Before full screening, every reviewer screens the same
                    random sample on their own. The team compares decisions
                    and agreement, then refines the criteria.
                  </p>
                </div>
                <Switch
                  on={pilotOn}
                  label="Pilot screening round"
                  disabled={savingPilot || !isOwner}
                  onClick={() =>
                    savePilot(
                      { pilot_enabled: !pilotOn },
                      pilotOn
                        ? "Pilot turned off. Recorded pilot rounds are kept."
                        : "Pilot turned on. Start the first round on the pilot page."
                    )
                  }
                />
              </div>
              {pilotOn && (
                <div className="flex flex-wrap items-end justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                  <label className={labelCls}>
                    Records per round
                    <select
                      value={pilotSize}
                      onChange={(e) =>
                        savePilot(
                          { pilot_size: Number(e.target.value) },
                          "Saved. The next round draws this many records."
                        )
                      }
                      disabled={savingPilot || !isOwner}
                      className={inputCls}
                    >
                      {(PILOT_SIZES as readonly number[]).includes(pilotSize)
                        ? null
                        : <option value={pilotSize}>{pilotSize}</option>}
                      {PILOT_SIZES.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Link
                    href={`/projects/${project.id}/pilot`}
                    className="text-sm font-medium text-teal-700 underline-offset-4 hover:underline dark:text-teal-400"
                  >
                    Open the pilot round &rarr;
                  </Link>
                </div>
              )}
              <More>
                An owner draws a random sample of records (20 to 50 is
                typical). Each reviewer screens it blind: other
                reviewers&apos; decisions stay hidden until you have decided
                every record in the round, or an owner closes it. The pilot
                page then shows the decisions side by side with Cohen&apos;s
                kappa (Fleiss&apos; kappa for three or more reviewers) and
                raw agreement. Refine the criteria and run another round on
                a fresh sample if agreement is low. Pilot decisions are kept
                apart from the main screening: they never count toward the
                PRISMA flow, and pilot records are screened again in the
                main round. The Report includes a methods sentence for the
                closed rounds.
              </More>
              <PilotSources />
              {pilotMsg && <span className={ok}>{pilotMsg}</span>}
            </div>

            <div className={panel}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className={h2}>Independent screening</h2>
                  <p className={lead}>
                    Each record needs more than one reviewer&apos;s opinion,
                    and nobody sees the others&apos; decisions until it has
                    them.
                  </p>
                </div>
                <Switch
                  on={independent}
                  label="Independent screening"
                  disabled={savingReq || !isOwner}
                  onClick={() =>
                    independent ? saveOpinions(1, 1) : saveOpinions(2, 2)
                  }
                />
              </div>
              <p className={hint}>
                {independent
                  ? "On: both stages default to 2 opinions; adjust per stage below."
                  : "Off: classic single screening (1 opinion per record)."}
              </p>
              {independent && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className={labelCls}>
                    Title/abstract: opinions per record
                    <select
                      value={reqTa}
                      onChange={(e) =>
                        saveOpinions(Number(e.target.value), reqFt)
                      }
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
                      onChange={(e) =>
                        saveOpinions(reqTa, Number(e.target.value))
                      }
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
              <More>
                Agreement becomes the team decision; disagreement becomes a
                conflict any member can settle after discussion, with the
                settlement logged. Queues balance themselves: each reviewer
                sees what still needs an opinion they have not given, so
                with four reviewers and two opinions per record, each
                covers about half the stack. This is what lets the team
                write that records were screened independently by multiple
                reviewers.
              </More>
              <MethodSources sources={[{ id: "waffenschmidt2019" }]} />
              {reqMsg && <span className={ok}>{reqMsg}</span>}
            </div>

            <div className={panel}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className={h2}>Quality appraisal</h2>
                  <p className={lead}>
                    Score each full-text study against a quality
                    checklist.
                  </p>
                </div>
                <Switch
                  on={appraisalOn}
                  label="Quality appraisal"
                  disabled={savingAppraisal || !isOwner}
                  onClick={() =>
                    saveAppraisal(
                      { appraisal_enabled: !appraisalOn },
                      appraisalOn
                        ? "Appraisal turned off. Recorded judgments are kept."
                        : "Appraisal turned on. Open the reading room to choose a checklist."
                    )
                  }
                />
              </div>
              {appraisalOn && (
                <div className="flex items-start justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                  <div>
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                      Independent appraisal
                    </p>
                    <p className={hint}>
                      {appraisalInd
                        ? "On: each reviewer appraises on their own; the Report marks disagreements."
                        : "Off: the team keeps one shared appraisal per study."}
                    </p>
                  </div>
                  <Switch
                    on={appraisalInd}
                    label="Independent appraisal"
                    disabled={savingAppraisal || !isOwner}
                    onClick={() =>
                      saveAppraisal(
                        { appraisal_independent: !appraisalInd },
                        "Saved. The reading room and Report follow the new mode on next load."
                      )
                    }
                  />
                </div>
              )}
              <More>
                Answer a checklist Yes / Partly / No for each study and
                report a quality score on the Report page (PRISMA item 11).
                Owners load the starter checklist in the reading room (the
                Dybå and Dingsøyr criteria for IS and eGovernment studies,
                or MMAT for mixed methods) and can edit every question.
                Appraisal is descriptive and never changes screening
                outcomes. Turning it off hides it everywhere but keeps any
                judgments already recorded.
              </More>
              <MethodSources
                sources={[
                  { id: "kitchenham2007", where: "Section 6.3" },
                  { id: "dyba2008", where: "the IS and eGovernment checklist" },
                  { id: "hong2018", where: "the mixed methods checklist" },
                ]}
              />
              {appraisalMsg && <span className={ok}>{appraisalMsg}</span>}
            </div>

            <div className={panel}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className={h2}>Data extraction</h2>
                  <p className={lead}>
                    Record the characteristics of each included study on
                    a form the team defines.
                  </p>
                </div>
                <Switch
                  on={extractionOn}
                  label="Data extraction"
                  disabled={savingExtraction || !isOwner}
                  onClick={() =>
                    saveExtraction(
                      { extraction_enabled: !extractionOn },
                      extractionOn
                        ? "Data extraction turned off. Recorded values are kept."
                        : "Data extraction turned on. Open the reading room to set up the form."
                    )
                  }
                />
              </div>
              {extractionOn && (
                <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
                  <label className={labelCls}>
                    Who extracts
                    <select
                      value={extractionMode}
                      onChange={(e) =>
                        saveExtraction(
                          { extraction_mode: e.target.value as ExtractionMode },
                          "Saved. The reading room and Report follow the new mode on next load."
                        )
                      }
                      disabled={savingExtraction || !isOwner}
                      className={inputCls}
                    >
                      {(Object.keys(MODE_LABELS) as ExtractionMode[]).map((m) => (
                        <option key={m} value={m}>
                          {MODE_LABELS[m]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className={`${hint} mt-2`}>
                    {extractionMode === "single"
                      ? "One reviewer fills in the form for each study."
                      : extractionMode === "checker"
                        ? "One reviewer extracts and a second reviewer checks; the checker's changes are logged as corrections."
                        : "Two or more reviewers extract on their own and cannot see each other's values until they finish; the team then agrees on a consensus value for each disagreement."}
                  </p>
                </div>
              )}
              <More>
                Owners set up the form in the reading room. The fields
                follow the review questions; domain fields such as country
                or government level are added there. A starter form
                reproduces the 14 dimensions Bandara et al. propose for IS
                literature reviews, plus a notes field, for the team to
                adapt. Give each field a definition so that reviewers fill
                it the same way. Pilot
                the form on a few studies, adjust it, and mark the pilot
                finished. The Report shows a characteristics table of the
                included studies with a CSV export, lists the fields as
                data items, and describes the process, including
                agreement between independent extractors. Turning
                extraction off hides it everywhere but keeps any values
                already recorded.
              </More>
              <MethodSources
                sources={[
                  { id: "kitchenham2007", where: "Section 6.4" },
                  { id: "page2021", where: "items 9, 10 and 17" },
                  { id: "bandara2015", where: "Figure 2, the starter form" },
                ]}
              />
              {extractionMsg && <span className={ok}>{extractionMsg}</span>}
            </div>

            <div className={panel}>
              <div>
                <h2 className={h2}>Snowballing</h2>
                <p className={lead}>
                  When the team stops following references and citations.
                </p>
              </div>
              <SnowballRuleBar project={project} userId={userId} />
              <MethodSources sources={[{ id: "wohlin2014" }]} />
            </div>
          </section>

          <section hidden={tab !== "ai"} aria-label="AI">
            <div className={panel}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className={h2}>AI assistance</h2>
                  <p className={lead}>
                    When off, the AI prescreen and the AI pass are hidden for
                    every member and the server refuses to run them.
                    Suggestions already made stay where they are.
                  </p>
                </div>
                <Switch
                  on={ai}
                  label="AI features"
                  disabled={savingAi || !isOwner}
                  onClick={() => (ai ? saveAi(false) : setTermsOpen(true))}
                />
              </div>
              {aiMsg && <span className={ok}>{aiMsg}</span>}
            </div>
            {ai && <ApiKeysCard />}
            <AiTransparency project={project} />
          </section>

          <section hidden={tab !== "integrations"} aria-label="Integrations">
            <OpenProjectCard project={project} userId={userId} />
            <CalendarFeedCard projectId={project.id} />
            <ZoteroCard projectId={project.id} userId={userId} />
            <MendeleyCard projectId={project.id} userId={userId} />
          </section>
        </div>
      </div>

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
    </main>
  );
}

const SECTIONS = [
  { id: "protocol", label: "Review protocol", blurb: "Questions, search, criteria" },
  { id: "team", label: "Team", blurb: "Members, roles, schedule" },
  { id: "screening", label: "Screening", blurb: "Pilot, reviewers, appraisal, extraction" },
  { id: "ai", label: "AI", blurb: "Settings, prompts, disclosure" },
  { id: "integrations", label: "Integrations", blurb: "OpenProject, Zotero, Mendeley" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

function isSection(v: string): v is SectionId {
  return SECTIONS.some((s) => s.id === v);
}

function Switch({
  on,
  label,
  disabled,
  onClick,
}: {
  on: boolean;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
        on ? "bg-teal-700 dark:bg-teal-400" : "bg-zinc-300 dark:bg-zinc-700"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform dark:bg-zinc-950 ${
          on ? "translate-x-5" : ""
        }`}
      />
    </button>
  );
}

/** Longer explanation, folded away so the card reads at a glance. */
function More({ children }: { children: ReactNode }) {
  return (
    <details className="group text-sm text-zinc-600 dark:text-zinc-300">
      <summary className="cursor-pointer select-none text-xs font-medium text-teal-700 hover:underline dark:text-teal-400">
        How this works
      </summary>
      <p className="mt-2">{children}</p>
    </details>
  );
}

/**
 * One part of the review protocol, with a link to the page where the
 * same data is used.
 */
function ProtocolGroup({
  title,
  usedOn,
  href,
  children,
}: {
  title: string;
  usedOn: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <div className="mb-6">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
          {title}
        </p>
        <Link
          href={href}
          className="text-xs text-teal-700 underline-offset-4 hover:underline dark:text-teal-400"
        >
          Also on: {usedOn} &rarr;
        </Link>
      </div>
      {children}
    </div>
  );
}
