import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken } from "@/lib/openproject/crypto";
import { includedRecordIds } from "@/lib/openproject/progress";
import {
  ZoteroError,
  collectionItems,
  createCollection,
  createItems,
  itemsByKey,
  rawCollections,
  updateItems,
  zoteroClient,
  type ZClient,
} from "./api";
import { INCLUDED_COLLECTION_NAME, libraryPrefix, recordToItem, type RecordForZotero } from "./map";

/** SERVER ONLY. Zotero link loading and the "send included" sync. */

export type ZoteroLinkRow = {
  project_id: string;
  library_type: "user" | "group";
  library_id: string;
  library_name: string | null;
  key_hint: string | null;
  included_collection_key: string | null;
  last_pushed_at: string | null;
  last_push_count: number | null;
  last_error: string | null;
};

export const MISSING_TABLES =
  "The Zotero integration needs database migration 0032_zotero.sql. Run it in the Supabase SQL Editor first.";

export function isMissingTables(message: string): boolean {
  return /zotero_\w+.*(does not exist|schema cache)|function public\.zotero/i.test(message);
}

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

async function ensureCollection(z: ZClient, stored: string | null): Promise<string> {
  const cols = await rawCollections(z);
  if (stored && cols.some((c) => c.key === stored)) return stored;
  const existing = cols.find((c) => !c.data.parentCollection && c.data.name === INCLUDED_COLLECTION_NAME);
  if (existing) return existing.key;
  return createCollection(z, INCLUDED_COLLECTION_NAME);
}

export type PushResult = {
  included: number;
  created: number;
  added: number;
  removed: number;
  collectionKey: string;
  warnings: string[];
};

/**
 * Make the "SimpleSLR – Included" collection match the review's
 * included studies:
 *  - studies already in Zotero (imported from it, or sent before) are
 *    added to the collection, so nothing is duplicated;
 *  - studies new to Zotero are created there as items, tagged SimpleSLR;
 *  - items SimpleSLR knows that are no longer included leave the
 *    collection (they stay in the library). Items someone added to the
 *    collection by hand are left alone.
 */
export async function pushIncluded(supabase: SupabaseClient, projectId: string): Promise<PushResult> {
  const link = await loadLink(supabase, projectId);
  if (!link) throw new Error("Zotero is not connected for this review.");
  const z = await clientFor(supabase, projectId, link);

  const { data: project, error: pErr } = await supabase
    .from("projects")
    .select("id, required_opinions_ta, required_opinions_ft")
    .eq("id", projectId)
    .single();
  if (pErr || !project) throw new Error(pErr?.message ?? "Review not found.");

  const includedIds = await includedRecordIds(supabase, project);
  const included = new Set(includedIds);
  const warnings: string[] = [];

  try {
    const coll = await ensureCollection(z, link.included_collection_key);

    const mapRows = await all<{ record_id: string; item_key: string }>((a, b) =>
      supabase.from("zotero_items").select("record_id, item_key").eq("project_id", projectId).range(a, b)
    );
    const keyOf = new Map(mapRows.map((m) => [m.record_id, m.item_key]));
    const recordsOfKey = new Map<string, string[]>();
    for (const m of mapRows) recordsOfKey.set(m.item_key, [...(recordsOfKey.get(m.item_key) ?? []), m.record_id]);

    const inCollection = await collectionItems(z, coll);
    const inCollectionKeys = new Set(inCollection.map((i) => i.key));

    // 1. Included studies Zotero already has, but not in the collection.
    const toAddKeys = new Set<string>();
    const toCreate: string[] = [];
    for (const id of includedIds) {
      const k = keyOf.get(id);
      if (!k) toCreate.push(id);
      else if (!inCollectionKeys.has(k)) toAddKeys.add(k);
    }
    let added = 0;
    if (toAddKeys.size > 0) {
      const found = await itemsByKey(z, [...toAddKeys]);
      const foundKeys = new Set(found.map((i) => i.key));
      // Deleted in Zotero since: create them again.
      for (const id of includedIds) {
        const k = keyOf.get(id);
        if (k && toAddKeys.has(k) && !foundKeys.has(k)) toCreate.push(id);
      }
      const updates = found.map((i) => ({
        key: i.key,
        version: i.version,
        collections: [...new Set([...(i.data.collections ?? []), coll])],
      }));
      const errs = await updateItems(z, updates);
      added = updates.length - errs.length;
      warnings.push(...errs);
    }

    // 2. Items that left the review's included set leave the collection.
    const removals = inCollection
      .filter((i) => {
        const recs = recordsOfKey.get(i.key);
        return recs !== undefined && !recs.some((r) => included.has(r));
      })
      .map((i) => ({
        key: i.key,
        version: i.version,
        collections: (i.data.collections ?? []).filter((c) => c !== coll),
      }));
    if (removals.length > 0) warnings.push(...(await updateItems(z, removals)));

    // 3. Studies new to Zotero.
    let created = 0;
    if (toCreate.length > 0) {
      const recs: (RecordForZotero & { id: string })[] = [];
      for (let i = 0; i < toCreate.length; i += 200) {
        const { data, error } = await supabase
          .from("records")
          .select("id, title, authors, year, venue, abstract, doi, url")
          .in("id", toCreate.slice(i, i + 200));
        if (error) throw new Error(error.message);
        recs.push(...((data ?? []) as (RecordForZotero & { id: string })[]));
      }
      const { keys, errors } = await createItems(
        z,
        recs.map((r) => recordToItem(r, coll))
      );
      warnings.push(...errors);
      const rows = [...keys].map(([i, k]) => ({
        project_id: projectId,
        record_id: recs[i].id,
        item_key: k,
        origin: "pushed",
      }));
      created = rows.length;
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase
          .from("zotero_items")
          .upsert(rows.slice(i, i + 500), { onConflict: "project_id,record_id" });
        if (error) warnings.push(`Could not remember the new Zotero items: ${error.message}`);
      }
    }

    await supabase.rpc("zotero_record_push", {
      p_project: projectId,
      p_collection: coll,
      p_count: includedIds.length,
      p_error: warnings.length ? warnings.slice(0, 5).join(" ") : null,
    });
    return { included: includedIds.length, created, added, removed: removals.length, collectionKey: coll, warnings };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase.rpc("zotero_record_push", { p_project: projectId, p_collection: null, p_count: null, p_error: msg });
    if (e instanceof ZoteroError) throw new Error(msg);
    throw e;
  }
}
