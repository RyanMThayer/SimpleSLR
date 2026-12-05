"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import StageTabs from "@/components/project/StageTabs";
import { createClient } from "@/lib/supabase/client";
import { card } from "@/lib/ui";
import AwaitingNote from "@/components/project/AwaitingNote";
import { loadSynthesisPapers } from "@/lib/synthesisPapers";
import {
  buildCodebookCsv,
  buildConceptLog,
  buildConceptLogCsv,
  buildExcerptsCsv,
  buildMatrixCsv,
  cleanQuote,
  conceptPath,
  descendantIds,
  MEMO_KINDS,
  seedLabels,
  treeOrder,
} from "@/lib/concepts";
import MemoList from "@/components/project/MemoList";
import MethodSources, { Cite } from "@/components/MethodSources";
import { downloadFile, slugify } from "@/lib/export";
import { modelLabel } from "@/lib/aiModels";
import type {
  AuditEvent,
  Concept,
  ConceptExcerpt,
  ConceptMemo,
  ConceptTag,
  MemoKind,
  Profile,
  Project,
  RecordRow,
} from "@/lib/types";

type RowFilter = "reading" | "included";
type Cell = { recordId: string; conceptId: string };

async function fetchPaged<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await build(from, from + page - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return out;
}

export default function ConceptsClient({
  project,
  userId,
}: {
  project: Project;
  userId: string;
}) {
  const projectId = project.id;

  const [records, setRecords] = useState<RecordRow[] | null>(null);
  const [ftIncluded, setFtIncluded] = useState<Set<string>>(new Set());
  // Papers mid independent screening quota: hidden from the reading
  // set (title/abstract) or just from the included rows (full text).
  const [awaitingTa, setAwaitingTa] = useState(0);
  const [awaitingFt, setAwaitingFt] = useState(0);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [tags, setTags] = useState<ConceptTag[]>([]);
  const [excerpts, setExcerpts] = useState<ConceptExcerpt[]>([]);
  const [memos, setMemos] = useState<ConceptMemo[]>([]);
  // Null until loaded; false when migration 0045 has not been run.
  const [codebookReady, setCodebookReady] = useState<boolean | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [memosFor, setMemosFor] = useState<string | null>(null);
  const [memoFilter, setMemoFilter] = useState<MemoKind | "all">("all");
  const [rowFilter, setRowFilter] = useState<RowFilter>("reading");
  const [error, setError] = useState<string | null>(null);

  // Matrix evidence panel
  const [cell, setCell] = useState<Cell | null>(null);

  // Concept management
  const [newLabel, setNewLabel] = useState("");
  const [editing, setEditing] = useState<{
    id: string;
    label: string;
    description: string;
    coding_rules: string;
    parent_id: string;
  } | null>(null);

  // Quote entry (evidence panel)
  const [quoteFor, setQuoteFor] = useState<string | null>(null);
  const [quoteText, setQuoteText] = useState("");
  const [quotePage, setQuotePage] = useState("");

  const loadPapers = useCallback(async () => {
    try {
      const got = await loadSynthesisPapers(createClient(), project);
      setRecords(got.records);
      setFtIncluded(got.ftIncluded);
      setRowFilter(got.ftIncluded.size > 0 ? "included" : "reading");
      setAwaitingFt(got.awaitingFt);
      setAwaitingTa(got.awaitingTa);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load papers.");
    }
  }, [project]);

  const loadConcepts = useCallback(async () => {
    const supabase = createClient();
    try {
      const [cons, tgs, exs] = await Promise.all([
        fetchPaged<Concept>((f, t) =>
          supabase
            .from("concepts")
            .select("*")
            .eq("project_id", projectId)
            .order("position")
            .order("created_at")
            .range(f, t)
        ),
        fetchPaged<ConceptTag>((f, t) =>
          supabase
            .from("concept_tags")
            .select("*")
            .eq("project_id", projectId)
            .range(f, t)
        ),
        fetchPaged<ConceptExcerpt>((f, t) =>
          supabase
            .from("concept_excerpts")
            .select("*")
            .eq("project_id", projectId)
            .order("created_at")
            .range(f, t)
        ),
      ]);
      setConcepts(cons);
      setTags(tgs);
      setExcerpts(exs);
      // Memos and the codebook columns arrive with migration 0045.
      const [memoRes, memberRes] = await Promise.all([
        supabase
          .from("concept_memos")
          .select("*")
          .eq("project_id", projectId)
          .order("created_at")
          .range(0, 4999),
        supabase
          .from("project_members")
          .select("user_id, profiles(id, email, display_name)")
          .eq("project_id", projectId),
      ]);
      setCodebookReady(!memoRes.error);
      setMemos(memoRes.error ? [] : ((memoRes.data ?? []) as ConceptMemo[]));
      setNames(
        new Map(
          ((memberRes.data ?? []) as {
            user_id: string;
            profiles: Profile | Profile[] | null;
          }[]).map((m) => {
            const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
            return [m.user_id, p?.display_name || p?.email || "Team member"];
          })
        )
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not load concepts.";
      setError(
        msg.includes("does not exist")
          ? "Concept tables are missing: run supabase/migrations/0009_concepts.sql in the Supabase SQL Editor."
          : msg
      );
    }
  }, [projectId]);

  useEffect(() => {
    // Fetch-on-mount: state updates happen after awaits inside the loaders.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadPapers();
    loadConcepts();
  }, [loadPapers, loadConcepts]);

  // ------------------------------------------------------------------
  // Derived maps
  // ------------------------------------------------------------------

  const shownRecords = useMemo(() => {
    if (!records) return [];
    return rowFilter === "included"
      ? records.filter((r) => ftIncluded.has(r.id))
      : records;
  }, [records, rowFilter, ftIncluded]);

  const tagByKey = useMemo(() => {
    const m = new Map<string, ConceptTag>();
    for (const t of tags) m.set(`${t.record_id}:${t.concept_id}`, t);
    return m;
  }, [tags]);

  const excerptsByKey = useMemo(() => {
    const m = new Map<string, ConceptExcerpt[]>();
    for (const e of excerpts) {
      const k = `${e.record_id}:${e.concept_id}`;
      const list = m.get(k) ?? [];
      list.push(e);
      m.set(k, list);
    }
    return m;
  }, [excerpts]);

  const paperCountByConcept = useMemo(() => {
    const shown = new Set(shownRecords.map((r) => r.id));
    const m = new Map<string, number>();
    for (const t of tags) {
      if (!shown.has(t.record_id)) continue;
      m.set(t.concept_id, (m.get(t.concept_id) ?? 0) + 1);
    }
    return m;
  }, [tags, shownRecords]);

  const tree = useMemo(() => treeOrder(concepts), [concepts]);
  const ordered = useMemo(() => tree.map((n) => n.concept), [tree]);
  const depthOf = useMemo(
    () => new Map(tree.map((n) => [n.concept.id, n.depth])),
    [tree]
  );
  const memoCountByConcept = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of memos) {
      if (x.concept_id) m.set(x.concept_id, (m.get(x.concept_id) ?? 0) + 1);
    }
    return m;
  }, [memos]);
  const nameOf = useCallback(
    (uid: string | null | undefined) =>
      (uid && names.get(uid)) || (uid ? "Former member" : "Unknown"),
    [names]
  );

  const groupSeedLabels = useMemo(
    () => seedLabels(project.search_config?.groups ?? []),
    [project.search_config]
  );

  // ------------------------------------------------------------------
  // Mutations
  // ------------------------------------------------------------------

  async function addConcept(label: string): Promise<Concept | null> {
    const trimmed = label.trim();
    if (!trimmed) return null;
    const supabase = createClient();
    const position =
      concepts.length > 0 ? Math.max(...concepts.map((c) => c.position)) + 1 : 0;
    const { data, error: err } = await supabase
      .from("concepts")
      .insert({ project_id: projectId, label: trimmed, position, created_by: userId })
      .select()
      .single();
    if (err) {
      setError(err.message);
      return null;
    }
    const row = data as Concept;
    setConcepts((cs) => [...cs, row]);
    return row;
  }

  async function seedFromGroups() {
    const supabase = createClient();
    const rows = groupSeedLabels.map((label, i) => ({
      project_id: projectId,
      label,
      position: i,
      created_by: userId,
    }));
    const { data, error: err } = await supabase
      .from("concepts")
      .insert(rows)
      .select();
    if (err) setError(err.message);
    else setConcepts((data ?? []) as Concept[]);
  }

  async function saveEdit() {
    if (!editing) return;
    const label = editing.label.trim();
    if (!label) return;
    const supabase = createClient();
    const description = editing.description.trim() || null;
    const patch: Partial<Concept> = codebookReady
      ? {
          label,
          description,
          coding_rules: editing.coding_rules.trim() || null,
          parent_id: editing.parent_id || null,
        }
      : { label, description };
    const { error: err } = await supabase
      .from("concepts")
      .update(patch)
      .eq("id", editing.id);
    if (err) {
      setError(err.message);
      return;
    }
    setConcepts((cs) =>
      cs.map((c) => (c.id === editing.id ? { ...c, ...patch } : c))
    );
    setEditing(null);
  }

  async function deleteConcept(c: Concept) {
    const n = paperCountByConcept.get(c.id) ?? 0;
    if (
      !window.confirm(
        `Delete the concept "${c.label}"? Its ticks and quotes on ${n} paper${
          n === 1 ? "" : "s"
        } are removed for the whole team.${
          concepts.some((x) => x.parent_id === c.id)
            ? " Its child concepts move to the top level."
            : ""
        }`
      )
    )
      return;
    const supabase = createClient();
    const { error: err } = await supabase.from("concepts").delete().eq("id", c.id);
    if (err) {
      setError(err.message);
      return;
    }
    setConcepts((cs) =>
      cs
        .filter((x) => x.id !== c.id)
        .map((x) => (x.parent_id === c.id ? { ...x, parent_id: null } : x))
    );
    setTags((ts) => ts.filter((t) => t.concept_id !== c.id));
    setExcerpts((es) => es.filter((e) => e.concept_id !== c.id));
    if (cell?.conceptId === c.id) setCell(null);
  }

  async function mergeConcepts(srcId: string, dstId: string) {
    const src = concepts.find((c) => c.id === srcId);
    const dst = concepts.find((c) => c.id === dstId);
    if (!src || !dst) return;
    if (
      !window.confirm(
        `Merge "${src.label}" into "${dst.label}"? All ticks and quotes move over, across every paper and every team member.`
      )
    )
      return;
    const supabase = createClient();
    const { error: err } = await supabase.rpc("merge_concepts", {
      p_src: srcId,
      p_dst: dstId,
    });
    if (err) {
      setError(err.message);
      return;
    }
    setCell(null);
    await loadConcepts();
  }

  async function toggleTag(recordId: string, conceptId: string) {
    const supabase = createClient();
    const existing = tagByKey.get(`${recordId}:${conceptId}`);
    if (existing) {
      const quotes = excerptsByKey.get(`${recordId}:${conceptId}`) ?? [];
      if (
        quotes.length > 0 &&
        !window.confirm(
          `Unticking removes ${quotes.length} attached quote${
            quotes.length === 1 ? "" : "s"
          } for this paper. Continue?`
        )
      )
        return;
      if (quotes.length > 0) {
        const { error: exErr } = await supabase
          .from("concept_excerpts")
          .delete()
          .eq("concept_id", conceptId)
          .eq("record_id", recordId);
        if (exErr) {
          setError(exErr.message);
          return;
        }
      }
      const { error: err } = await supabase
        .from("concept_tags")
        .delete()
        .eq("id", existing.id);
      if (err) {
        setError(err.message);
        return;
      }
      setTags((ts) => ts.filter((t) => t.id !== existing.id));
      setExcerpts((es) =>
        es.filter((e) => !(e.record_id === recordId && e.concept_id === conceptId))
      );
    } else {
      const { data, error: err } = await supabase
        .from("concept_tags")
        .insert({
          project_id: projectId,
          concept_id: conceptId,
          record_id: recordId,
          tagged_by: userId,
        })
        .select()
        .single();
      if (err) {
        setError(err.message);
        return;
      }
      setTags((ts) => [...ts, data as ConceptTag]);
    }
  }

  async function updateTagField(
    tag: ConceptTag,
    field: "unit" | "note",
    raw: string
  ) {
    const value = raw.trim() || null;
    if ((tag[field] ?? null) === value) return;
    const supabase = createClient();
    const { error: err } = await supabase
      .from("concept_tags")
      .update({ [field]: value })
      .eq("id", tag.id);
    if (err) {
      setError(err.message);
      return;
    }
    setTags((ts) =>
      ts.map((t) => (t.id === tag.id ? { ...t, [field]: value } : t))
    );
  }

  async function addExcerpt(recordId: string, conceptId: string) {
    const quote = cleanQuote(quoteText);
    if (!quote) return;
    const supabase = createClient();
    if (!tagByKey.get(`${recordId}:${conceptId}`)) {
      const { data, error: tErr } = await supabase
        .from("concept_tags")
        .insert({
          project_id: projectId,
          concept_id: conceptId,
          record_id: recordId,
          tagged_by: userId,
        })
        .select()
        .single();
      if (tErr) {
        setError(tErr.message);
        return;
      }
      setTags((ts) => [...ts, data as ConceptTag]);
    }
    const pageNum = parseInt(quotePage, 10);
    const { data, error: err } = await supabase
      .from("concept_excerpts")
      .insert({
        project_id: projectId,
        concept_id: conceptId,
        record_id: recordId,
        quote,
        page: Number.isFinite(pageNum) ? pageNum : null,
        added_by: userId,
      })
      .select()
      .single();
    if (err) {
      setError(err.message);
      return;
    }
    setExcerpts((es) => [...es, data as ConceptExcerpt]);
    setQuoteText("");
    setQuotePage("");
    setQuoteFor(null);
  }

  async function deleteExcerpt(e: ConceptExcerpt) {
    if (!window.confirm("Remove this quote?")) return;
    const supabase = createClient();
    const { error: err } = await supabase
      .from("concept_excerpts")
      .delete()
      .eq("id", e.id);
    if (err) {
      setError(err.message);
      return;
    }
    setExcerpts((es) => es.filter((x) => x.id !== e.id));
  }

  async function toggleExample(e: ConceptExcerpt) {
    const next = !e.is_example;
    const { error: err } = await createClient()
      .from("concept_excerpts")
      .update({ is_example: next })
      .eq("id", e.id);
    if (err) {
      setError(err.message);
      return;
    }
    setExcerpts((es) => es.map((x) => (x.id === e.id ? { ...x, is_example: next } : x)));
  }

  // ------------------------------------------------------------------
  // Exports
  // ------------------------------------------------------------------

  const stamp = new Date().toISOString().slice(0, 10);
  const base = `${slugify(project.name)}-${stamp}`;

  function exportMatrix() {
    downloadFile(
      `${base}-concept-matrix.csv`,
      buildMatrixCsv(shownRecords, ordered, tags),
      "text/csv"
    );
  }

  function exportCodebook() {
    downloadFile(
      `${base}-codebook.csv`,
      buildCodebookCsv(concepts, excerpts, records ?? [], tags),
      "text/csv"
    );
  }

  async function exportConceptLog() {
    const audit = await fetchPaged<AuditEvent>((f, t) =>
      createClient()
        .from("audit_events")
        .select("*")
        .eq("project_id", projectId)
        .eq("entity", "concept")
        .order("id")
        .range(f, t)
    ).catch((e: Error) => {
      setError(e.message);
      return null;
    });
    if (!audit) return;
    downloadFile(
      `${base}-concept-changes.csv`,
      buildConceptLogCsv(buildConceptLog(audit, nameOf)),
      "text/csv"
    );
  }

  async function exportQuotes() {
    // Mark excerpts that began as AI concept pass suggestions, so the
    // export shows where AI suggested a judgment and who accepted it.
    const supabase = createClient();
    const { data: accepted, error: sgErr } = await supabase
      .from("concept_suggestions")
      .select("accepted_excerpt_id, model, decided_by")
      .eq("project_id", project.id)
      .eq("status", "accepted")
      .not("accepted_excerpt_id", "is", null);
    let origin: Map<string, string> | undefined;
    if (!sgErr) {
      const ids = [
        ...new Set(
          (accepted ?? [])
            .map((a) => a.decided_by as string | null)
            .filter((x): x is string => !!x)
        ),
      ];
      const { data: people } = ids.length
        ? await supabase.from("profiles").select("id, display_name, email").in("id", ids)
        : { data: [] as { id: string; display_name: string | null; email: string | null }[] };
      const who = new Map(
        (people ?? []).map((p) => [p.id, p.display_name || p.email || "a reviewer"])
      );
      origin = new Map(
        (accepted ?? []).map((a) => [
          a.accepted_excerpt_id as string,
          `AI suggested${a.model ? ` (${modelLabel(a.model as string)})` : ""}, accepted by ${
            (a.decided_by && who.get(a.decided_by as string)) || "a reviewer"
          }`,
        ])
      );
    }
    downloadFile(
      `${base}-concept-quotes.csv`,
      buildExcerptsCsv(shownRecords, concepts, excerpts, origin),
      "text/csv"
    );
  }

  // ------------------------------------------------------------------
  // Styles
  // ------------------------------------------------------------------

    const ghostBtn =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-xs text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";
  const inputCls =
    "rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

  // ------------------------------------------------------------------
  // Shared pieces
  // ------------------------------------------------------------------

  function quoteBox(recordId: string, conceptId: string) {
    const open = quoteFor === `${recordId}:${conceptId}`;
    if (!open) {
      return (
        <button
          onClick={() => {
            setQuoteFor(`${recordId}:${conceptId}`);
            setQuoteText("");
            setQuotePage("");
          }}
          className="text-xs text-zinc-500 underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-300"
        >
          + Add quote
        </button>
      );
    }
    return (
      <div className="mt-1 flex flex-col gap-1">
        <textarea
          value={quoteText}
          onChange={(e) => setQuoteText(e.target.value)}
          placeholder="Paste the passage from the PDF (copy it in the viewer first)"
          rows={3}
          className={`${inputCls} w-full`}
          autoFocus
        />
        <div className="flex items-center gap-2">
          <input
            value={quotePage}
            onChange={(e) => setQuotePage(e.target.value)}
            placeholder="Page"
            className={`${inputCls} w-16`}
          />
          <button
            onClick={() => addExcerpt(recordId, conceptId)}
            disabled={!cleanQuote(quoteText)}
            className={ghostBtn}
          >
            Save quote
          </button>
          <button onClick={() => setQuoteFor(null)} className={ghostBtn}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  function excerptList(recordId: string, conceptId: string) {
    const list = excerptsByKey.get(`${recordId}:${conceptId}`) ?? [];
    if (list.length === 0) return null;
    return (
      <ul className="mt-1 flex flex-col gap-1">
        {list.map((e) => (
          <li
            key={e.id}
            className="rounded-lg bg-zinc-50 px-2 py-1 text-xs leading-5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
          >
            &ldquo;{e.quote}&rdquo;
            {e.page !== null && (
              <span className="text-zinc-500 dark:text-zinc-400"> (p. {e.page})</span>
            )}{" "}
            {codebookReady && (
              <button
                onClick={() => toggleExample(e)}
                className={`mr-1 underline underline-offset-2 ${
                  e.is_example
                    ? "text-teal-700 dark:text-teal-400"
                    : "text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
                title="Codebook examples are listed with the concept's definition and rules in the codebook export"
                aria-pressed={Boolean(e.is_example)}
              >
                {e.is_example ? "Codebook example" : "Use as codebook example"}
              </button>
            )}
            <button
              onClick={() => deleteExcerpt(e)}
              className="text-zinc-500 dark:text-zinc-400 hover:text-red-600"
              title="Remove quote"
            >
              &times;
            </button>
          </li>
        ))}
      </ul>
    );
  }

  // ------------------------------------------------------------------
  // Coding view
  // ------------------------------------------------------------------

  // ------------------------------------------------------------------
  // Matrix view
  // ------------------------------------------------------------------

  const cellRecord = cell ? shownRecords.find((r) => r.id === cell.recordId) ?? records?.find((r) => r.id === cell.recordId) ?? null : null;
  const cellConcept = cell ? concepts.find((c) => c.id === cell.conceptId) ?? null : null;
  const cellTag = cell ? tagByKey.get(`${cell.recordId}:${cell.conceptId}`) : undefined;

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <StageTabs
        stage="Synthesize"
        tabs={[
          {
            href: `/projects/${projectId}/read`,
            label: "Reading room",
            active: false,
          },
          {
            href: `/projects/${projectId}/concepts`,
            label: "Concept matrix",
            active: true,
          },
          {
            href: `/projects/${projectId}/concepts/check`,
            label: "Coding check",
            active: false,
          },
        ]}
      />
      <h1 className="mb-1 font-serif text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
        Concept matrix
      </h1>

      <p className="mb-6 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">
        Webster and Watson&apos;s concept centric synthesis: while reading a
        paper, tick the concepts it discusses and paste passages as evidence.
        The concept list is shared live with your whole team; add, rename,
        and merge freely as reading reshapes it. When new papers stop
        producing new concepts, the matrix is done and the review is written
        one concept at a time.
      </p>
      <p className="mb-6 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">
        Keep a codebook as you go: give each concept a definition and rules
        for assigning it, mark quotes that illustrate it, and group concepts
        under parent concepts during axial coding. Write dated memos on
        concepts and papers, and keep a project diary. Changes to a
        concept&apos;s name, definition, rules or parent are logged{" "}
        <Cite ids={["bandara2015"]} />.
      </p>

      {error && (
        <p className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      <section className={`${card} mb-6`}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Papers:
          </span>
          <label className="flex cursor-pointer items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-400">
            <input
              type="radio"
              checked={rowFilter === "included"}
              onChange={() => setRowFilter("included")}
            />
            Included after full text ({records ? records.filter((r) => ftIncluded.has(r.id)).length : 0})
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-400">
            <input
              type="radio"
              checked={rowFilter === "reading"}
              onChange={() => setRowFilter("reading")}
            />
            Whole full text reading set ({records?.length ?? 0})
          </label>
          <span className="flex-1" />
          <button
            onClick={exportMatrix}
            disabled={concepts.length === 0 || shownRecords.length === 0}
            className={ghostBtn}
          >
            Matrix CSV
          </button>
          <button
            onClick={exportQuotes}
            disabled={excerpts.length === 0}
            className={ghostBtn}
          >
            Quotes CSV
          </button>
          <button
            onClick={exportCodebook}
            disabled={concepts.length === 0}
            className={ghostBtn}
            title="Concept name, parent, definition, rules for assigning and marked examples"
          >
            Codebook CSV
          </button>
          <button
            onClick={exportConceptLog}
            disabled={!codebookReady}
            className={ghostBtn}
            title="Every concept created, renamed, redefined, moved, merged or deleted, with who and when"
          >
            Change log CSV
          </button>
        </div>
      </section>

      {codebookReady === false && (
        <p className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          Coding rules, parent concepts, codebook examples, memos and the
          change log need supabase/migrations/0045_concept_codebook.sql. Run
          it in the Supabase SQL Editor, then reload this page.
        </p>
      )}

      <section className={`${card} mb-6`}>
        <h2 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Concepts ({concepts.length})
        </h2>
        {concepts.length === 0 && (
          <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">
            No concepts yet. Add your first ones below
            {groupSeedLabels.length > 0 && (
              <>
                {" "}
                or start from your search string&apos;s concept groups; they
                are proto concepts you will split and rename while reading
              </>
            )}
            .
          </p>
        )}
        {concepts.length === 0 && groupSeedLabels.length > 0 && (
          <button onClick={seedFromGroups} className={`${ghostBtn} mb-3`}>
            Seed from search groups ({groupSeedLabels.length})
          </button>
        )}
        <ul className="flex flex-col gap-2">
          {tree.map(({ concept: c, depth }) => (
            <li
              key={c.id}
              className="rounded-lg border border-zinc-100 px-3 py-2 dark:border-zinc-800"
              style={depth > 0 ? { marginLeft: `${Math.min(depth, 4) * 1.5}rem` } : undefined}
            >
              {editing?.id === c.id ? (
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                    Name
                    <input
                      value={editing.label}
                      onChange={(e) =>
                        setEditing({ ...editing, label: e.target.value })
                      }
                      className={`${inputCls} w-full`}
                      autoFocus
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                    Definition: what the concept means, its key characteristics, scope and limits
                    <textarea
                      value={editing.description}
                      onChange={(e) =>
                        setEditing({ ...editing, description: e.target.value })
                      }
                      rows={2}
                      className={`${inputCls} w-full`}
                    />
                  </label>
                  {codebookReady && (
                    <>
                      <label className="flex flex-col gap-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                        Rules for assigning: when a passage is coded here and when it is not
                        <textarea
                          value={editing.coding_rules}
                          onChange={(e) =>
                            setEditing({ ...editing, coding_rules: e.target.value })
                          }
                          rows={2}
                          className={`${inputCls} w-full`}
                        />
                      </label>
                      <label className="flex flex-col gap-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                        Parent concept
                        <select
                          value={editing.parent_id}
                          onChange={(e) =>
                            setEditing({ ...editing, parent_id: e.target.value })
                          }
                          className={`${inputCls} w-full max-w-md`}
                        >
                          <option value="">None (top level)</option>
                          {(() => {
                            const below = descendantIds(concepts, c.id);
                            return ordered
                              .filter((x) => !below.has(x.id))
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  {conceptPath(concepts, x.id)}
                                </option>
                              ));
                          })()}
                        </select>
                      </label>
                    </>
                  )}
                  <div className="flex gap-2">
                    <button onClick={saveEdit} disabled={!editing.label.trim()} className={ghostBtn}>
                      Save
                    </button>
                    <button onClick={() => setEditing(null)} className={ghostBtn}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                    <p className="text-sm text-zinc-800 dark:text-zinc-200">
                      {c.label}
                    </p>
                    {c.description && (
                      <p className="text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                        {c.description}
                      </p>
                    )}
                    {c.coding_rules && (
                      <p className="text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                        <span className="font-medium">Rules:</span> {c.coding_rules}
                      </p>
                    )}
                  </div>
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    {paperCountByConcept.get(c.id) ?? 0}{" "}
                    {(paperCountByConcept.get(c.id) ?? 0) === 1 ? "paper" : "papers"}
                  </span>
                  <button
                    onClick={() =>
                      setEditing({
                        id: c.id,
                        label: c.label,
                        description: c.description ?? "",
                        coding_rules: c.coding_rules ?? "",
                        parent_id: c.parent_id ?? "",
                      })
                    }
                    className={ghostBtn}
                  >
                    Edit
                  </button>
                  {codebookReady && (
                    <button
                      onClick={() => setMemosFor(memosFor === c.id ? null : c.id)}
                      className={ghostBtn}
                      aria-expanded={memosFor === c.id}
                    >
                      Memos ({memoCountByConcept.get(c.id) ?? 0})
                    </button>
                  )}
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) mergeConcepts(c.id, e.target.value);
                      e.target.value = "";
                    }}
                    className={`${inputCls} text-xs`}
                    title="Merge this concept into another"
                  >
                    <option value="">Merge into...</option>
                    {ordered
                      .filter((x) => x.id !== c.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {conceptPath(concepts, x.id)}
                        </option>
                      ))}
                  </select>
                  <button
                    onClick={() => deleteConcept(c)}
                    className="text-sm text-zinc-500 dark:text-zinc-400 transition-colors hover:text-red-600"
                    title="Delete concept"
                  >
                    &times;
                  </button>
                </div>
              )}
              {memosFor === c.id && editing?.id !== c.id && (
                <div className="mt-2 border-t border-zinc-100 pt-2 dark:border-zinc-800">
                  <MemoList
                    projectId={projectId}
                    userId={userId}
                    memos={memos.filter((m) => m.concept_id === c.id)}
                    onChange={(_, changed, removed) =>
                      setMemos((all) =>
                        removed
                          ? all.filter((m) => m.id !== changed.id)
                          : all.some((m) => m.id === changed.id)
                            ? all.map((m) => (m.id === changed.id ? changed : m))
                            : [...all, changed]
                      )
                    }
                    link={{ concept_id: c.id }}
                    defaultKind="concept"
                    nameOf={nameOf}
                    describeLink={(m) =>
                      m.record_id
                        ? records?.find((r) => r.id === m.record_id)?.title ?? null
                        : null
                    }
                    compact
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center gap-2">
          <input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key === "Enter") {
                const row = await addConcept(newLabel);
                if (row) setNewLabel("");
              }
            }}
            placeholder="New concept..."
            className={`${inputCls} w-64`}
          />
          <button
            onClick={async () => {
              const row = await addConcept(newLabel);
              if (row) setNewLabel("");
            }}
            disabled={!newLabel.trim()}
            className={ghostBtn}
          >
            Add
          </button>
        </div>
      </section>

      <section className={`${card} mb-6`}>
        <h2 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Matrix ({shownRecords.length} papers)
        </h2>
        <AwaitingNote
          count={rowFilter === "included" ? awaitingTa + awaitingFt : awaitingTa}
          className="-mt-1 mb-3"
        />
        {records === null ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading...</p>
        ) : shownRecords.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {rowFilter === "included"
              ? "No papers are included after full text yet; switch to the whole reading set above to start coding while you read."
              : "No papers have passed title/abstract screening yet."}
          </p>
        ) : concepts.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Add a first concept above, then open a paper with Code to start
            ticking.
          </p>
        ) : (
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-20 bg-white px-2 pb-2 text-left text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400 dark:bg-zinc-900">
                    Paper
                  </th>
                  {ordered.map((c) => {
                    const path = conceptPath(concepts, c.id);
                    const depth = depthOf.get(c.id) ?? 0;
                    return (
                      <th
                        key={c.id}
                        className="sticky top-0 z-10 max-w-28 bg-white px-2 pb-2 text-left align-bottom text-xs font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400"
                        title={c.description ? `${path}: ${c.description}` : path}
                      >
                        {depth > 0 && c.parent_id && (
                          <span className="block max-w-24 truncate text-[10px] font-normal">
                            {concepts.find((x) => x.id === c.parent_id)?.label} &rsaquo;
                          </span>
                        )}
                        <span className="block max-w-24 truncate">{c.label}</span>
                      </th>
                    );
                  })}
                  <th className="sticky top-0 z-10 bg-white dark:bg-zinc-900" />
                </tr>
              </thead>
              <tbody>
                {shownRecords.map((r) => (
                  <tr key={r.id}>
                    <td
                      className="sticky left-0 z-10 max-w-72 border-t border-zinc-100 bg-white px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-900"
                      title={r.title}
                    >
                      <span className="block max-w-64 truncate text-zinc-800 dark:text-zinc-200">
                        {r.title}
                      </span>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        {[r.year, ftIncluded.has(r.id) ? "included" : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </td>
                    {ordered.map((c) => {
                      const t = tagByKey.get(`${r.id}:${c.id}`);
                      const q = excerptsByKey.get(`${r.id}:${c.id}`)?.length ?? 0;
                      return (
                        <td
                          key={c.id}
                          className="border-t border-zinc-100 px-2 py-1.5 text-center dark:border-zinc-800"
                        >
                          <button
                            onClick={() =>
                              setCell({ recordId: r.id, conceptId: c.id })
                            }
                            className={
                              t
                                ? "font-medium text-emerald-600 dark:text-emerald-400"
                                : "text-zinc-300 dark:text-zinc-600"
                            }
                            title={
                              t
                                ? `${c.label}${t.unit ? ` (${t.unit})` : ""}${
                                    q ? `, ${q} quote${q === 1 ? "" : "s"}` : ""
                                  }`
                                : `Not ticked: ${c.label}`
                            }
                          >
                            {t ? "✓" : "·"}
                            {q > 0 && (
                              <sup className="ml-0.5 text-[10px]">{q}</sup>
                            )}
                          </button>
                        </td>
                      );
                    })}
                    <td className="border-t border-zinc-100 px-2 py-1.5 text-right dark:border-zinc-800">
                      {ftIncluded.has(r.id) ? (
                        <Link
                          href={`/projects/${projectId}/read?record=${r.id}`}
                          className={ghostBtn}
                          title="Open this paper in the reading room, the one place papers are read and coded"
                        >
                          Code
                        </Link>
                      ) : (
                        <span
                          className="text-xs text-zinc-400 dark:text-zinc-500"
                          title="Joins the reading room once full text screening settles on include; until then, click a matrix cell to tick concepts or paste a quote by hand"
                        >
                          in screening
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cell && cellRecord && cellConcept && (
        <section className={`${card} mb-6`}>
          <div className="mb-2 flex items-start justify-between gap-3">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              {cellConcept.label} &middot; {cellRecord.title}
            </h2>
            <button onClick={() => setCell(null)} className={ghostBtn}>
              Close
            </button>
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={Boolean(cellTag)}
                onChange={() => toggleTag(cell.recordId, cell.conceptId)}
              />
              This paper discusses the concept
            </label>
            {cellTag && (
              <div className="flex flex-col gap-2">
                <input
                  key={`u-${cellTag.id}`}
                  defaultValue={cellTag.unit ?? ""}
                  onBlur={(e) => updateTagField(cellTag, "unit", e.target.value)}
                  placeholder="Unit of analysis (optional, e.g. organizational)"
                  className={`${inputCls} w-full max-w-md`}
                />
                <textarea
                  key={`n-${cellTag.id}`}
                  defaultValue={cellTag.note ?? ""}
                  onBlur={(e) => updateTagField(cellTag, "note", e.target.value)}
                  placeholder="Note (optional)"
                  rows={2}
                  className={`${inputCls} w-full max-w-md`}
                />
                {excerptList(cell.recordId, cell.conceptId)}
                {quoteBox(cell.recordId, cell.conceptId)}
              </div>
            )}
          </div>
        </section>
      )}

      {codebookReady && (
        <section className={`${card} mb-6`}>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Memos and project diary ({memos.length})
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {([{ id: "all", label: "All" }, ...MEMO_KINDS] as { id: MemoKind | "all"; label: string }[]).map(
                (k) => (
                  <button
                    key={k.id}
                    onClick={() => setMemoFilter(k.id)}
                    aria-pressed={memoFilter === k.id}
                    className={
                      memoFilter === k.id
                        ? "rounded-md border border-teal-700 bg-teal-700 px-3 py-1.5 text-xs text-white dark:border-teal-400 dark:bg-teal-400 dark:text-teal-950"
                        : ghostBtn
                    }
                  >
                    {k.label} (
                    {k.id === "all" ? memos.length : memos.filter((m) => m.kind === k.id).length})
                  </button>
                )
              )}
            </div>
          </div>
          <p className="mb-3 max-w-3xl text-xs leading-5 text-zinc-600 dark:text-zinc-400">
            Every memo is dated and signed. Memos written here stand alone,
            as the project diary; memos on a concept or a paper are written
            from its Memos button or in the reading room, and all of them
            appear here.
          </p>
          <MemoList
            projectId={projectId}
            userId={userId}
            memos={memoFilter === "all" ? memos : memos.filter((m) => m.kind === memoFilter)}
            onChange={(_, changed, removed) =>
              setMemos((all) =>
                removed
                  ? all.filter((m) => m.id !== changed.id)
                  : all.some((m) => m.id === changed.id)
                    ? all.map((m) => (m.id === changed.id ? changed : m))
                    : [...all, changed]
              )
            }
            link={{}}
            defaultKind={memoFilter === "all" ? "diary" : memoFilter}
            nameOf={nameOf}
            describeLink={(m) => {
              const parts: string[] = [];
              if (m.concept_id) {
                const cpt = concepts.find((x) => x.id === m.concept_id);
                if (cpt) parts.push(cpt.label);
              }
              if (m.record_id) {
                const r = records?.find((x) => x.id === m.record_id);
                if (r) parts.push(r.title.length > 60 ? `${r.title.slice(0, 57)}...` : r.title);
              }
              return parts.length ? parts.join(" · ") : null;
            }}
            emptyText="No memos yet."
          />
          <MethodSources
            sources={[{ id: "bandara2015", where: "pp. 170, 177 and 201" }]}
            className="mt-4"
          />
        </section>
      )}
    </main>
  );
}
