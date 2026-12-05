"use client";

import BrandMark from "@/components/BrandMark";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { parseRis } from "@/lib/ris";
import { parseBibtex } from "@/lib/bibtex";
import { parseCsv, guessMapping, rowsToRefs, type ColumnMapping } from "@/lib/csv";
import type { ParsedRef } from "@/lib/types";
import { importRefs } from "@/lib/importRefs";
import { zApi } from "@/lib/zotero/clientApi";
import { plainRef, type ZoteroRef } from "@/lib/zotero/map";
import { rememberItems } from "@/lib/zotero/remember";
import { mApi } from "@/lib/mendeley/clientApi";
import { plainRef as mendeleyPlainRef, type MendeleyRef } from "@/lib/mendeley/map";
import { rememberDocuments } from "@/lib/mendeley/remember";

const FIELD_LABELS: { key: keyof ColumnMapping; label: string }[] = [
  { key: "title", label: "Title (required)" },
  { key: "authors", label: "Authors" },
  { key: "year", label: "Year" },
  { key: "venue", label: "Venue / source" },
  { key: "abstract", label: "Abstract" },
  { key: "doi", label: "DOI" },
  { key: "url", label: "URL" },
];

/**
 * Reusable import panel. When databaseId is set, the created batch and
 * its records are linked to that database for provenance.
 */
export default function ImportClient({
  projectId,
  userId,
  databaseId = null,
  sourceLabelDefault = "",
  onDone,
}: {
  projectId: string;
  userId: string;
  databaseId?: string | null;
  sourceLabelDefault?: string;
  onDone?: () => void;
}) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState(sourceLabelDefault);
  const [refs, setRefs] = useState<ParsedRef[] | null>(null);
  const [csvRows, setCsvRows] = useState<string[][] | null>(null);
  const [csvHeader, setCsvHeader] = useState<string[] | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  // Zotero as a source (migration 0032), offered once the review is
  // connected in Project settings.
  const [zoteroOn, setZoteroOn] = useState(false);
  // Or Mendeley (migration 0040); a review links to one of the two.
  const [mendeleyOn, setMendeleyOn] = useState(false);
  const [source, setSource] = useState<"file" | "zotero" | "mendeley">("file");
  const [mendeleyRefs, setMendeleyRefs] = useState<MendeleyRef[] | null>(null);
  const [collections, setCollections] = useState<{ key: string; path: string; numItems: number | null }[] | null>(null);
  const [collectionKey, setCollectionKey] = useState("");
  // The loaded Zotero items, parallel to refs, and what to watch.
  const [zoteroRefs, setZoteroRefs] = useState<ZoteroRef[] | null>(null);
  const [zoteroVersion, setZoteroVersion] = useState<number | null>(null);
  const [zoteroCollection, setZoteroCollection] = useState<{ key: string; path: string } | null>(null);
  const [keepSynced, setKeepSynced] = useState(true);
  const [loadingZotero, setLoadingZotero] = useState(false);

  useEffect(() => {
    // Fetch-on-mount; a database without 0032 just never offers Zotero.
    createClient()
      .from("zotero_links")
      .select("project_id")
      .eq("project_id", projectId)
      .maybeSingle()
      .then(({ data }) => setZoteroOn(Boolean(data)));
    createClient()
      .from("mendeley_links")
      .select("project_id")
      .eq("project_id", projectId)
      .maybeSingle()
      .then(({ data }) => setMendeleyOn(Boolean(data)));
  }, [projectId]);

  const manager = source === "mendeley" ? "Mendeley" : "Zotero";

  async function chooseSource(next: "file" | "zotero" | "mendeley") {
    reset();
    setFileName(null);
    if (next !== source) {
      setCollections(null);
      setCollectionKey("");
    }
    setSource(next);
    if (next !== "file") {
      setLoadingZotero(true);
      const r =
        next === "mendeley"
          ? await mApi<{ collections?: { key: string; path: string; numItems: number | null }[] }>("folders", projectId)
          : await zApi<{ collections?: { key: string; path: string; numItems: number | null }[] }>(
              "collections",
              projectId
            );
      setLoadingZotero(false);
      if (r.error) {
        setError(r.error);
        return;
      }
      setCollections(r.collections ?? []);
      if (!r.collections?.length) {
        setError(
          next === "mendeley"
            ? "This Mendeley library has no collections yet. Create one in Mendeley and put the search results in it."
            : "This Zotero library has no collections yet. Create one in Zotero and put the search results in it."
        );
      }
    }
  }

  async function loadZotero() {
    const col = collections?.find((c) => c.key === collectionKey);
    if (!col) return;
    reset();
    setLoadingZotero(true);
    if (source === "mendeley") {
      const r = await mApi<{ refs?: MendeleyRef[] }>("items", projectId, { folderId: col.key });
      setLoadingZotero(false);
      if (r.error) {
        setError(r.error);
        return;
      }
      const mrefs = r.refs ?? [];
      if (mrefs.length === 0) {
        setError("No references found in this collection.");
        return;
      }
      setFileName(`Mendeley: ${col.path}`);
      if (!sourceLabel) setSourceLabel(sourceLabelDefault || col.path);
      setRefs(mrefs.map(mendeleyPlainRef));
      setMendeleyRefs(mrefs);
      setZoteroCollection({ key: col.key, path: col.path });
      return;
    }
    const r = await zApi<{ refs?: ZoteroRef[]; skipped?: number; version?: number | null }>("items", projectId, {
      collectionKey: col.key,
    });
    setLoadingZotero(false);
    if (r.error) {
      setError(r.error);
      return;
    }
    const zrefs = r.refs ?? [];
    if (zrefs.length === 0) {
      setError("No references found in this collection (notes and attachments are skipped).");
      return;
    }
    setFileName(`Zotero: ${col.path}`);
    if (!sourceLabel) setSourceLabel(sourceLabelDefault || col.path);
    setRefs(zrefs.map(plainRef));
    setZoteroRefs(zrefs);
    setZoteroVersion(r.version ?? null);
    setZoteroCollection({ key: col.key, path: col.path });
  }

  function reset() {
    setRefs(null);
    setCsvRows(null);
    setCsvHeader(null);
    setMapping(null);
    setError(null);
    setResult(null);
    setProgress(null);
    setZoteroRefs(null);
    setMendeleyRefs(null);
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    reset();
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    if (!sourceLabel) {
      setSourceLabel(sourceLabelDefault || file.name.replace(/\.[^.]+$/, ""));
    }
    const text = await file.text();
    const lower = file.name.toLowerCase();

    if (lower.endsWith(".csv") || lower.endsWith(".tsv")) {
      const rows = parseCsv(
        lower.endsWith(".tsv") ? text.replace(/\t/g, ",") : text
      );
      if (rows.length < 2) {
        setError("The CSV appears to be empty or has no data rows.");
        return;
      }
      const header = rows[0];
      const dataRows = rows.slice(1);
      const guessed = guessMapping(header);
      setCsvHeader(header);
      setCsvRows(dataRows);
      setMapping(guessed);
      if (guessed.title === null) {
        setError(
          "Could not find a title column automatically. Pick it below before importing."
        );
      } else {
        setRefs(rowsToRefs(dataRows, guessed));
      }
    } else if (lower.endsWith(".bib") || lower.endsWith(".bibtex")) {
      const parsed = parseBibtex(text);
      if (parsed.length === 0) {
        setError("No records found in this BibTeX file.");
        return;
      }
      setRefs(parsed);
    } else {
      // Treat everything else (.ris, .txt) as RIS.
      const parsed = parseRis(text);
      if (parsed.length === 0) {
        setError(
          "No records found. Expected a RIS, BibTeX, or CSV export from the database."
        );
        return;
      }
      setRefs(parsed);
    }
  }

  function updateMapping(key: keyof ColumnMapping, value: string) {
    if (!mapping || !csvRows) return;
    const next = { ...mapping, [key]: value === "" ? null : parseInt(value, 10) };
    setMapping(next);
    setError(null);
    if (next.title !== null) {
      setRefs(rowsToRefs(csvRows, next));
    } else {
      setRefs(null);
    }
  }

  async function runImport() {
    if (!refs || refs.length === 0) return;
    setImporting(true);
    setError(null);
    setResult(null);
    const supabase = createClient();

    // The same file imported twice for the same database is almost
    // always an accident; it would only create duplicate records.
    if (fileName) {
      let priorQuery = supabase
        .from("import_batches")
        .select("record_count, created_at")
        .eq("project_id", projectId)
        .eq("filename", fileName)
        .order("created_at")
        .limit(1);
      priorQuery = databaseId
        ? priorQuery.eq("database_id", databaseId)
        : priorQuery.is("database_id", null);
      const { data: prior } = await priorQuery;
      if (prior && prior.length > 0) {
        const ok = window.confirm(
          `"${fileName}" was already imported here on ${new Date(prior[0].created_at).toLocaleDateString()} (${prior[0].record_count} records). Importing it again only creates duplicates. Import anyway?`
        );
        if (!ok) {
          setImporting(false);
          return;
        }
      }
    }

    let out;
    try {
      out = await importRefs(supabase, {
        projectId,
        userId,
        databaseId,
        fileName,
        sourceLabel: sourceLabel || null,
        refs,
        onProgress: setProgress,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setImporting(false);
      return;
    }

    // Remember each record's Zotero item, so sending to Zotero reuses
    // it, and its tags, notes and PDF can be read.
    let watching = false;
    if (zoteroRefs && zoteroRefs.length === out.recordIds.length) {
      await rememberItems(supabase, projectId, out.recordIds, zoteroRefs, zoteroVersion);
      if (keepSynced && zoteroCollection) {
        const { error: wErr } = await supabase.from("zotero_watches").upsert(
          {
            project_id: projectId,
            collection_key: zoteroCollection.key,
            collection_path: zoteroCollection.path,
            database_id: databaseId,
            source_label: sourceLabel || null,
            last_version: zoteroVersion ?? 0,
            created_by: userId,
          },
          { onConflict: "project_id,collection_key" }
        );
        watching = !wErr;
      }
    }
    if (mendeleyRefs && mendeleyRefs.length === out.recordIds.length) {
      await rememberDocuments(supabase, projectId, out.recordIds, mendeleyRefs);
      if (keepSynced && zoteroCollection) {
        const { error: wErr } = await supabase.from("mendeley_watches").upsert(
          {
            project_id: projectId,
            folder_id: zoteroCollection.key,
            folder_path: zoteroCollection.path,
            database_id: databaseId,
            source_label: sourceLabel || null,
            created_by: userId,
          },
          { onConflict: "project_id,folder_id" }
        );
        watching = !wErr;
      }
    }

    setProgress(null);
    setImporting(false);
    setResult(
      `Imported ${out.imported} records: ${out.imported - out.duplicates} new, ${out.duplicates} marked as duplicates (matching DOI, or matching title confirmed by a shared author or year).` +
        (out.uncorroborated > 0
          ? ` ${out.uncorroborated} title match(es) had no author or year confirmation and were kept as unique; check them in the records table if that seems off.`
          : "") +
        (watching
          ? mendeleyRefs
            ? " New documents added to this Mendeley collection will be imported automatically, and PDFs, tags and notes from Mendeley are being read in the background."
            : " New items added to this Zotero collection will be imported automatically, and PDFs, tags and notes from Zotero are being read in the background."
          : "")
    );
    setRefs(null);
    setCsvRows(null);
    setCsvHeader(null);
    setFileName(null);
    setZoteroRefs(null);
    setMendeleyRefs(null);
    onDone?.();
    if (zoteroRefs) zApi("pull", projectId).catch(() => {});
    if (mendeleyRefs) mApi("pull", projectId).catch(() => {});
  }

  const withAbstract = refs?.filter((r) => r.abstract).length ?? 0;
  const withDoi = refs?.filter((r) => r.doi).length ?? 0;

  const toggleCls = (on: boolean) =>
    `rounded-md border px-3 py-1.5 text-sm transition-colors ${
      on
        ? "border-teal-700 bg-teal-700 text-white dark:border-teal-400 dark:bg-teal-400 dark:text-teal-950"
        : "border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
    }`;

  return (
    <div className="flex flex-col gap-3">
      {(zoteroOn || mendeleyOn) && (
        <div className="flex items-center gap-2" role="group" aria-label="Import from">
          <button type="button" onClick={() => chooseSource("file")} className={toggleCls(source === "file")}>
            From a file
          </button>
          {zoteroOn && (
            <button type="button" onClick={() => chooseSource("zotero")} className={`${toggleCls(source === "zotero")} inline-flex items-center gap-1.5`}>
              <BrandMark name="zotero" size={14} plain />
              From Zotero
            </button>
          )}
          {mendeleyOn && (
            <button type="button" onClick={() => chooseSource("mendeley")} className={`${toggleCls(source === "mendeley")} inline-flex items-center gap-1.5`}>
              <BrandMark name="mendeley" size={14} plain />
              From Mendeley
            </button>
          )}
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Source label (used in PRISMA counts)
          <input
            className="h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            placeholder="e.g. Scopus 2026-08-18"
            value={sourceLabel}
            onChange={(e) => setSourceLabel(e.target.value)}
          />
        </label>
        {source !== "file" ? (
          <div className="flex flex-1 items-end gap-2">
            <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
              {source === "mendeley" ? "Mendeley collection" : "Zotero collection"}
              <select
                className="h-10 rounded-lg border border-zinc-300 bg-white px-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                value={collectionKey}
                onChange={(e) => setCollectionKey(e.target.value)}
                disabled={loadingZotero || !collections?.length}
              >
                <option value="">
                  {collections === null
                    ? "Loading collections..."
                    : "Choose a collection"}
                </option>
                {(collections ?? []).map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.path}
                    {c.numItems !== null ? ` (${c.numItems})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={loadZotero}
              disabled={loadingZotero || !collectionKey}
              className="h-10 rounded-md border border-zinc-300 px-4 text-sm text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {loadingZotero ? "Loading..." : "Load"}
            </button>
          </div>
        ) : (
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
          File (.ris, .bib, .csv, .txt)
          <input
            type="file"
            accept=".ris,.txt,.csv,.tsv,.bib,.bibtex"
            onChange={onFile}
            className="text-sm text-zinc-600 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-4 file:py-2 file:text-sm file:font-medium file:text-zinc-50 dark:text-zinc-400 dark:file:bg-zinc-50 dark:file:text-zinc-900"
          />
        </label>
        )}
      </div>

      {csvHeader && mapping && (
        <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <h3 className="mb-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            Column mapping
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELD_LABELS.map(({ key, label }) => (
              <label
                key={key}
                className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                {label}
                <select
                  className="h-10 rounded-lg border border-zinc-300 bg-white px-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                  value={mapping[key] ?? ""}
                  onChange={(e) => updateMapping(key, e.target.value)}
                >
                  <option value="">(none)</option>
                  {csvHeader.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {refs && refs.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <span className="text-sm text-zinc-700 dark:text-zinc-300">
            <strong>{refs.length}</strong> records parsed · {withAbstract} with
            abstract · {withDoi} with DOI
          </span>
          {(zoteroRefs || mendeleyRefs) && (
            <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
              <input type="checkbox" checked={keepSynced} onChange={(e) => setKeepSynced(e.target.checked)} />
              Keep this collection in sync (import {manager === "Mendeley" ? "documents" : "items"} added later)
            </label>
          )}
          <button
            onClick={runImport}
            disabled={importing}
            className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
          >
            {importing ? (progress ?? "Importing...") : "Import"}
          </button>
        </div>
      )}

      {result && (
        <p className="rounded-lg border border-teal-300 bg-teal-50 px-4 py-3 text-sm text-teal-800 dark:border-teal-800 dark:bg-teal-950 dark:text-teal-200">
          {result}
        </p>
      )}
    </div>
  );
}
