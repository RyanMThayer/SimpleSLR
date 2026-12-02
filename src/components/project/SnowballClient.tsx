"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { card } from "@/lib/ui";
import { awaitingTeammates, requiredFor, settledOutcome } from "@/lib/outcomes";
import AwaitingNote from "@/components/project/AwaitingNote";
import { fetchResolutions, resKey } from "@/lib/resolutions";
import SnowballMap from "@/components/project/SnowballMap";
import SnowballRuleBar from "@/components/project/SnowballRuleBar";
import { snowballStatus } from "@/lib/openproject/progress";
import { snowballProgress, snowballRuleOf, type SnowballRule } from "@/lib/snowballRule";
import { authorTokens, normalizeDoi, normalizeTitle, sharesAuthor } from "@/lib/normalize";
import { parseRis } from "@/lib/ris";
import { parseBibtex } from "@/lib/bibtex";
import { parseCsv, guessMapping, rowsToRefs } from "@/lib/csv";
import {
  fetchCiting,
  fetchReferenced,
  isOpenAlexBusy,
  resolveWorks,
  type OpenAlexBusyError,
  shortId,
  workKind,
  workToRef,
  type OaWork,
} from "@/lib/openalex";
import { findMissingAbstracts, plausibleAbstract } from "@/lib/abstracts";
import type { ParsedRef, Project, RecordRow } from "@/lib/types";

type Direction = "backward" | "forward";

type Candidate = {
  key: string; // OpenAlex short id
  ref: ParsedRef;
  citedBy: number;
  /** Probable non journal-article kind ("preprint", "report", ...). */
  kind: string | null;
  sources: { seedId: string; seed: string; dir: Direction }[];
  existing: boolean;
  selected: boolean;
};

type CorpusKey = {
  id: string;
  status: string;
  duplicate_of: string | null;
  norm_doi: string | null;
  norm_title: string | null;
  authors: string | null;
  year: number | null;
};

/**
 * Import-time dedup state carrying record ids, so a candidate that
 * matches an EXISTING record can point its provenance link at that
 * record's keeper. This is what lets the citation map draw a paper
 * found by several seeds as one node with an edge from each of them;
 * before, the link died with the duplicate row and overlap never
 * showed. Newly imported rows join the maps with a null id (a
 * within-batch twin has no keeper and needs no extra link).
 */
function buildDedupState(corpus: CorpusKey[]) {
  const byId = new Map(corpus.map((k) => [k.id, k]));
  const dois = new Map<string, string | null>();
  type TitleInfo = {
    id: string | null;
    tokens: Set<string>;
    year: number | null;
  };
  const titles = new Map<string, TitleInfo[]>();
  corpus.forEach((k) => {
    if (k.norm_doi) {
      const cur = dois.get(k.norm_doi);
      const curIsDup = cur ? byId.get(cur)?.status === "duplicate" : true;
      if (!dois.has(k.norm_doi) || (curIsDup && k.status !== "duplicate")) {
        dois.set(k.norm_doi, k.id);
      }
    }
    if (k.norm_title) {
      const list = titles.get(k.norm_title) ?? [];
      list.push({ id: k.id, tokens: authorTokens(k.authors), year: k.year });
      titles.set(k.norm_title, list);
    }
  });
  const keeperOf = (id: string | null): string | null => {
    if (!id) return null;
    let rec = byId.get(id);
    for (let hop = 0; rec && rec.status === "duplicate" && hop < 8; hop++) {
      const next = rec.duplicate_of ? byId.get(rec.duplicate_of) : undefined;
      if (!next || next.id === rec.id) break;
      rec = next;
    }
    return rec && rec.status !== "duplicate" ? rec.id : null;
  };
  return { dois, titles, keeperOf };
}

export default function SnowballClient({
  project,
  userId,
}: {
  project: Project;
  userId: string;
}) {
  const projectId = project.id;
  const [seeds, setSeeds] = useState<RecordRow[] | null>(null);
  const [awaitingCount, setAwaitingCount] = useState(0);
  // Seeds whose backward or forward search is done (or marked done),
  // for the snowballing progress figure.
  const [searchedSeeds, setSearchedSeeds] = useState<Set<string>>(new Set());
  const [selectedSeeds, setSelectedSeeds] = useState<Set<string>>(new Set());
  // Stopping rule and the progress measured against it.
  const [rule, setRule] = useState<SnowballRule>(() => snowballRuleOf(project));
  const [ruleProgress, setRuleProgress] = useState<{ pct: number; summary: string } | null>(null);
  const [seedRounds, setSeedRounds] = useState<Map<string, number>>(new Map());
  const scopedOnce = useRef(false);
  const [dirBack, setDirBack] = useState(true);
  const [dirFwd, setDirFwd] = useState(true);
  const [fwdNewest, setFwdNewest] = useState(true);
  const [candSort, setCandSort] = useState<"year" | "cited">("year");
  const [corpus, setCorpus] = useState<CorpusKey[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  // Seeds OpenAlex was too busy to answer for; offered for a retry
  // that adds to the current candidates instead of replacing them.
  const [laterSeeds, setLaterSeeds] = useState<RecordRow[]>([]);
  const [busyInfo, setBusyInfo] = useState<OpenAlexBusyError | null>(null);
  const candMapRef = useRef(
    new Map<string, { work: OaWork; sources: Candidate["sources"] }>()
  );
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Per seed file import (Scopus / WoS references or cited-by exports)
  const [fileSeed, setFileSeed] = useState<RecordRow | null>(null);
  const [fiDir, setFiDir] = useState<Direction>("backward");
  const [fiRefs, setFiRefs] = useState<ParsedRef[] | null>(null);
  const [fiName, setFiName] = useState("");
  const [fiError, setFiError] = useState<string | null>(null);
  const [fiBusy, setFiBusy] = useState(false);
  const fiInputRef = useRef<HTMLInputElement | null>(null);
  // Manual single-reference entry (for Scopus "secondary documents"
  // and other references no database will export)
  const [mTitle, setMTitle] = useState("");
  const [mAuthors, setMAuthors] = useState("");
  const [mYear, setMYear] = useState("");
  const [mDoi, setMDoi] = useState("");
  const [mNote, setMNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    // Webster and Watson: the seed pool is the included set, meaning
    // papers that survived full text screening, not everything that
    // merely passed title/abstract.
    const byStage = async (stage: string) => {
      const map = new Map<string, { decision: string }[]>();
      for (let from = 0; ; from += 1000) {
        const { data, error: dErr } = await supabase
          .from("screening_decisions")
          .select("record_id, decision")
          .eq("project_id", projectId)
          .eq("stage", stage)
          .range(from, from + 999);
        if (dErr) throw new Error(dErr.message);
        (data ?? []).forEach((d) => {
          const list = map.get(d.record_id) ?? [];
          list.push(d);
          map.set(d.record_id, list);
        });
        if (!data || data.length < 1000) break;
      }
      return map;
    };
    let includeIds: string[];
    try {
      const taByRecord = await byStage("title_abstract");
      const ftByRecord = await byStage("full_text");
      // Seeds must be SETTLED includes at both stages (quota reached
      // or conflict resolved), never records still under blind review.
      const resMap = await fetchResolutions(supabase, projectId);
      const taReq = requiredFor(project, "title_abstract");
      const ftReq = requiredFor(project, "full_text");
      const taIncluded = new Set(
        [...taByRecord.entries()]
          .filter(
            ([id, decs]) =>
              settledOutcome(
                decs,
                resMap.get(resKey("title_abstract", id)),
                taReq
              ) === "included"
          )
          .map(([id]) => id)
      );
      includeIds = [...ftByRecord.entries()]
        .filter(
          ([id, decs]) =>
            taIncluded.has(id) &&
            settledOutcome(
              decs,
              resMap.get(resKey("full_text", id)),
              ftReq
            ) === "included"
        )
        .map(([id]) => id);

      // Seeds must settle, so a paper one teammate opinion short of
      // its quota is absent; count those so the pool explains itself.
      const waitIds = awaitingTeammates({
        ta: taByRecord,
        ft: ftByRecord,
        resolutionFor: (stage, id) => resMap.get(resKey(stage, id)),
        taRequired: taReq,
        ftRequired: ftReq,
      });
      const allWait = [...waitIds.ta, ...waitIds.ft];
      let liveWait = 0;
      for (let i = 0; i < allWait.length; i += 100) {
        const { data } = await supabase
          .from("records")
          .select("id")
          .eq("status", "active")
          .in("id", allWait.slice(i, i + 100));
        liveWait += (data ?? []).length;
      }
      setAwaitingCount(liveWait);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    const recs: RecordRow[] = [];
    for (let i = 0; i < includeIds.length; i += 100) {
      const { data } = await supabase
        .from("records")
        .select("*")
        .eq("status", "active")
        .in("id", includeIds.slice(i, i + 100));
      recs.push(...((data ?? []) as RecordRow[]));
    }
    recs.sort((a, b) => a.title.localeCompare(b.title));
    setSeeds(recs);
    setSelectedSeeds(new Set(recs.map((r) => r.id)));

    // Searched seeds: recorded searches (migration 0034; missing table
    // just returns nothing) plus seeds named by snowball imports.
    const searched = new Set<string>();
    const [{ data: sRows }, { data: bRows }] = await Promise.all([
      supabase.from("snowball_seed_searches").select("seed_record_id").eq("project_id", projectId),
      supabase
        .from("import_batches")
        .select("seed_record_id")
        .eq("project_id", projectId)
        .in("origin", ["snowball_backward", "snowball_forward"])
        .not("seed_record_id", "is", null),
    ]);
    (sRows ?? []).forEach((r) => searched.add(r.seed_record_id));
    (bRows ?? []).forEach((r) => r.seed_record_id && searched.add(r.seed_record_id));
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase
        .from("snowball_links")
        .select("seed_record_id")
        .eq("project_id", projectId)
        .range(from, from + 999);
      (data ?? []).forEach((r) => searched.add(r.seed_record_id));
      if (!data || data.length < 1000) break;
    }
    setSearchedSeeds(searched);

    // Full corpus keys, for existing-flags and import dedup.
    const keys: CorpusKey[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase
        .from("records")
        .select("id, status, duplicate_of, norm_doi, norm_title, authors, year")
        .eq("project_id", projectId)
        .range(from, from + 999);
      keys.push(...((data ?? []) as CorpusKey[]));
      if (!data || data.length < 1000) break;
    }
    setCorpus(keys);
    setError(null);
  }, [projectId, project]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside load().
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  /** Progress against the stopping rule; best effort and silent. */
  const refreshStatus = useCallback(async () => {
    const r = rule;
    try {
      const { counts, rounds } = await snowballStatus(createClient(), {
        ...project,
        snowball_rule: r.kind,
        snowball_rounds: r.rounds,
        snowball_done_at: r.doneAt,
      });
      setRuleProgress(snowballProgress(counts));
      setSeedRounds(rounds);
      // Fixed rounds: start with only the seeds the rule covers ticked.
      if (!scopedOnce.current && r.kind === "fixed") {
        scopedOnce.current = true;
        setSelectedSeeds((prev) => new Set([...prev].filter((id) => (rounds.get(id) ?? 0) < r.rounds)));
      }
    } catch {
      setRuleProgress(null);
    }
  }, [project, rule]);

  useEffect(() => {
    // Fetch-on-change: state updates happen after awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (seeds !== null) void refreshStatus();
  }, [seeds, refreshStatus]);

  /**
   * Remember that seeds were searched, for the snowballing progress
   * figure. Silent and best effort: before migration 0034 the table is
   * missing and nothing is recorded.
   */
  async function recordSearched(rows: { seed: string; dir: Direction | "marked" }[]) {
    if (rows.length === 0) return;
    setSearchedSeeds((prev) => new Set([...prev, ...rows.map((r) => r.seed)]));
    await createClient()
      .from("snowball_seed_searches")
      .upsert(
        rows.map((r) => ({
          project_id: projectId,
          seed_record_id: r.seed,
          direction: r.dir,
          searched_by: userId,
        })),
        { onConflict: "seed_record_id,direction", ignoreDuplicates: true }
      );
    void refreshStatus();
  }

  async function run(retrySeeds?: RecordRow[]) {
    if (!seeds || (!dirBack && !dirFwd)) return;
    const merging = Boolean(retrySeeds);
    const chosen = retrySeeds ?? seeds.filter((s) => selectedSeeds.has(s.id));
    if (chosen.length === 0) return;
    setRunning(true);
    setResult(null);
    setError(null);
    setLaterSeeds([]);
    setBusyInfo(null);
    let hardBlock: OpenAlexBusyError | null = null;
    const prevSelected = new Map(
      (merging ? candidates ?? [] : []).map((c) => [c.key, c.selected])
    );
    if (!merging) {
      setCandidates(null);
      candMapRef.current = new Map();
    }
    const newNotes: string[] = merging ? [...notes] : [];
    const map = candMapRef.current;
    const seedTitles = new Set(
      seeds.map((s) => s.norm_title ?? normalizeTitle(s.title))
    );
    const notInOpenAlex: string[] = [];
    const searchedNow: { seed: string; dir: Direction }[] = [];

    /**
     * One pass over some seeds. Returns the seeds OpenAlex was too busy
     * for, so they can be tried again instead of failing.
     */
    const pass = async (todo: RecordRow[]): Promise<RecordRow[]> => {
      const busy: RecordRow[] = [];
      setProgress(`Finding ${todo.length} paper(s) in OpenAlex...`);
      const res = await resolveWorks(todo, (done, total) =>
        setProgress(`Finding papers in OpenAlex ${done}/${total}...`)
      );
      busy.push(...res.busy);
      if (res.blocked) hardBlock = res.blocked;
      for (const seed of res.missing) notInOpenAlex.push(seed.title.slice(0, 80));
      const resolved = todo.filter((s) => res.found.has(s));
      for (let i = 0; i < resolved.length; i++) {
        const seed = resolved[i];
        const work = res.found.get(seed)!;
        const label = seed.title.slice(0, 60);
        const add = (w: OaWork, dir: Direction) => {
          if (!w.id || !w.display_name) return;
          const key = shortId(w.id);
          if (key === shortId(work.id)) return;
          const entry = map.get(key) ?? { work: w, sources: [] };
          if (!entry.sources.some((x) => x.seedId === seed.id && x.dir === dir)) {
            entry.sources.push({ seedId: seed.id, seed: label, dir });
          }
          map.set(key, entry);
        };
        // Collect both directions before adding anything, so a seed
        // retried later is never counted twice.
        try {
          const found: [OaWork, Direction][] = [];
          const seedNotes: string[] = [];
          if (dirBack) {
            setProgress(`${i + 1}/${resolved.length} backward: ${label}...`);
            const refs = await fetchReferenced(work);
            refs.forEach((w) => found.push([w, "backward"]));
            seedNotes.push(
              `Backward from ${label}: ${work.referenced_works?.length ?? refs.length} references, ${refs.length} resolvable in OpenAlex.`
            );
          }
          if (dirFwd) {
            setProgress(`${i + 1}/${resolved.length} forward: ${label}...`);
            const fwd = await fetchCiting(work.id, { newestFirst: fwdNewest });
            fwd.works.forEach((w) => found.push([w, "forward"]));
            seedNotes.push(
              `Forward from ${label}: ${fwd.total} citing works in OpenAlex${
                fwd.truncated
                  ? `; loaded the ${fwd.works.length} ${fwdNewest ? "newest" : "most cited"}`
                  : ""
              }.`
            );
          }
          found.forEach(([w, dir]) => add(w, dir));
          newNotes.push(...seedNotes);
          if (dirBack) searchedNow.push({ seed: seed.id, dir: "backward" });
          if (dirFwd) searchedNow.push({ seed: seed.id, dir: "forward" });
        } catch (e) {
          if (isOpenAlexBusy(e)) {
            busy.push(seed);
            if (e.until) hardBlock = e;
          } else newNotes.push(`Skipped ${label}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      return busy;
    };

    let later: RecordRow[] = [];
    try {
      later = await pass(chosen);
      if (later.length > 0 && !hardBlock) {
        // OpenAlex asked us to slow down: let it cool off, then pick
        // up where we left off.
        for (let s = 30; s > 0; s--) {
          setProgress(
            `OpenAlex asked us to slow down. Continuing with ${later.length} paper(s) in ${s}s...`
          );
          await new Promise((r) => setTimeout(r, 1000));
        }
        later = await pass(later);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }

    if (notInOpenAlex.length > 0) {
      newNotes.push(
        `Not in OpenAlex by DOI or title (${notInOpenAlex.length}): ${notInOpenAlex.join("; ")}. You can add its references or citations from a Scopus or Web of Science export with the file import below, or mark it searched there if there is nothing to add.`
      );
    }

    const doiSet = new Set(corpus.map((k) => k.norm_doi).filter(Boolean));
    const titleSet = new Set(corpus.map((k) => k.norm_title).filter(Boolean));
    const list: Candidate[] = [...map.entries()].map(([key, { work, sources }]) => {
      const ref = workToRef(work);
      const nd = normalizeDoi(ref.doi);
      const nt = normalizeTitle(ref.title);
      const existing =
        (nd !== null && doiSet.has(nd)) ||
        (nt !== "" && (titleSet.has(nt) || seedTitles.has(nt)));
      return {
        key,
        ref,
        citedBy: work.cited_by_count ?? 0,
        kind: workKind(work),
        sources: [...sources],
        existing,
        // Everything new starts selected: the default path is to import
        // all candidates and let formal screening decide. A retry keeps
        // the choices already made.
        selected: prevSelected.get(key) ?? !existing,
      };
    });
    setCandidates(list);
    setNotes(newNotes);
    setLaterSeeds(later);
    void recordSearched(searchedNow);
    setBusyInfo(hardBlock);
    setProgress(null);
    setRunning(false);
  }

  async function onRefFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFiError(null);
    setFiRefs(null);
    setFiName(file.name);
    const text = await file.text();
    const lower = file.name.toLowerCase();
    let refs: ParsedRef[] = [];
    if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
      const rows = parseCsv(
        lower.endsWith(".tsv") ? text.replace(/\t/g, ",") : text
      );
      if (rows.length >= 2) {
        const guessed = guessMapping(rows[0]);
        if (guessed.title === null) {
          setFiError(
            "Could not find a title column in this CSV automatically; export RIS instead."
          );
          return;
        }
        refs = rowsToRefs(rows.slice(1), guessed);
      }
    } else if (lower.endsWith(".bib") || lower.endsWith(".bibtex")) {
      refs = parseBibtex(text);
    } else {
      refs = parseRis(text);
    }
    if (refs.length === 0) {
      setFiError(
        "No records found. Expected a RIS, BibTeX, or CSV export from the database."
      );
      return;
    }
    setFiRefs(refs);
  }

  /**
   * Import a references (backward) or cited-by (forward) file export
   * for one seed. Same pipeline as OpenAlex candidates: origin tagged
   * batch, per seed provenance links, corroborated dedup, abstract
   * plausibility guard, automatic enrichment.
   */
  async function importFileRefs() {
    if (!fileSeed || !fiRefs || fiRefs.length === 0 || fiBusy) return;
    await importRefsForSeed(fileSeed, fiDir, fiRefs, fiName, true);
  }

  async function addManualRef() {
    const seed = fileSeed;
    if (!seed || !mTitle.trim() || fiBusy) return;
    const yearNum = parseInt(mYear, 10);
    const ref: ParsedRef = {
      title: mTitle.trim(),
      authors: mAuthors.trim() || null,
      year: Number.isFinite(yearNum) ? yearNum : null,
      venue: null,
      abstract: null,
      doi: mDoi.trim() || null,
      url: null,
    };
    await importRefsForSeed(seed, fiDir, [ref], "manual entry", false);
    setMNote(`Added "${ref.title.slice(0, 60)}" as ${fiDir}.`);
    setMTitle("");
    setMAuthors("");
    setMYear("");
    setMDoi("");
  }

  async function importRefsForSeed(
    seed: RecordRow,
    dir: Direction,
    refs: ParsedRef[],
    fileLabel: string,
    close: boolean
  ) {
    if (fiBusy) return;
    setFiBusy(true);
    setError(null);
    const supabase = createClient();
    const stamp = new Date().toISOString().slice(0, 10);
    const origin =
      dir === "backward" ? "snowball_backward" : "snowball_forward";

    // Same file, same seed, same direction: almost certainly an
    // accidental re-upload, which would only create duplicate records.
    if (fileLabel !== "manual entry") {
      const { data: prior } = await supabase
        .from("import_batches")
        .select("record_count, created_at")
        .eq("project_id", projectId)
        .eq("seed_record_id", seed.id)
        .eq("origin", origin)
        .eq("filename", fileLabel)
        .order("created_at")
        .limit(1);
      if (prior && prior.length > 0) {
        const ok = window.confirm(
          `"${fileLabel}" was already imported ${dir} for this seed on ${new Date(prior[0].created_at).toLocaleDateString()} (${prior[0].record_count} records). Importing it again only creates duplicates. Import anyway?`
        );
        if (!ok) {
          setFiBusy(false);
          return;
        }
      }
    }

    const { data: batch, error: bErr } = await supabase
      .from("import_batches")
      .insert({
        project_id: projectId,
        source_label: `Snowball ${dir} file ${stamp}`,
        filename: fileLabel,
        imported_by: userId,
        origin,
        seed_record_id: seed.id,
      })
      .select("id")
      .single();
    if (bErr || !batch) {
      setError(bErr?.message ?? "Could not create the import batch.");
      setFiBusy(false);
      return;
    }

    const dedup = buildDedupState(corpus);

    let imported = 0;
    let duplicates = 0;
    let linksMissing = false;
    const rows = refs.map((ref) => {
      const norm_doi = normalizeDoi(ref.doi);
      const norm_title = normalizeTitle(ref.title);
      const info = {
        id: null as string | null,
        tokens: authorTokens(ref.authors),
        year: ref.year,
      };
      const titleHit = (dedup.titles.get(norm_title) ?? []).find((t) =>
        t.tokens.size > 0 && info.tokens.size > 0
          ? sharesAuthor(t.tokens, info.tokens)
          : t.year !== null && info.year !== null && t.year === info.year
      );
      const doiHit = norm_doi !== null && dedup.dois.has(norm_doi);
      const isDup = doiHit || Boolean(titleHit);
      const keeper = isDup
        ? dedup.keeperOf(
            (doiHit ? (dedup.dois.get(norm_doi as string) ?? null) : null) ??
              titleHit?.id ??
              null
          )
        : null;
      if (norm_doi && !dedup.dois.has(norm_doi)) dedup.dois.set(norm_doi, null);
      if (norm_title) {
        const list = dedup.titles.get(norm_title) ?? [];
        list.push(info);
        dedup.titles.set(norm_title, list);
      }
      if (isDup) duplicates++;
      else imported++;
      return {
        project_id: projectId,
        batch_id: batch.id,
        title: ref.title,
        authors: ref.authors,
        year: ref.year,
        venue: ref.venue,
        abstract: plausibleAbstract(ref.abstract) ? ref.abstract : null,
        doi: ref.doi,
        url: ref.url,
        source_label: `Snowball ${dir}`,
        status: isDup ? "duplicate" : "active",
        duplicate_of: keeper,
        norm_doi,
        norm_title,
      };
    });
    const newActive: {
      id: string;
      title: string;
      abstract: string | null;
      doi: string | null;
      norm_doi: string | null;
      norm_title: string | null;
    }[] = [];
    for (let i = 0; i < rows.length; i += 200) {
      const { data: inserted, error: insErr } = await supabase
        .from("records")
        .insert(rows.slice(i, i + 200))
        .select("id");
      if (insErr) {
        setError(insErr.message);
        setFiBusy(false);
        return;
      }
      (inserted ?? []).forEach((row, j) => {
        const src = rows[i + j];
        if (!src || src.status !== "active") return;
        newActive.push({
          id: row.id,
          title: src.title,
          abstract: src.abstract,
          doi: src.doi,
          norm_doi: src.norm_doi,
          norm_title: src.norm_title,
        });
      });
      const linkRows = (inserted ?? [])
        .map((row, j) => {
          const src = rows[i + j];
          // A duplicate of an existing record hands its provenance to
          // the keeper so the map sees the overlap; a within-batch
          // twin has no keeper and needs no second link.
          const target =
            src && src.status === "duplicate" ? src.duplicate_of : row.id;
          if (!target || target === seed.id) return null;
          return {
            project_id: projectId,
            record_id: target,
            seed_record_id: seed.id,
            direction: dir,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);
      if (linkRows.length > 0) {
        const { error: lkErr } = await supabase
          .from("snowball_links")
          .upsert(linkRows, {
            onConflict: "record_id,seed_record_id,direction",
            ignoreDuplicates: true,
          });
        if (lkErr && lkErr.message.includes("does not exist")) {
          linksMissing = true;
        } else if (lkErr) {
          setError(lkErr.message);
        }
      }
    }
    await supabase
      .from("import_batches")
      .update({ record_count: rows.length })
      .eq("id", batch.id);
    await supabase
      .from("import_batches")
      .update({ raw_hit_count: refs.length })
      .eq("id", batch.id);

    let absNote = "";
    const missingAbs = newActive.filter((r) => !plausibleAbstract(r.abstract));
    if (missingAbs.length > 0) {
      try {
        setProgress("Fetching missing abstracts for the imported records...");
        const { updates, notes: absNotes } = await findMissingAbstracts(newActive, setProgress);
        for (let i = 0; i < updates.length; i += 20) {
          await Promise.all(
            updates
              .slice(i, i + 20)
              .map((u) =>
                supabase
                  .from("records")
                  .update({ abstract: u.abstract })
                  .eq("id", u.recordId)
              )
          );
        }
        absNote = ` Abstracts: filled ${updates.length} of ${missingAbs.length} missing automatically.${absNotes.length ? ` ${absNotes.join(" ")}` : ""}`;
      } catch {
        absNote = "";
      }
      setProgress(null);
    }

    await recordSearched([{ seed: seed.id, dir }]);
    setFiBusy(false);
    if (close) {
      setFileSeed(null);
      setFiRefs(null);
    }
    setResult(
      `Imported ${imported + duplicates} record(s) from ${fileLabel} as ${dir} snowballing from "${seed.title.slice(0, 50)}": ${imported} new, ${duplicates} marked as duplicates. They join title/abstract screening as usual.${
        linksMissing
          ? " (Per seed provenance was not recorded: run supabase/migrations/0010_snowball_links.sql.)"
          : ""
      }${absNote}`
    );
    load();
  }

  async function importSelected() {
    if (!candidates) return;
    const picked = candidates.filter((c) => c.selected && !c.existing);
    if (picked.length === 0) return;
    setImporting(true);
    setError(null);
    const supabase = createClient();
    const stamp = new Date().toISOString().slice(0, 10);
    const singleSeed =
      selectedSeeds.size === 1 ? [...selectedSeeds][0] : null;

    // Dedup state, corroborated like file imports, with record ids so
    // duplicate finds hand their provenance links to the keeper.
    const dedup = buildDedupState(corpus);

    let imported = 0;
    let duplicates = 0;
    let linksMissing = false;
    const newActive: {
      id: string;
      title: string;
      abstract: string | null;
      doi: string | null;
      norm_doi: string | null;
      norm_title: string | null;
    }[] = [];
    for (const dir of ["backward", "forward"] as Direction[]) {
      const group = picked.filter((c) => c.sources[0].dir === dir);
      if (group.length === 0) continue;
      const origin = dir === "backward" ? "snowball_backward" : "snowball_forward";
      const { data: batch, error: bErr } = await supabase
        .from("import_batches")
        .insert({
          project_id: projectId,
          source_label: `Snowball ${dir} ${stamp}`,
          imported_by: userId,
          origin,
          seed_record_id: singleSeed,
        })
        .select("id")
        .single();
      if (bErr || !batch) {
        setError(bErr?.message ?? "Could not create the snowball batch.");
        setImporting(false);
        return;
      }
      const rows = group.map((c) => {
        const norm_doi = normalizeDoi(c.ref.doi);
        const norm_title = normalizeTitle(c.ref.title);
        const info = {
          id: null as string | null,
          tokens: authorTokens(c.ref.authors),
          year: c.ref.year,
        };
        const titleHit = (dedup.titles.get(norm_title) ?? []).find((t) =>
          t.tokens.size > 0 && info.tokens.size > 0
            ? sharesAuthor(t.tokens, info.tokens)
            : t.year !== null && info.year !== null && t.year === info.year
        );
        const doiHit = norm_doi !== null && dedup.dois.has(norm_doi);
        const isDup = doiHit || Boolean(titleHit);
        const keeper = isDup
          ? dedup.keeperOf(
              (doiHit ? (dedup.dois.get(norm_doi as string) ?? null) : null) ??
                titleHit?.id ??
                null
            )
          : null;
        if (norm_doi && !dedup.dois.has(norm_doi)) {
          dedup.dois.set(norm_doi, null);
        }
        if (norm_title) {
          const list = dedup.titles.get(norm_title) ?? [];
          list.push(info);
          dedup.titles.set(norm_title, list);
        }
        if (isDup) duplicates++;
        else imported++;
        return {
          project_id: projectId,
          batch_id: batch.id,
          title: c.ref.title,
          authors: c.ref.authors,
          year: c.ref.year,
          venue: c.ref.venue,
          // OpenAlex abstract fields sometimes hold junk (author lists,
          // reference sections); a blank beats importing that.
          abstract: plausibleAbstract(c.ref.abstract) ? c.ref.abstract : null,
          doi: c.ref.doi,
          url: c.ref.url,
          source_label: `Snowball ${dir}`,
          status: isDup ? "duplicate" : "active",
          duplicate_of: keeper,
          norm_doi,
          norm_title,
        };
      });
      for (let i = 0; i < rows.length; i += 200) {
        const { data: inserted, error: insErr } = await supabase
          .from("records")
          .insert(rows.slice(i, i + 200))
          .select("id");
        if (insErr) {
          setError(insErr.message);
          setImporting(false);
          return;
        }
        (inserted ?? []).forEach((row, j) => {
          const src = rows[i + j];
          if (!src || src.status !== "active") return;
          newActive.push({
            id: row.id,
            title: src.title,
            abstract: src.abstract,
            doi: src.doi,
            norm_doi: src.norm_doi,
            norm_title: src.norm_title,
          });
        });
        // Per seed provenance: one link per (paper, seed, direction).
        const linkRows: {
          project_id: string;
          record_id: string;
          seed_record_id: string;
          direction: Direction;
        }[] = [];
        (inserted ?? []).forEach((row, j) => {
          const cand = group[i + j];
          const src = rows[i + j];
          if (!cand || !src) return;
          // A duplicate of an existing record hands its provenance to
          // the keeper so the map sees the overlap; a within-batch
          // twin has no keeper and needs no second link.
          const target =
            src.status === "duplicate" ? src.duplicate_of : row.id;
          if (!target) return;
          const seen = new Set<string>();
          for (const s of cand.sources) {
            const k = `${s.seedId}:${s.dir}`;
            if (seen.has(k)) continue;
            seen.add(k);
            if (s.seedId === target) continue;
            linkRows.push({
              project_id: projectId,
              record_id: target,
              seed_record_id: s.seedId,
              direction: s.dir,
            });
          }
        });
        if (linkRows.length > 0) {
          const { error: lkErr } = await supabase
            .from("snowball_links")
            .upsert(linkRows, {
              onConflict: "record_id,seed_record_id,direction",
              ignoreDuplicates: true,
            });
          if (lkErr && lkErr.message.includes("does not exist")) {
            linksMissing = true;
          } else if (lkErr) {
            setError(lkErr.message);
          }
        }
      }
      await supabase
        .from("import_batches")
        .update({ record_count: rows.length })
        .eq("id", batch.id);
      // Candidates this round surfaced in this direction, before any
      // selection: the snowball analog of a database's raw hit count.
      // Best effort; fails harmlessly before migration 0011.
      const foundInDir = candidates.filter(
        (c) => !c.existing && c.sources[0].dir === dir
      ).length;
      await supabase
        .from("import_batches")
        .update({ raw_hit_count: foundInDir })
        .eq("id", batch.id);
    }
    // Fill missing abstracts for the fresh imports right away, so they
    // arrive in the screening queue readable.
    let absNote = "";
    const missingAbs = newActive.filter((r) => !plausibleAbstract(r.abstract));
    if (missingAbs.length > 0) {
      try {
        setProgress("Fetching missing abstracts for the imported records...");
        const { updates, notes: absNotes } = await findMissingAbstracts(newActive, setProgress);
        for (let i = 0; i < updates.length; i += 20) {
          await Promise.all(
            updates
              .slice(i, i + 20)
              .map((u) =>
                supabase
                  .from("records")
                  .update({ abstract: u.abstract })
                  .eq("id", u.recordId)
              )
          );
        }
        absNote = ` Abstracts: filled ${updates.length} of ${missingAbs.length} missing automatically; the rest can be pasted during screening, or try Find missing abstracts on the Records page again later.${absNotes.length ? ` ${absNotes.join(" ")}` : ""}`;
      } catch {
        absNote =
          " Abstract lookup could not run; use Find missing abstracts on the Records page later.";
      }
      setProgress(null);
    }

    setImporting(false);
    setResult(
      `Imported ${imported + duplicates} snowball record(s): ${imported} new, ${duplicates} marked as duplicates. New records join title/abstract screening: distribute them from the project home, or they appear in the unassigned pool once your own assigned queue is done.${
        linksMissing
          ? " (Per seed provenance was not recorded: run supabase/migrations/0010_snowball_links.sql.)"
          : ""
      }${absNote}`
    );
    setCandidates(null);
    setLaterSeeds([]);
    candMapRef.current = new Map();
    load();
  }

  const sortedCandidates = useMemo(() => {
    if (!candidates) return null;
    const copy = [...candidates];
    copy.sort((a, b) => {
      if (a.existing !== b.existing) return a.existing ? 1 : -1;
      if (candSort === "year") {
        return (b.ref.year ?? -1) - (a.ref.year ?? -1) || b.citedBy - a.citedBy;
      }
      return b.citedBy - a.citedBy;
    });
    return copy;
  }, [candidates, candSort]);

  const newCount = candidates?.filter((c) => !c.existing).length ?? 0;
  const existingCount = candidates?.filter((c) => c.existing).length ?? 0;
  const selectedCount = candidates?.filter((c) => c.selected && !c.existing).length ?? 0;

    const primaryBtn =
    "rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 disabled:opacity-40 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300";
  const ghostBtn =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <input
        type="file"
        accept=".ris,.txt,.bib,.bibtex,.csv,.tsv"
        ref={fiInputRef}
        className="hidden"
        onChange={onRefFilePicked}
      />
      <h1 className="mb-1 font-serif text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
        Snowballing
      </h1>
      <p className="mb-6 text-sm text-zinc-600 dark:text-zinc-400">
        Webster and Watson&apos;s go backward (each paper&apos;s references)
        and go forward (papers citing it), via OpenAlex. Pick seeds, fetch,
        tick the relevant candidates; imports enter the normal screening
        pipeline and count as &quot;identified via other methods&quot; in
        PRISMA. Newly included papers join the seed pool for the next round;
        the stopping rule below decides when snowballing is finished.
      </p>

      <section className={`${card} mb-6`}>
        <SnowballRuleBar
          project={project}
          userId={userId}
          progress={ruleProgress}
          onChange={setRule}
        />
      </section>

      <SnowballMap project={project} seeds={seeds ?? []} />

      {error && (
        <p className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
      {result && (
        <p className="mb-4 rounded-lg border border-teal-300 bg-teal-50 px-4 py-3 text-sm text-teal-800 dark:border-teal-800 dark:bg-teal-950 dark:text-teal-200">
          {result}{" "}
          <Link href={`/projects/${projectId}/screen`} className="underline underline-offset-2">
            Go screen them
          </Link>
        </p>
      )}

      <section className={`${card} mb-6`}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="mr-auto font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            Seeds ({selectedSeeds.size} of {seeds?.length ?? 0})
          </h2>
          <button
            onClick={() => setSelectedSeeds(new Set(seeds?.map((s) => s.id) ?? []))}
            className={ghostBtn}
          >
            All
          </button>
          <button onClick={() => setSelectedSeeds(new Set())} className={ghostBtn}>
            None
          </button>
        </div>
        {seeds === null ? (
          <p className="text-sm text-zinc-500">Loading included records...</p>
        ) : seeds.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              No papers are included after full text screening yet. Webster
              and Watson snowball from the included set, so finish full text
              screening first; newly included papers then appear here as
              seeds.
            </p>
            <AwaitingNote count={awaitingCount} />
          </div>
        ) : (
          <div className="mb-3 flex flex-col gap-1">
            {seeds.map((s) => (
              <label
                key={s.id}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-zinc-800 hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800/50"
              >
                <input
                  type="checkbox"
                  checked={selectedSeeds.has(s.id)}
                  onChange={(e) => {
                    const next = new Set(selectedSeeds);
                    if (e.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    setSelectedSeeds(next);
                  }}
                />
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                {(seedRounds.get(s.id) ?? 0) > 0 && (
                  <span
                    className={`shrink-0 text-xs ${
                      rule.kind === "fixed" && (seedRounds.get(s.id) ?? 0) >= rule.rounds
                        ? "text-zinc-400 dark:text-zinc-500"
                        : "text-zinc-500 dark:text-zinc-400"
                    }`}
                    title={
                      rule.kind === "fixed" && (seedRounds.get(s.id) ?? 0) >= rule.rounds
                        ? "Found by snowballing in the last round your stopping rule covers, so it does not need its own search"
                        : "Found by snowballing in this round"
                    }
                  >
                    round {seedRounds.get(s.id)}
                    {rule.kind === "fixed" && (seedRounds.get(s.id) ?? 0) >= rule.rounds ? " · beyond rule" : ""}
                  </span>
                )}
                {searchedSeeds.has(s.id) && (
                  <span
                    className="shrink-0 text-xs text-teal-700 dark:text-teal-400"
                    title="Backward or forward search done for this seed"
                  >
                    searched
                  </span>
                )}
                <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">{s.year ?? ""}</span>
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setFileSeed(s);
                    setFiDir("backward");
                    setFiRefs(null);
                    setFiName("");
                    setFiError(null);
                    setMNote(null);
                  }}
                  title="Import this paper's references or cited-by list from a Scopus / Web of Science file export"
                  className="shrink-0 rounded-md border border-zinc-300 px-2 py-0.5 text-xs text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                >
                  file import
                </button>
              </label>
            ))}
            <AwaitingNote count={awaitingCount} className="mt-1" />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-4 text-sm text-zinc-700 dark:text-zinc-300">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={dirBack}
              onChange={(e) => setDirBack(e.target.checked)}
            />
            Backward (references)
          </label>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={dirFwd}
              onChange={(e) => setDirFwd(e.target.checked)}
            />
            Forward (citing papers)
          </label>
          {dirFwd && (
            <select
              value={fwdNewest ? "newest" : "cited"}
              onChange={(e) => setFwdNewest(e.target.value === "newest")}
              className="h-8 rounded-lg border border-zinc-300 bg-white px-2 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              title="Which citing papers to keep when a seed has more than 400"
            >
              <option value="newest">Forward: keep newest</option>
              <option value="cited">Forward: keep most cited</option>
            </select>
          )}
          <button
            onClick={() => run()}
            disabled={running || selectedSeeds.size === 0 || (!dirBack && !dirFwd)}
            className={primaryBtn}
          >
            {running ? (progress ?? "Fetching...") : "Fetch candidates"}
          </button>
        </div>
      </section>

      {laterSeeds.length > 0 && !running && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:bg-sky-950 dark:text-sky-100">
          <span className="mr-auto">
            {busyInfo?.daily
              ? `OpenAlex's free daily allowance for this site is used up, so ${laterSeeds.length} paper(s) are still waiting. It resets ${
                  busyInfo.until
                    ? `at ${busyInfo.until.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                    : "at midnight UTC"
                }.${
                  busyInfo.keyed
                    ? ""
                    : " Adding a free OpenAlex API key to the site (OPENALEX_API_KEY) raises the allowance tenfold."
                } `
              : `OpenAlex is busy, so ${laterSeeds.length} paper(s) are still waiting${
                  busyInfo?.until
                    ? ` (it asked us to wait until ${busyInfo.until.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})`
                    : ""
                }. `}
            Waiting: {laterSeeds.map((s) => s.title.slice(0, 50)).join("; ")}. The
            candidates below are kept; trying again adds to them.
          </span>
          <button onClick={() => run(laterSeeds)} className={primaryBtn}>
            Try these {laterSeeds.length} again
          </button>
        </div>
      )}

      {notes.length > 0 && (
        <ul className="mb-4 flex flex-col gap-1">
          {notes.map((n, i) => (
            <li
              key={i}
              className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200"
            >
              {n}
            </li>
          ))}
        </ul>
      )}

      {candidates !== null && (
        <section className={card}>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="mr-auto font-serif text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Candidates: {newCount} new, {existingCount} already in corpus
            </h2>
            <select
              value={candSort}
              onChange={(e) => setCandSort(e.target.value as "year" | "cited")}
              className="h-8 rounded-lg border border-zinc-300 bg-white px-2 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
            >
              <option value="year">Sort: newest first</option>
              <option value="cited">Sort: most cited first</option>
            </select>
            <button
              onClick={() =>
                setCandidates((cs) =>
                  cs?.map((c) => (c.existing ? c : { ...c, selected: true })) ?? cs
                )
              }
              className={ghostBtn}
            >
              Select all new
            </button>
            <button
              onClick={() =>
                setCandidates((cs) => cs?.map((c) => ({ ...c, selected: false })) ?? cs)
              }
              className={ghostBtn}
            >
              Clear
            </button>
          </div>
          <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-300">
            All new candidates start selected. The clean method is to import
            everything and let title/abstract screening decide, so every
            exclusion is on record. Deselect only broken metadata or scope
            cuts you will report in your methods; whatever you deselect here
            never appears in your PRISMA numbers.
          </p>

          <div className="mb-3 flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
            {(sortedCandidates ?? []).map((c) => (
              <label
                key={c.key}
                className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm ${
                  c.existing
                    ? "opacity-45"
                    : "hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                }`}
              >
                <input
                  type="checkbox"
                  className="mt-1"
                  disabled={c.existing}
                  checked={c.selected}
                  onChange={(e) =>
                    setCandidates(
                      (cs) =>
                        cs?.map((x) =>
                          x.key === c.key ? { ...x, selected: e.target.checked } : x
                        ) ?? cs
                    )
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-zinc-900 dark:text-zinc-50">
                    {c.ref.title}
                  </span>
                  <span className="block truncate text-xs text-zinc-600 dark:text-zinc-400">
                    {[c.ref.authors, c.ref.year, c.ref.venue]
                      .filter(Boolean)
                      .join(" · ")}
                    {" · cited by "}
                    {c.citedBy}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  {c.kind && (
                    <span
                      title="Probably not a peer reviewed journal or conference article (OpenAlex typing, advisory only)"
                      className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                    >
                      {c.kind}
                    </span>
                  )}
                  {[...new Set(c.sources.map((s) => s.dir))].map((d) => (
                    <span
                      key={d}
                      title={c.sources
                        .filter((s) => s.dir === d)
                        .map((s) => `${d} from: ${s.seed}`)
                        .join("\n")}
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        d === "backward"
                          ? "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
                          : "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"
                      }`}
                    >
                      {d === "backward" ? "B" : "F"}
                    </span>
                  ))}
                  {c.existing && (
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                      in corpus
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>

          <button
            onClick={importSelected}
            disabled={importing || selectedCount === 0}
            className={primaryBtn}
          >
            {importing ? (progress ?? "Importing...") : `Import ${selectedCount} selected`}
          </button>
        </section>
      )}

      {/* ------------- Per seed file import dialog ------------- */}
      {fileSeed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900">
            <h3 className="mb-1 font-semibold text-zinc-900 dark:text-zinc-50">
              Import references or citations from a file
            </h3>
            <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">
              For: <span className="font-medium">{fileSeed.title}</span>
            </p>
            <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-300">
              In Scopus or Web of Science, open this paper, use its
              References list (backward) or Cited by list (forward), select
              all, and export as RIS including abstracts. Then choose that
              file here; the records enter the normal snowball pipeline
              with this paper recorded as their seed.
            </p>
            <div className="mb-3 flex flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  checked={fiDir === "backward"}
                  onChange={() => setFiDir("backward")}
                />
                References of this paper (backward)
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  checked={fiDir === "forward"}
                  onChange={() => setFiDir("forward")}
                />
                Papers citing this paper (forward)
              </label>
            </div>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <button
                onClick={() => fiInputRef.current?.click()}
                className={ghostBtn}
              >
                Choose file (RIS, BibTeX, CSV)
              </button>
              {fiName && (
                <span className="text-sm text-zinc-600 dark:text-zinc-400">
                  {fiName}
                  {fiRefs ? ` · ${fiRefs.length} record(s) parsed` : ""}
                </span>
              )}
            </div>
            {fiError && (
              <p className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
                {fiError}
              </p>
            )}
            <div className="mb-4 rounded-lg border border-zinc-100 p-3 dark:border-zinc-800">
              <p className="mb-1 text-sm font-medium text-zinc-800 dark:text-zinc-200">
                Or add one reference by hand
              </p>
              <p className="mb-2 text-xs text-zinc-600 dark:text-zinc-400">
                Databases only export references they index; anything in the
                reference list without a document link (books, reports, gray
                literature) can be typed in here. Abstract lookup runs
                automatically on the DOI or title.
              </p>
              <div className="flex flex-col gap-2">
                <input
                  value={mTitle}
                  onChange={(e) => setMTitle(e.target.value)}
                  placeholder="Title (required)"
                  className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
                <div className="flex gap-2">
                  <input
                    value={mAuthors}
                    onChange={(e) => setMAuthors(e.target.value)}
                    placeholder="Authors (Last, F.; Last, F.)"
                    className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  <input
                    value={mYear}
                    onChange={(e) => setMYear(e.target.value)}
                    placeholder="Year"
                    className="w-20 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={mDoi}
                    onChange={(e) => setMDoi(e.target.value)}
                    placeholder="DOI (optional)"
                    className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  <button
                    onClick={addManualRef}
                    disabled={!mTitle.trim() || fiBusy}
                    className={ghostBtn}
                  >
                    {fiBusy ? "Adding..." : `Add as ${fiDir}`}
                  </button>
                </div>
                {mNote && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">
                    {mNote}
                  </p>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={importFileRefs}
                disabled={!fiRefs || fiRefs.length === 0 || fiBusy}
                className={primaryBtn}
              >
                {fiBusy
                  ? (progress ?? "Importing...")
                  : `Import ${fiRefs?.length ?? 0} as ${fiDir}`}
              </button>
              <button
                onClick={() => {
                  setFileSeed(null);
                  setFiRefs(null);
                }}
                disabled={fiBusy}
                className={ghostBtn}
              >
                Cancel
              </button>
              {!searchedSeeds.has(fileSeed.id) && (
                <button
                  onClick={async () => {
                    await recordSearched([{ seed: fileSeed.id, dir: "marked" }]);
                    setFileSeed(null);
                    setFiRefs(null);
                  }}
                  disabled={fiBusy}
                  title="Nothing to import for this paper: count its snowball search as done"
                  className={`${ghostBtn} ml-auto`}
                >
                  Mark searched
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
