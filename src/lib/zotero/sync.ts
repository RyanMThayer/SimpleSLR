import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken } from "@/lib/openproject/crypto";
import { recordScreening, type RecordScreening } from "@/lib/openproject/progress";
import { importRefs } from "@/lib/importRefs";
import { loadNoteExtraction } from "@/lib/extractionNote";
import { rememberItems } from "./remember";
import {
  ZoteroError,
  changedSince,
  childrenOf,
  collectionItemsSince,
  createCollection,
  createItems,
  deletedSince,
  itemsByKey,
  rawCollections,
  updateCollections,
  updateItems,
  zoteroClient,
  type ZClient,
} from "./api";
import {
  INCLUDED_COLLECTION_NAME,
  PARENT_COLLECTION_NAME,
  LEGACY_STAGE_NAMES,
  STAGE_COLLECTIONS,
  itemToRef,
  libraryPrefix,
  managedTags,
  mergeCollections,
  mergeTags,
  noteHtml,
  plainRef,
  recordToItem,
  stageCollectionsOf,
  stageKeysFor,
  stateHash,
  summarizeChildren,
  tagsOf,
  type NoteContent,
  type RecordForZotero,
  type RecordState,
  type StageCollection,
  type ZoteroItem,
  type ZoteroItemData,
  type ZoteroRef,
} from "./map";

/**
 * SERVER ONLY. Two-way Zotero sync for one review.
 *
 * pull (Zotero -> SimpleSLR), any member, also runs in the background:
 *   new items in watched collections are imported; tags, notes and the
 *   PDF attachment of every linked item are read; PDFs of studies that
 *   passed title and abstract screening are copied into the reading room.
 * push (SimpleSLR -> Zotero), any member, on request:
 *   included studies missing from Zotero are created; every linked item
 *   gets decision, reason and concept tags, sits in the matching
 *   "SimpleSLR" subcollection, and carries a note with codes and
 *   excerpts. Only tags starting "SLR" and the SimpleSLR collections and
 *   note are ever changed; everything else on an item is left alone.
 *
 * Both work in slices of about 40 seconds (the serverless time limit)
 * and report done: false when more remains, so callers just repeat.
 */

export type ZoteroLinkRow = {
  project_id: string;
  library_type: "user" | "group";
  library_id: string;
  library_name: string | null;
  key_hint: string | null;
  included_collection_key: string | null;
  parent_collection_key?: string | null;
  stage_collections?: Partial<Record<StageCollection, string>> | null;
  library_version?: number | null;
  last_pushed_at: string | null;
  last_push_count: number | null;
  last_error: string | null;
  last_pulled_at?: string | null;
  last_pull_error?: string | null;
};

type ItemRow = {
  record_id: string;
  item_key: string;
  pdf_key: string | null;
  pdf_missing: boolean;
  zotero_notes: { key: string; text: string }[] | null;
  pulled_version: number | null;
  pushed_state: string | null;
  note_key: string | null;
};

export const MISSING_TABLES =
  "The Zotero integration needs database migrations 0032_zotero.sql and 0033_zotero_sync.sql. Run them in the Supabase SQL Editor first.";

export function isMissingTables(message: string): boolean {
  return /zotero_\w+.*(does not exist|schema cache)|function public\.zotero|column .*(pdf_key|pushed_state|library_version|zotero_tags)/i.test(
    message
  );
}

const SLICE_MS = 40_000;
const MAX_PDF_BYTES = 45 * 1024 * 1024;

export async function loadLink(supabase: SupabaseClient, projectId: string): Promise<ZoteroLinkRow | null> {
  const { data, error } = await supabase.from("zotero_links").select("*").eq("project_id", projectId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ZoteroLinkRow | null) ?? null;
}

/** A client for the review's library, using the stored key. */
export async function clientFor(
  supabase: SupabaseClient,
  projectId: string,
  link: ZoteroLinkRow
): Promise<ZClient> {
  const { data, error } = await supabase.rpc("zotero_key", { p_project: projectId });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("No Zotero key is saved for this review. A project owner can connect Zotero in Project settings.");
  return zoteroClient(decryptToken(data as string), libraryPrefix(link.library_type, link.library_id));
}

/** Every row of a query, 1000 at a time. */
async function all<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function itemRows(supabase: SupabaseClient, projectId: string): Promise<ItemRow[]> {
  return all<ItemRow>((a, b) =>
    supabase
      .from("zotero_items")
      .select("record_id, item_key, pdf_key, pdf_missing, zotero_notes, pulled_version, pushed_state, note_key")
      .eq("project_id", projectId)
      .range(a, b)
  );
}

async function recordSync(supabase: SupabaseClient, projectId: string, state: Record<string, unknown>) {
  await supabase.rpc("zotero_record_sync", { p_project: projectId, p_state: state });
}

async function projectRow(supabase: SupabaseClient, projectId: string) {
  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .single();
  if (error || !data) throw new Error(error?.message ?? "Review not found.");
  // refs_send_all arrives with migration 0043; missing means on, the default.
  return data as {
    id: string;
    required_opinions_ta: number;
    required_opinions_ft: number;
    refs_send_all?: boolean;
    extraction_enabled?: boolean;
    extraction_mode?: string;
  };
}

/** Map rows for one Zotero key, in a stable order. */
function byItemKey(rows: ItemRow[]): Map<string, ItemRow[]> {
  const m = new Map<string, ItemRow[]>();
  for (const r of rows) m.set(r.item_key, [...(m.get(r.item_key) ?? []), r]);
  return m;
}

// =================================================================
// PULL: Zotero -> SimpleSLR
// =================================================================

export type PullResult = {
  done: boolean;
  imported: number;
  refreshed: number;
  pdfs: number;
  remaining: number;
};

export async function pullFromZotero(
  supabase: SupabaseClient,
  projectId: string,
  userId: string
): Promise<PullResult> {
  const started = Date.now();
  const timeLeft = () => SLICE_MS - (Date.now() - started);
  const link = await loadLink(supabase, projectId);
  if (!link) throw new Error("Zotero is not connected for this review.");
  const z = await clientFor(supabase, projectId, link);
  let imported = 0;
  let refreshed = 0;
  let pdfs = 0;

  try {
    // The library's version now; everything below is read up to it.
    const head = await z.get<unknown[]>(`/${z.prefix}/items/top?format=json&limit=1`);
    const libVersion = head.version ?? 0;

    // ---- 1. Watched collections: import what is new.
    const { data: watches } = await supabase.from("zotero_watches").select("*").eq("project_id", projectId);
    let rows = await itemRows(supabase, projectId);
    const known = new Set(rows.map((r) => r.item_key));
    for (const w of (watches ?? []) as {
      collection_key: string;
      collection_path: string | null;
      database_id: string | null;
      source_label: string | null;
      last_version: number;
      last_imported: number;
    }[]) {
      if (timeLeft() < 15_000) break;
      const { items, version } = await collectionItemsSince(z, w.collection_key, w.last_version);
      const fresh = items
        .filter((i) => !known.has(i.key))
        .map(itemToRef)
        .filter((r): r is ZoteroRef => r !== null);
      if (fresh.length > 0) {
        const out = await importRefs(supabase, {
          projectId,
          userId,
          databaseId: w.database_id,
          fileName: `Zotero: ${w.collection_path ?? w.collection_key} (new items ${new Date().toISOString().slice(0, 10)})`,
          sourceLabel: w.source_label,
          refs: fresh.map(plainRef),
        });
        await rememberItems(supabase, projectId, out.recordIds, fresh, libVersion);
        fresh.forEach((f) => known.add(f.zoteroKey));
        imported += fresh.length;
      }
      await supabase
        .from("zotero_watches")
        .update({
          last_version: version ?? libVersion,
          last_checked_at: new Date().toISOString(),
          last_imported: w.last_imported + fresh.length,
        })
        .eq("project_id", projectId)
        .eq("collection_key", w.collection_key);
    }
    if (imported > 0) rows = await itemRows(supabase, projectId);

    // ---- 2. What changed in Zotero since the last pull.
    const groups = byItemKey(rows);
    const stale = new Set<string>(rows.filter((r) => r.pulled_version === null).map((r) => r.item_key));
    const prev = link.library_version ?? null;
    let versionReached = prev ?? libVersion;
    if (prev !== null && prev < libVersion && timeLeft() > 10_000) {
      const changed = await changedSince(z, prev);
      const tagUpdates = new Map<string, string[]>();
      for (const it of changed.items) {
        const parent = typeof it.data.parentItem === "string" ? it.data.parentItem : null;
        if (parent && groups.has(parent)) stale.add(parent);
        else if (!parent && groups.has(it.key)) {
          tagUpdates.set(it.key, tagsOf(it.data));
          stale.add(it.key);
        }
      }
      const gone = new Set(await deletedSince(z, prev));
      for (const r of rows) {
        if ((r.pdf_key && gone.has(r.pdf_key)) || (r.zotero_notes ?? []).some((n) => gone.has(n.key))) stale.add(r.item_key);
      }
      for (const [key, tags] of tagUpdates) {
        await supabase.from("zotero_items").update({ zotero_tags: tags }).eq("project_id", projectId).eq("item_key", key);
      }
      if (changed.complete) versionReached = libVersion;
    } else if (prev === null) {
      versionReached = libVersion;
    }

    // ---- 3. Read tags, notes and the PDF of items not read yet.
    const queue = [...stale];
    while (queue.length > 0 && timeLeft() > 12_000) {
      const chunk = queue.splice(0, 25);
      const parents = new Map((await itemsByKey(z, chunk)).map((i) => [i.key, i]));
      for (const key of chunk) {
        if (timeLeft() < 8_000) {
          queue.unshift(key);
          continue;
        }
        const parent = parents.get(key);
        const ownNote = groups.get(key)?.find((r) => r.note_key)?.note_key ?? null;
        const children: ZoteroItem[] =
          parent && (parent.meta?.numChildren ?? 1) > 0 ? await childrenOf(z, key) : [];
        const sum = summarizeChildren(children, ownNote);
        const patch: Record<string, unknown> = {
          pulled_version: libVersion,
          zotero_notes: sum.notes,
          pdf_key: sum.pdfKey,
        };
        if (parent) patch.zotero_tags = tagsOf(parent.data);
        const prior = groups.get(key)?.[0];
        if (prior && prior.pdf_key !== sum.pdfKey) patch.pdf_missing = false;
        await supabase.from("zotero_items").update(patch).eq("project_id", projectId).eq("item_key", key);
        refreshed++;
      }
    }

    // ---- 4. PDFs for studies past title and abstract screening.
    let pdfQueue: { recordId: string; pdfKey: string }[] = [];
    let pdfError: string | null = null;
    if (timeLeft() > 10_000) {
      const fresh = refreshed > 0 ? await itemRows(supabase, projectId) : rows;
      const withPdf = fresh.filter((r) => r.pdf_key && !r.pdf_missing);
      if (withPdf.length > 0) {
        const states = await recordScreening(supabase, await projectRow(supabase, projectId));
        const ids = withPdf.filter((r) => states.get(r.record_id)?.taIncluded).map((r) => r.record_id);
        const hasPdf = new Set<string>();
        for (let i = 0; i < ids.length; i += 200) {
          const { data } = await supabase
            .from("records")
            .select("id, fulltext_path")
            .in("id", ids.slice(i, i + 200));
          (data ?? []).forEach((r: { id: string; fulltext_path: string | null }) => {
            if (r.fulltext_path) hasPdf.add(r.id);
          });
        }
        pdfQueue = withPdf
          .filter((r) => states.get(r.record_id)?.taIncluded && !hasPdf.has(r.record_id))
          .map((r) => ({ recordId: r.record_id, pdfKey: r.pdf_key! }));
      }
    }
    while (pdfQueue.length > 0 && timeLeft() > 8_000) {
      const job = pdfQueue.shift()!;
      const buf = await z.file(job.pdfKey, MAX_PDF_BYTES).catch(() => null);
      const isPdf = buf !== null && new TextDecoder().decode(new Uint8Array(buf.slice(0, 5))) === "%PDF-";
      if (!buf || !isPdf) {
        await supabase.from("zotero_items").update({ pdf_missing: true }).eq("project_id", projectId).eq("record_id", job.recordId);
        continue;
      }
      const path = `${projectId}/${job.recordId}.pdf`;
      const { error: upErr } = await supabase.storage
        .from("fulltexts")
        .upload(path, buf, { upsert: true, contentType: "application/pdf" });
      if (upErr) {
        // Storage full or not set up: stop here and say why.
        pdfError = /bucket not found/i.test(upErr.message)
          ? "PDF storage is not set up yet: run supabase/migrations/0007_fulltext.sql in the Supabase SQL Editor."
          : `Could not store a PDF from Zotero: ${upErr.message}`;
        pdfQueue.unshift(job);
        break;
      }
      await supabase
        .from("records")
        .update({ fulltext_path: path, retrieval_status: null })
        .eq("id", job.recordId)
        .eq("project_id", projectId);
      pdfs++;
    }

    // Items not reached this time stay marked unread for the next run.
    for (let i = 0; i < queue.length; i += 100) {
      await supabase
        .from("zotero_items")
        .update({ pulled_version: null })
        .eq("project_id", projectId)
        .in("item_key", queue.slice(i, i + 100));
    }
    const remaining = queue.length + (pdfError ? 0 : pdfQueue.length);
    await recordSync(supabase, projectId, {
      library_version: versionReached,
      pulled: true,
      pull_error: pdfError,
    });
    return { done: remaining === 0, imported, refreshed, pdfs, remaining };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await recordSync(supabase, projectId, { pull_error: msg });
    if (e instanceof ZoteroError) throw new Error(msg);
    throw e;
  }
}

// =================================================================
// PUSH: SimpleSLR -> Zotero
// =================================================================

type Collections = { parent: string; stage: Partial<Record<StageCollection, string>> };

/**
 * The "SimpleSLR" collection with Included / Excluded subcollections.
 * A 0032-era top-level "SimpleSLR – Included" moves inside it.
 */
async function ensureCollections(z: ZClient, link: ZoteroLinkRow, sendAll: boolean): Promise<Collections> {
  const cols = await rawCollections(z);
  const byKey = new Map(cols.map((c) => [c.key, c]));
  let parent =
    (link.parent_collection_key && byKey.has(link.parent_collection_key) ? link.parent_collection_key : null) ??
    cols.find((c) => !c.data.parentCollection && c.data.name === PARENT_COLLECTION_NAME)?.key ??
    null;
  if (!parent) parent = await createCollection(z, PARENT_COLLECTION_NAME);

  const stored = link.stage_collections ?? {};
  const stage: Partial<Record<StageCollection, string>> = {};
  for (const k of stageKeysFor(sendAll)) {
    const name = STAGE_COLLECTIONS[k];
    const legacy = LEGACY_STAGE_NAMES[k];
    // Ours already, or one with the current or the earlier name.
    const existing =
      (stored[k] ? byKey.get(stored[k]!) : undefined) ??
      cols.find((c) => c.data.parentCollection === parent && c.data.name === name) ??
      (legacy ? cols.find((c) => c.data.parentCollection === parent && c.data.name === legacy) : undefined) ??
      // The 0032-era top-level "SimpleSLR – Included" moves inside.
      (k === "included"
        ? ((link.included_collection_key ? byKey.get(link.included_collection_key) : undefined) ??
          cols.find((c) => !c.data.parentCollection && c.data.name === INCLUDED_COLLECTION_NAME))
        : undefined);
    if (existing) {
      const right = existing.data.name === name && existing.data.parentCollection === parent;
      if (right || existing.version === undefined) {
        stage[k] = existing.key;
        continue;
      }
      // Renamed (and moved) in place, so its items stay.
      const errs = await updateCollections(z, [{ key: existing.key, version: existing.version, name, parentCollection: parent }]);
      if (errs.length === 0) {
        stage[k] = existing.key;
        continue;
      }
    }
    stage[k] = await createCollection(z, name, parent);
  }
  // A "Records screened" collection from an earlier send-all keeps its
  // key, so turning the setting off takes items out of it again.
  if (!sendAll && stored.screened && byKey.has(stored.screened)) stage.screened = stored.screened;
  return { parent, stage };
}

/** A readable, safe file name for a PDF sent to Zotero. */
function pdfFilename(title: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80)
    .trim();
  return `${base || "full-text"}.pdf`;
}

/** Which record speaks for an item linked to several (duplicates). */
const PRIORITY: RecordState["outcome"][] = [
  "included",
  "excluded_ft",
  "not_retrieved",
  "awaiting_ft",
  "conflict",
  "excluded_ta",
  "undecided",
];

export type PushResult = {
  done: boolean;
  included: number;
  passedTa: number;
  /** Records in "1 Records screened"; null when that is off. */
  screened: number | null;
  created: number;
  updated: number;
  notes: number;
  pdfs: number;
  remaining: number;
  collectionKey: string;
  warnings: string[];
};

export async function pushToZotero(supabase: SupabaseClient, projectId: string): Promise<PushResult> {
  const started = Date.now();
  const timeLeft = () => SLICE_MS - (Date.now() - started);
  const link = await loadLink(supabase, projectId);
  if (!link) throw new Error("Zotero is not connected for this review.");
  const z = await clientFor(supabase, projectId, link);
  const warnings: string[] = [];

  try {
    const project = await projectRow(supabase, projectId);
    const [states, reasons, concepts, codes, excerpts, extractionOf] = await Promise.all([
      recordScreening(supabase, project),
      all<{ id: string; label: string }>((a, b) =>
        supabase.from("exclusion_reasons").select("id, label").eq("project_id", projectId).range(a, b)
      ),
      all<{ id: string; label: string }>((a, b) =>
        supabase.from("concepts").select("id, label").eq("project_id", projectId).range(a, b)
      ).catch(() => []),
      all<{ record_id: string; concept_id: string; unit: string | null; note: string | null }>((a, b) =>
        supabase.from("concept_tags").select("record_id, concept_id, unit, note").eq("project_id", projectId).range(a, b)
      ).catch(() => []),
      all<{ record_id: string; concept_id: string; quote: string; page: number | null }>((a, b) =>
        supabase.from("concept_excerpts").select("record_id, concept_id, quote, page").eq("project_id", projectId).range(a, b)
      ).catch(() => []),
      loadNoteExtraction(supabase, project),
    ]);
    const reasonLabel = new Map(reasons.map((r) => [r.id, r.label]));
    const conceptLabel = new Map(concepts.map((c) => [c.id, c.label]));
    const includedIds = [...states].filter(([, s]) => s.outcome === "included").map(([id]) => id);

    const sendAll = project.refs_send_all !== false;
    const cols = await ensureCollections(z, link, sendAll);
    await recordSync(supabase, projectId, {
      parent_collection_key: cols.parent,
      stage_collections: cols.stage,
      included_collection_key: cols.stage.included,
    });
    const stageKeys = Object.values(cols.stage).filter((k): k is string => !!k);

    // What SimpleSLR wants on each record's item.
    const noteFor = (recordId: string): NoteContent => ({
      extraction: extractionOf(recordId),
      codes: codes
        .filter((c) => c.record_id === recordId && conceptLabel.has(c.concept_id))
        .map((c) => ({ concept: conceptLabel.get(c.concept_id)!, unit: c.unit, note: c.note })),
      excerpts: excerpts
        .filter((x) => x.record_id === recordId && conceptLabel.has(x.concept_id))
        .map((x) => ({ concept: conceptLabel.get(x.concept_id)!, quote: x.quote, page: x.page })),
    });
    const stateOf = (recordId: string): RecordState | null => {
      const s: RecordScreening | undefined = states.get(recordId);
      if (!s) return null;
      const content = noteFor(recordId);
      return {
        outcome: s.outcome,
        reason: s.reasonId ? reasonLabel.get(s.reasonId) ?? null : null,
        concepts: [...new Set(content.codes.map((c) => c.concept))],
        passedTa: s.taIncluded,
      };
    };
    const targetsOf = (st: RecordState | null) => (st ? stageCollectionsOf(st, sendAll).map((k) => cols.stage[k]).filter((k): k is string => !!k) : []);

    // ---- 1. Studies past title and abstract screening that are not in
    // Zotero yet (snowballed or file-imported): create them.
    let rows = await itemRows(supabase, projectId);
    const mapped = new Set(rows.map((r) => r.record_id));
    const toCreate = [...states].filter(([id, s]) => (sendAll || s.taIncluded) && !mapped.has(id)).map(([id]) => id);
    let created = 0;
    const attempted = toCreate.length === 0 || timeLeft() > 15_000;
    if (toCreate.length > 0 && attempted) {
      const recs: (RecordForZotero & { id: string })[] = [];
      for (let i = 0; i < toCreate.length; i += 200) {
        const { data, error } = await supabase
          .from("records")
          .select("id, title, authors, year, venue, abstract, doi, url")
          .in("id", toCreate.slice(i, i + 200));
        if (error) throw new Error(error.message);
        recs.push(...((data ?? []) as (RecordForZotero & { id: string })[]));
      }
      const items = recs.map((r) => {
        const st = stateOf(r.id);
        const item = recordToItem(r, targetsOf(st));
        item.tags = mergeTags(["SimpleSLR"], st ? managedTags(st) : []);
        return item;
      });
      const { keys, errors } = await createItems(z, items);
      warnings.push(...errors);
      const newRows = [...keys].map(([i, k]) => ({
        project_id: projectId,
        record_id: recs[i].id,
        item_key: k,
        origin: "pushed",
        // Children (the note) still to write, so no pushed_state yet.
        pulled_version: null,
      }));
      created = newRows.length;
      for (let i = 0; i < newRows.length; i += 500) {
        const { error } = await supabase
          .from("zotero_items")
          .upsert(newRows.slice(i, i + 500), { onConflict: "project_id,record_id" });
        if (error) warnings.push(`Could not remember the new Zotero items: ${error.message}`);
      }
      rows = await itemRows(supabase, projectId);
    }

    // ---- 2. Every linked item whose wanted state changed.
    type Pending = { key: string; rows: ItemRow[]; tags: string[]; collections: string[]; note: string | null; hash: string };
    const pending: Pending[] = [];
    for (const [key, group] of byItemKey(rows)) {
      const active = group
        .map((r) => ({ r, st: stateOf(r.record_id) }))
        .filter((x): x is { r: ItemRow; st: RecordState } => x.st !== null)
        .sort((a, b) => PRIORITY.indexOf(a.st.outcome) - PRIORITY.indexOf(b.st.outcome));
      if (active.length === 0) continue; // only duplicate records: leave it be
      const lead = active[0];
      const tags = managedTags(lead.st);
      const collections = targetsOf(lead.st);
      const note = noteHtml(noteFor(lead.r.record_id));
      const hash = stateHash(tags, collections, note);
      if (group.every((r) => r.pushed_state === hash)) continue;
      pending.push({ key, rows: group, tags, collections, note, hash });
    }

    let updated = 0;
    let notes = 0;
    while (pending.length > 0 && timeLeft() > 8_000) {
      const chunk = pending.splice(0, 50);
      const found = new Map((await itemsByKey(z, chunk.map((p) => p.key))).map((i) => [i.key, i]));
      const updates = [];
      for (const p of chunk) {
        const it = found.get(p.key);
        if (!it) continue;
        updates.push({
          key: it.key,
          version: it.version,
          tags: mergeTags(tagsOf(it.data), p.tags),
          collections: mergeCollections(it.data.collections ?? [], stageKeys, p.collections),
        });
      }
      const errs = await updateItems(z, updates);
      warnings.push(...errs);
      updated += updates.length - errs.length;

      // The SimpleSLR note: update ours, or add one.
      const withNote = chunk.filter((p) => p.note && found.has(p.key));
      const ownKeys = withNote.map((p) => p.rows.find((r) => r.note_key)?.note_key).filter((k): k is string => Boolean(k));
      const ownNotes = new Map(ownKeys.length ? (await itemsByKey(z, ownKeys)).map((n) => [n.key, n]) : []);
      const noteUpdates: { key: string; version: number; note: string }[] = [];
      const noteCreates: { p: Pending; item: Record<string, unknown> }[] = [];
      for (const p of withNote) {
        const nk = p.rows.find((r) => r.note_key)?.note_key;
        const existing = nk ? ownNotes.get(nk) : undefined;
        if (existing) noteUpdates.push({ key: existing.key, version: existing.version, note: p.note! });
        else noteCreates.push({ p, item: { itemType: "note", parentItem: p.key, note: p.note, tags: [{ tag: "SimpleSLR" }] } });
      }
      if (noteUpdates.length) {
        const e = await updateItems(z, noteUpdates);
        warnings.push(...e);
        notes += noteUpdates.length - e.length;
      }
      const newNoteKeys = new Map<string, string>();
      if (noteCreates.length) {
        const { keys, errors } = await createItems(z, noteCreates.map((n) => n.item as ZoteroItemData));
        warnings.push(...errors);
        for (const [i, k] of keys) newNoteKeys.set(noteCreates[i].p.key, k);
        notes += keys.size;
      }

      for (const p of chunk) {
        if (!found.has(p.key)) {
          // Deleted in Zotero: forget the link; included ones are created again next time.
          await supabase.from("zotero_items").delete().eq("project_id", projectId).eq("item_key", p.key);
          continue;
        }
        const patch: Record<string, unknown> = { pushed_state: p.hash };
        const nk = newNoteKeys.get(p.key);
        if (nk) patch.note_key = nk;
        await supabase.from("zotero_items").update(patch).eq("project_id", projectId).eq("item_key", p.key);
      }
    }

    // ---- 3. PDFs found in SimpleSLR go to Zotero as attachments, for
    // linked items that have none there yet (never a second copy).
    let pdfsSent = 0;
    let pdfQueue: { recordId: string; key: string; path: string; title: string }[] = [];
    if (pending.length === 0 && timeLeft() > 12_000) {
      const linked = await all<{ record_id: string; item_key: string; pdf_key: string | null }>((a, b) =>
        supabase.from("zotero_items").select("record_id, item_key, pdf_key").eq("project_id", projectId).range(a, b)
      );
      const keyHasPdf = new Set(linked.filter((r) => r.pdf_key).map((r) => r.item_key));
      const candidates = linked.filter((r) => !keyHasPdf.has(r.item_key));
      const byRecord = new Map(candidates.map((r) => [r.record_id, r.item_key]));
      const ids = [...byRecord.keys()];
      const seen = new Set<string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase
          .from("records")
          .select("id, title, fulltext_path")
          .in("id", ids.slice(i, i + 200))
          .not("fulltext_path", "is", null);
        for (const r of (data ?? []) as { id: string; title: string; fulltext_path: string }[]) {
          const key = byRecord.get(r.id)!;
          if (seen.has(key)) continue;
          seen.add(key);
          pdfQueue.push({ recordId: r.id, key, path: r.fulltext_path, title: r.title });
        }
      }
    }
    while (pdfQueue.length > 0 && timeLeft() > 10_000) {
      const job = pdfQueue.shift()!;
      // Zotero may have gained a PDF since it was last read.
      const kids = await childrenOf(z, job.key);
      const existing = summarizeChildren(kids, null).pdfKey;
      if (existing) {
        await supabase.from("zotero_items").update({ pdf_key: existing }).eq("project_id", projectId).eq("item_key", job.key);
        continue;
      }
      const { data: blob, error: dlErr } = await supabase.storage.from("fulltexts").download(job.path);
      if (dlErr || !blob) continue;
      const buf = await blob.arrayBuffer();
      if (buf.byteLength > MAX_PDF_BYTES) continue;
      try {
        const attKey = await z.attachPdf(job.key, buf, pdfFilename(job.title));
        await supabase.from("zotero_items").update({ pdf_key: attKey }).eq("project_id", projectId).eq("item_key", job.key);
        pdfsSent++;
      } catch (e) {
        warnings.push(e instanceof Error ? e.message : String(e));
        // Storage full or no write access: no point trying the rest now.
        if (e instanceof ZoteroError && (e.status === 413 || e.status === 403)) {
          pdfQueue = [];
          break;
        }
      }
    }

    await recordSync(supabase, projectId, {
      pushed: true,
      push_count: includedIds.length,
      push_error: warnings.length ? warnings.slice(0, 5).join(" ") : null,
    });
    return {
      done: pending.length === 0 && attempted && pdfQueue.length === 0,
      included: includedIds.length,
      passedTa: [...states.values()].filter((s) => s.taIncluded).length,
      screened: sendAll ? states.size : null,
      created,
      updated,
      notes,
      pdfs: pdfsSent,
      remaining: pending.length + (toCreate.length - created) + pdfQueue.length,
      collectionKey: cols.parent,
      warnings,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await recordSync(supabase, projectId, { push_error: msg });
    if (e instanceof ZoteroError) throw new Error(msg);
    throw e;
  }
}
