import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken, encryptToken } from "@/lib/openproject/crypto";
import { recordScreening, type RecordScreening } from "@/lib/openproject/progress";
import { importRefs } from "@/lib/importRefs";
import { loadNoteExtraction } from "@/lib/extractionNote";
import { rememberDocuments } from "./remember";
import {
  LEGACY_STAGE_NAMES,
  PARENT_COLLECTION_NAME,
  STAGE_COLLECTIONS,
  managedTags,
  mergeTags,
  noteHtml,
  stageCollectionsOf,
  stageKeysFor,
  stateHash,
  type NoteContent,
  type RecordState,
  type StageCollection,
} from "@/lib/zotero/map";
import {
  MendeleyError,
  addToFolder,
  renameFolder,
  annotatedSince,
  appConfig,
  createDocument,
  createFolder,
  createNote,
  documentAnnotations,
  documentFiles,
  folderDocumentIds,
  getDocument,
  libraryDocuments,
  listFolders,
  mendeleyClient,
  refreshAccess,
  removeFromFolder,
  setTags,
  updateNote,
  type MClient,
} from "./api";
import {
  documentToRef,
  notesOf,
  pdfOf,
  plainRef,
  recordToDocument,
  type MendeleyDocument,
  type MendeleyRef,
  type RecordForMendeley,
} from "./map";

/**
 * SERVER ONLY. Two-way Mendeley sync for one review, the same scope as
 * the Zotero sync (src/lib/zotero/sync.ts):
 *
 * pull (Mendeley -> SimpleSLR), any member, also runs in the background:
 *   new documents in watched folders are imported; tags, notes and the
 *   PDF of every linked document are read; PDFs of studies that passed
 *   title and abstract screening are copied into the reading room.
 * push (SimpleSLR -> Mendeley), any member, on request:
 *   studies past title and abstract screening that are missing from
 *   Mendeley are created; every linked document gets the "SLR" decision,
 *   reason and concept tags, sits in the matching "SimpleSLR" subfolder
 *   and carries one SimpleSLR note. Only "SLR" tags and the SimpleSLR
 *   folders and note are ever changed.
 *
 * Anything Mendeley refuses for a library (say, notes) is recorded in
 * mendeley_links.capabilities and skipped from then on, so the rest
 * keeps working without errors. Both directions work in slices of about
 * 40 seconds and report done: false when more remains.
 */

export type Capabilities = { notes?: boolean; folders?: boolean; upload?: boolean };

export type MendeleyLinkRow = {
  project_id: string;
  library_type: "user" | "group";
  group_id: string | null;
  library_name: string | null;
  account_name: string | null;
  parent_folder_id: string | null;
  stage_folders: Partial<Record<StageCollection, string>> | null;
  synced_since: string | null;
  capabilities: Capabilities | null;
  last_pulled_at: string | null;
  last_pushed_at: string | null;
  last_push_count: number | null;
  last_error: string | null;
  last_pull_error: string | null;
};

type ItemRow = {
  record_id: string;
  document_id: string;
  file_id: string | null;
  pdf_missing: boolean;
  mendeley_notes: { key: string; text: string }[] | null;
  pulled_at: string | null;
  pushed_state: string | null;
  note_id: string | null;
};

export const MISSING_TABLES =
  "The Mendeley integration needs database migration 0040_mendeley.sql. Run it in the Supabase SQL Editor first.";

export function isMissingTables(message: string): boolean {
  return /mendeley_\w+.*(does not exist|schema cache)|function public\.mendeley/i.test(message);
}

const SLICE_MS = 40_000;
const MAX_PDF_BYTES = 45 * 1024 * 1024;

export async function loadLink(supabase: SupabaseClient, projectId: string): Promise<MendeleyLinkRow | null> {
  const { data, error } = await supabase.from("mendeley_links").select("*").eq("project_id", projectId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as MendeleyLinkRow | null) ?? null;
}

/**
 * A client for the review's library. The cached access token is reused
 * while it has more than two minutes left; otherwise the refresh token
 * gets a new one, and both are stored again (Mendeley may rotate the
 * refresh token).
 */
export async function clientFor(
  supabase: SupabaseClient,
  projectId: string,
  link: Pick<MendeleyLinkRow, "group_id" | "library_type">,
  origin: string
): Promise<MClient> {
  const cfg = appConfig(origin);
  if (!cfg) throw new Error("Mendeley is not set up on this deployment yet.");
  const { data, error } = await supabase.rpc("mendeley_tokens", { p_project: projectId });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { refresh_ciphertext: string; access_ciphertext: string | null; access_expires_at: string | null }
    | undefined;
  if (!row?.refresh_ciphertext) {
    throw new Error("Mendeley is not signed in for this review. A project owner can connect Mendeley in Project settings.");
  }
  const groupId = link.library_type === "group" ? link.group_id : null;
  if (row.access_ciphertext && row.access_expires_at && Date.parse(row.access_expires_at) - Date.now() > 120_000) {
    return mendeleyClient(decryptToken(row.access_ciphertext), groupId);
  }
  const t = await refreshAccess(decryptToken(row.refresh_ciphertext), cfg);
  await supabase.rpc("mendeley_rotate_tokens", {
    p_project: projectId,
    p_refresh: t.refresh ? encryptToken(t.refresh) : null,
    p_access: encryptToken(t.access),
    p_expires: t.expiresAt,
  });
  return mendeleyClient(t.access, groupId);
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
      .from("mendeley_items")
      .select("record_id, document_id, file_id, pdf_missing, mendeley_notes, pulled_at, pushed_state, note_id")
      .eq("project_id", projectId)
      .range(a, b)
  );
}

async function recordSync(supabase: SupabaseClient, projectId: string, state: Record<string, unknown>) {
  await supabase.rpc("mendeley_record_sync", { p_project: projectId, p_state: state });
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

function byDocument(rows: ItemRow[]): Map<string, ItemRow[]> {
  const m = new Map<string, ItemRow[]>();
  for (const r of rows) m.set(r.document_id, [...(m.get(r.document_id) ?? []), r]);
  return m;
}

/** A 4xx other than sign-in or rate limit: Mendeley does not offer this here. */
function refused(e: unknown): boolean {
  return e instanceof MendeleyError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429;
}

/** A folder's documents as importable references. */
export async function folderRefs(m: MClient, folderId: string): Promise<{ refs: MendeleyRef[]; skipped: number }> {
  const ids = new Set(await folderDocumentIds(m, folderId));
  if (ids.size === 0) return { refs: [], skipped: 0 };
  // No bulk lookup by id, so read the library once and keep the folder's.
  const docs = (await libraryDocuments(m)).filter((d) => ids.has(d.id));
  const refs = docs.map(documentToRef).filter((r): r is MendeleyRef => r !== null);
  return { refs, skipped: ids.size - refs.length };
}

// =================================================================
// PULL: Mendeley -> SimpleSLR
// =================================================================

export type PullResult = { done: boolean; imported: number; refreshed: number; pdfs: number; remaining: number };

export async function pullFromMendeley(
  supabase: SupabaseClient,
  projectId: string,
  userId: string,
  origin: string
): Promise<PullResult> {
  const started = Date.now();
  const timeLeft = () => SLICE_MS - (Date.now() - started);
  const link = await loadLink(supabase, projectId);
  if (!link) throw new Error("Mendeley is not connected for this review.");
  const m = await clientFor(supabase, projectId, link, origin);
  // Changes made while this runs are read next time.
  const cursor = new Date(started - 60_000).toISOString();
  let imported = 0;
  let refreshed = 0;
  let pdfs = 0;

  try {
    // ---- 1. Watched folders: import what is new.
    const { data: watches } = await supabase.from("mendeley_watches").select("*").eq("project_id", projectId);
    let rows = await itemRows(supabase, projectId);
    const known = new Set(rows.map((r) => r.document_id));
    let library: MendeleyDocument[] | null = null;
    for (const w of (watches ?? []) as {
      folder_id: string;
      folder_path: string | null;
      database_id: string | null;
      source_label: string | null;
      last_imported: number;
    }[]) {
      if (timeLeft() < 15_000) break;
      const ids = (await folderDocumentIds(m, w.folder_id)).filter((id) => !known.has(id));
      let fresh: MendeleyRef[] = [];
      if (ids.length > 0) {
        library ??= await libraryDocuments(m);
        const want = new Set(ids);
        fresh = library
          .filter((d) => want.has(d.id))
          .map(documentToRef)
          .filter((r): r is MendeleyRef => r !== null);
      }
      if (fresh.length > 0) {
        const out = await importRefs(supabase, {
          projectId,
          userId,
          databaseId: w.database_id,
          fileName: `Mendeley: ${w.folder_path ?? w.folder_id} (new documents ${new Date().toISOString().slice(0, 10)})`,
          sourceLabel: w.source_label,
          refs: fresh.map(plainRef),
        });
        await rememberDocuments(supabase, projectId, out.recordIds, fresh);
        fresh.forEach((f) => known.add(f.mendeleyId));
        imported += fresh.length;
      }
      await supabase
        .from("mendeley_watches")
        .update({ last_checked_at: new Date().toISOString(), last_imported: w.last_imported + fresh.length })
        .eq("project_id", projectId)
        .eq("folder_id", w.folder_id);
    }
    if (imported > 0) rows = await itemRows(supabase, projectId);

    // ---- 2. What changed in Mendeley since the last pull.
    const groups = byDocument(rows);
    const stale = new Set(rows.filter((r) => r.pulled_at === null).map((r) => r.document_id));
    let reached = link.synced_since ?? cursor;
    if (link.synced_since && timeLeft() > 12_000) {
      const changed = await libraryDocuments(m, link.synced_since);
      for (const d of changed) {
        if (!groups.has(d.id)) continue;
        stale.add(d.id);
        await supabase
          .from("mendeley_items")
          .update({ mendeley_tags: (d.tags ?? []).filter(Boolean) })
          .eq("project_id", projectId)
          .eq("document_id", d.id);
      }
      const noted = await annotatedSince(m, link.synced_since).catch(() => new Set<string>());
      for (const id of noted) if (groups.has(id)) stale.add(id);
      reached = cursor;
    }

    // ---- 3. Read notes and the PDF of documents not read yet.
    const caps = link.capabilities ?? {};
    const queue = [...stale];
    while (queue.length > 0 && timeLeft() > 10_000) {
      const id = queue.shift()!;
      const ownNote = groups.get(id)?.find((r) => r.note_id)?.note_id ?? null;
      const [files, notes] = await Promise.all([
        documentFiles(m, id).catch((e) => (refused(e) ? [] : Promise.reject(e))),
        caps.notes === false ? Promise.resolve([]) : documentAnnotations(m, id).catch((e) => (refused(e) ? [] : Promise.reject(e))),
      ]);
      const fileId = pdfOf(files);
      const patch: Record<string, unknown> = {
        pulled_at: new Date().toISOString(),
        mendeley_notes: notesOf(notes, ownNote),
        file_id: fileId,
      };
      const prior = groups.get(id)?.[0];
      if (prior && prior.file_id !== fileId) patch.pdf_missing = false;
      await supabase.from("mendeley_items").update(patch).eq("project_id", projectId).eq("document_id", id);
      refreshed++;
    }

    // ---- 4. PDFs for studies past title and abstract screening.
    let pdfQueue: { recordId: string; fileId: string }[] = [];
    let pdfError: string | null = null;
    if (timeLeft() > 10_000) {
      const fresh = refreshed > 0 ? await itemRows(supabase, projectId) : rows;
      const withPdf = fresh.filter((r) => r.file_id && !r.pdf_missing);
      if (withPdf.length > 0) {
        const states = await recordScreening(supabase, await projectRow(supabase, projectId));
        const ids = withPdf.filter((r) => states.get(r.record_id)?.taIncluded).map((r) => r.record_id);
        const hasPdf = new Set<string>();
        for (let i = 0; i < ids.length; i += 200) {
          const { data } = await supabase.from("records").select("id, fulltext_path").in("id", ids.slice(i, i + 200));
          (data ?? []).forEach((r: { id: string; fulltext_path: string | null }) => {
            if (r.fulltext_path) hasPdf.add(r.id);
          });
        }
        pdfQueue = withPdf
          .filter((r) => states.get(r.record_id)?.taIncluded && !hasPdf.has(r.record_id))
          .map((r) => ({ recordId: r.record_id, fileId: r.file_id! }));
      }
    }
    while (pdfQueue.length > 0 && timeLeft() > 8_000) {
      const job = pdfQueue.shift()!;
      const buf = await m.file(job.fileId, MAX_PDF_BYTES).catch(() => null);
      const isPdf = buf !== null && new TextDecoder().decode(new Uint8Array(buf.slice(0, 5))) === "%PDF-";
      if (!buf || !isPdf) {
        await supabase.from("mendeley_items").update({ pdf_missing: true }).eq("project_id", projectId).eq("record_id", job.recordId);
        continue;
      }
      const path = `${projectId}/${job.recordId}.pdf`;
      const { error: upErr } = await supabase.storage
        .from("fulltexts")
        .upload(path, buf, { upsert: true, contentType: "application/pdf" });
      if (upErr) {
        pdfError = `Could not store a PDF from Mendeley: ${upErr.message}`;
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

    // Documents not reached this time stay marked unread for the next run.
    for (let i = 0; i < queue.length; i += 100) {
      await supabase
        .from("mendeley_items")
        .update({ pulled_at: null })
        .eq("project_id", projectId)
        .in("document_id", queue.slice(i, i + 100));
    }
    const remaining = queue.length + (pdfError ? 0 : pdfQueue.length);
    await recordSync(supabase, projectId, { synced_since: reached, pulled: true, pull_error: pdfError });
    return { done: remaining === 0, imported, refreshed, pdfs, remaining };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await recordSync(supabase, projectId, { pull_error: msg });
    throw new Error(msg);
  }
}

// =================================================================
// PUSH: SimpleSLR -> Mendeley
// =================================================================

type Folders = { parent: string; stage: Partial<Record<StageCollection, string>> };

/** The "SimpleSLR" folder with one subfolder per screening outcome. */
async function ensureFolders(m: MClient, link: MendeleyLinkRow, sendAll: boolean): Promise<Folders> {
  const folders = await listFolders(m);
  const byId = new Map(folders.map((f) => [f.id, f]));
  let parent =
    (link.parent_folder_id && byId.has(link.parent_folder_id) ? link.parent_folder_id : null) ??
    folders.find((f) => !f.parent_id && f.name === PARENT_COLLECTION_NAME)?.id ??
    null;
  if (!parent) parent = await createFolder(m, PARENT_COLLECTION_NAME);
  const stored = link.stage_folders ?? {};
  const stage: Partial<Record<StageCollection, string>> = {};
  for (const k of stageKeysFor(sendAll)) {
    const name = STAGE_COLLECTIONS[k];
    const legacy = LEGACY_STAGE_NAMES[k];
    const s = stored[k];
    const existing =
      (s ? byId.get(s) : undefined) ??
      folders.find((f) => f.parent_id === parent && f.name === name) ??
      (legacy ? folders.find((f) => f.parent_id === parent && f.name === legacy) : undefined);
    if (!existing) {
      stage[k] = await createFolder(m, name, parent);
      continue;
    }
    // An earlier name is renamed in place, so its documents stay.
    if (existing.name !== name) await renameFolder(m, existing.id, name).catch(() => undefined);
    stage[k] = existing.id;
  }
  // A "Records screened" folder from an earlier send-all keeps its id,
  // so turning the setting off takes documents out of it again.
  if (!sendAll && stored.screened && byId.has(stored.screened)) stage.screened = stored.screened;
  return { parent, stage };
}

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
};

export async function pushToMendeley(supabase: SupabaseClient, projectId: string, origin: string): Promise<PushResult> {
  const started = Date.now();
  const timeLeft = () => SLICE_MS - (Date.now() - started);
  const link = await loadLink(supabase, projectId);
  if (!link) throw new Error("Mendeley is not connected for this review.");
  const m = await clientFor(supabase, projectId, link, origin);
  const caps: Capabilities = { ...(link.capabilities ?? {}) };
  const capsBefore = JSON.stringify(caps);
  const groupId = link.library_type === "group" ? link.group_id : null;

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
    // Folders: skipped quietly if Mendeley refuses them for this library.
    let folders: Folders | null = null;
    if (caps.folders !== false) {
      try {
        folders = await ensureFolders(m, link, sendAll);
        await recordSync(supabase, projectId, { parent_folder_id: folders.parent, stage_folders: folders.stage });
      } catch (e) {
        if (!refused(e)) throw e;
        caps.folders = false;
      }
    }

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
        reason: s.reasonId ? (reasonLabel.get(s.reasonId) ?? null) : null,
        concepts: [...new Set(content.codes.map((c) => c.concept))],
        passedTa: s.taIncluded,
      };
    };
    const targetsOf = (st: RecordState | null) => (st && folders ? stageCollectionsOf(st, sendAll).map((k) => folders!.stage[k]).filter((k): k is string => !!k) : []);

    // ---- 1. Studies past title and abstract screening that are not in
    // Mendeley yet: create them.
    let rows = await itemRows(supabase, projectId);
    const mapped = new Set(rows.map((r) => r.record_id));
    const toCreate = [...states].filter(([id, s]) => (sendAll || s.taIncluded) && !mapped.has(id)).map(([id]) => id);
    let created = 0;
    if (toCreate.length > 0 && timeLeft() > 15_000) {
      const recs: (RecordForMendeley & { id: string })[] = [];
      for (let i = 0; i < toCreate.length; i += 200) {
        const { data, error } = await supabase
          .from("records")
          .select("id, title, authors, year, venue, abstract, doi, url")
          .in("id", toCreate.slice(i, i + 200));
        if (error) throw new Error(error.message);
        recs.push(...((data ?? []) as (RecordForMendeley & { id: string })[]));
      }
      for (const r of recs) {
        if (timeLeft() < 15_000) break;
        const st = stateOf(r.id);
        const tags = mergeTags(["SimpleSLR"], st ? managedTags(st) : []).map((t) => t.tag);
        const id = await createDocument(m, recordToDocument(r, tags, groupId));
        if (!id) continue;
        await supabase.from("mendeley_items").upsert(
          { project_id: projectId, record_id: r.id, document_id: id, origin: "pushed", pulled_at: null },
          { onConflict: "project_id,record_id" }
        );
        created++;
      }
      rows = await itemRows(supabase, projectId);
    }

    // ---- 2. Every linked document whose wanted state changed.
    type Pending = { id: string; rows: ItemRow[]; tags: string[]; folders: string[]; note: string | null; hash: string };
    const pending: Pending[] = [];
    for (const [id, group] of byDocument(rows)) {
      const active = group
        .map((r) => ({ r, st: stateOf(r.record_id) }))
        .filter((x): x is { r: ItemRow; st: RecordState } => x.st !== null)
        .sort((a, b) => PRIORITY.indexOf(a.st.outcome) - PRIORITY.indexOf(b.st.outcome));
      if (active.length === 0) continue;
      const lead = active[0];
      const tags = managedTags(lead.st);
      const targets = targetsOf(lead.st);
      const note = caps.notes === false ? null : noteHtml(noteFor(lead.r.record_id));
      const hash = stateHash(tags, targets, note);
      if (group.every((r) => r.pushed_state === hash)) continue;
      pending.push({ id, rows: group, tags, folders: targets, note, hash });
    }

    // Current members of the SimpleSLR folders, to add and remove.
    const members = new Map<string, Set<string>>();
    if (folders && pending.length > 0) {
      for (const fid of Object.values(folders.stage).filter((k): k is string => !!k)) {
        members.set(fid, new Set(await folderDocumentIds(m, fid).catch(() => [])));
      }
    }

    let updated = 0;
    let notes = 0;
    while (pending.length > 0 && timeLeft() > 8_000) {
      const p = pending.shift()!;
      let doc: MendeleyDocument;
      try {
        doc = await getDocument(m, p.id);
      } catch (e) {
        if (e instanceof MendeleyError && e.status === 404) {
          // Deleted in Mendeley: forget the link; it is created again next time.
          await supabase.from("mendeley_items").delete().eq("project_id", projectId).eq("document_id", p.id);
          continue;
        }
        throw e;
      }
      const nextTags = mergeTags(doc.tags ?? [], p.tags).map((t) => t.tag);
      if (JSON.stringify([...(doc.tags ?? [])].sort()) !== JSON.stringify([...nextTags].sort())) {
        await setTags(m, p.id, nextTags);
      }
      if (folders) {
        for (const [fid, set] of members) {
          const want = p.folders.includes(fid);
          if (want && !set.has(p.id)) await addToFolder(m, fid, p.id).catch((e) => (refused(e) ? null : Promise.reject(e)));
          if (!want && set.has(p.id)) await removeFromFolder(m, fid, p.id).catch((e) => (refused(e) ? null : Promise.reject(e)));
        }
      }
      updated++;

      const patch: Record<string, unknown> = { pushed_state: p.hash };
      if (p.note && caps.notes !== false) {
        const nid = p.rows.find((r) => r.note_id)?.note_id ?? null;
        try {
          if (nid) {
            await updateNote(m, nid, p.note).catch(async (e) => {
              // Our note was deleted in Mendeley: write a new one.
              if (e instanceof MendeleyError && e.status === 404) patch.note_id = await createNote(m, p.id, p.note!);
              else throw e;
            });
          } else {
            patch.note_id = await createNote(m, p.id, p.note);
          }
          notes++;
        } catch (e) {
          if (!refused(e)) throw e;
          caps.notes = false;
        }
      }
      await supabase.from("mendeley_items").update(patch).eq("project_id", projectId).eq("document_id", p.id);
    }

    // ---- 3. PDFs found in SimpleSLR go to Mendeley for linked
    // documents that have none there yet.
    let pdfsSent = 0;
    if (pending.length === 0 && caps.upload !== false && timeLeft() > 12_000) {
      const linked = await all<{ record_id: string; document_id: string; file_id: string | null }>((a, b) =>
        supabase.from("mendeley_items").select("record_id, document_id, file_id").eq("project_id", projectId).range(a, b)
      );
      const withFile = new Set(linked.filter((r) => r.file_id).map((r) => r.document_id));
      const byRecord = new Map(linked.filter((r) => !withFile.has(r.document_id)).map((r) => [r.record_id, r.document_id]));
      const ids = [...byRecord.keys()];
      const seen = new Set<string>();
      const jobs: { docId: string; path: string; title: string }[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase
          .from("records")
          .select("id, title, fulltext_path")
          .in("id", ids.slice(i, i + 200))
          .not("fulltext_path", "is", null);
        for (const r of (data ?? []) as { id: string; title: string; fulltext_path: string }[]) {
          const docId = byRecord.get(r.id)!;
          if (seen.has(docId)) continue;
          seen.add(docId);
          jobs.push({ docId, path: r.fulltext_path, title: r.title });
        }
      }
      while (jobs.length > 0 && timeLeft() > 10_000) {
        const job = jobs.shift()!;
        const existing = pdfOf(await documentFiles(m, job.docId).catch(() => []));
        if (existing) {
          await supabase.from("mendeley_items").update({ file_id: existing }).eq("project_id", projectId).eq("document_id", job.docId);
          continue;
        }
        const { data: blob } = await supabase.storage.from("fulltexts").download(job.path);
        if (!blob) continue;
        const buf = await blob.arrayBuffer();
        if (buf.byteLength > MAX_PDF_BYTES) continue;
        try {
          await m.upload(job.docId, buf, pdfFilename(job.title));
          const fid = pdfOf(await documentFiles(m, job.docId).catch(() => []));
          await supabase.from("mendeley_items").update({ file_id: fid ?? "uploaded" }).eq("project_id", projectId).eq("document_id", job.docId);
          pdfsSent++;
        } catch (e) {
          if (!refused(e)) throw e;
          // Storage full or uploads not allowed: stop trying.
          caps.upload = false;
          break;
        }
      }
    }

    const state: Record<string, unknown> = { pushed: true, push_count: includedIds.length, push_error: null };
    if (JSON.stringify(caps) !== capsBefore) state.capabilities = caps;
    await recordSync(supabase, projectId, state);
    const remaining = pending.length + Math.max(0, toCreate.length - created);
    return {
      done: remaining === 0,
      included: includedIds.length,
      passedTa: [...states.values()].filter((s) => s.taIncluded).length,
      screened: sendAll ? states.size : null,
      created,
      updated,
      notes,
      pdfs: pdfsSent,
      remaining,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const state: Record<string, unknown> = { push_error: msg };
    if (JSON.stringify(caps) !== capsBefore) state.capabilities = caps;
    await recordSync(supabase, projectId, state);
    throw new Error(msg);
  }
}
