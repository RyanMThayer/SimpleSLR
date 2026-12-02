import type { SupabaseClient } from "@supabase/supabase-js";
import { authorTokens, normalizeDoi, normalizeTitle, sharesAuthor } from "@/lib/normalize";
import type { ParsedRef } from "@/lib/types";

/**
 * Import parsed references as one batch, marking duplicates of records
 * already in the review (matching DOI, or matching title confirmed by a
 * shared author or the same year). Shared by the file import panel and
 * the Zotero auto-import, so both count the same way in PRISMA.
 *
 * Works with the browser client and the server client alike: every
 * write goes through the signed-in member's row level security.
 */

export type ImportOptions = {
  projectId: string;
  userId: string;
  databaseId: string | null;
  fileName: string | null;
  sourceLabel: string | null;
  refs: ParsedRef[];
  onProgress?: (message: string) => void;
};

export type ImportOutcome = {
  imported: number;
  duplicates: number;
  uncorroborated: number;
  /** New record ids in the same order as refs. */
  recordIds: string[];
  batchId: string;
};

export async function importRefs(supabase: SupabaseClient, o: ImportOptions): Promise<ImportOutcome> {
  o.onProgress?.("Checking for duplicates...");
  const existingDois = new Set<string>();
  // Title matches need corroboration (shared author, or matching year
  // when authors are missing), so keep authors and year per title.
  type TitleInfo = { tokens: Set<string>; year: number | null };
  const existingTitles = new Map<string, TitleInfo[]>();
  const addTitle = (title: string, info: TitleInfo) => {
    const list = existingTitles.get(title);
    if (list) list.push(info);
    else existingTitles.set(title, [info]);
  };
  const corroborated = (title: string, info: TitleInfo): boolean => {
    const candidates = existingTitles.get(title);
    if (!candidates) return false;
    return candidates.some((c) =>
      c.tokens.size > 0 && info.tokens.size > 0
        ? sharesAuthor(c.tokens, info.tokens)
        : c.year !== null && info.year !== null && c.year === info.year
    );
  };
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("records")
      .select("norm_doi, norm_title, authors, year")
      .eq("project_id", o.projectId)
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    (data ?? []).forEach((r) => {
      if (r.norm_doi) existingDois.add(r.norm_doi);
      if (r.norm_title) addTitle(r.norm_title, { tokens: authorTokens(r.authors), year: r.year });
    });
    if (!data || data.length < pageSize) break;
  }

  const { data: batch, error: batchErr } = await supabase
    .from("import_batches")
    .insert({
      project_id: o.projectId,
      filename: o.fileName,
      source_label: o.sourceLabel || null,
      imported_by: o.userId,
      database_id: o.databaseId,
    })
    .select("id")
    .single();
  if (batchErr || !batch) throw new Error(batchErr?.message ?? "Could not create the import batch.");

  let duplicates = 0;
  let uncorroborated = 0;
  const rows = o.refs.map((r) => {
    const norm_doi = normalizeDoi(r.doi);
    const norm_title = normalizeTitle(r.title);
    const info = { tokens: authorTokens(r.authors), year: r.year };
    const doiDup = norm_doi !== null && existingDois.has(norm_doi);
    const titleMatched = norm_title !== "" && existingTitles.has(norm_title);
    const titleDup = titleMatched && corroborated(norm_title, info);
    const isDup = doiDup || titleDup;
    if (!isDup && titleMatched) uncorroborated++;
    if (norm_doi) existingDois.add(norm_doi);
    if (norm_title) addTitle(norm_title, info);
    if (isDup) duplicates++;
    return {
      project_id: o.projectId,
      batch_id: batch.id,
      title: r.title,
      authors: r.authors,
      year: r.year,
      venue: r.venue,
      abstract: r.abstract,
      doi: r.doi,
      url: r.url,
      source_label: o.sourceLabel || null,
      status: isDup ? "duplicate" : "active",
      norm_doi,
      norm_title,
    };
  });

  const recordIds: string[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    o.onProgress?.(`Importing ${Math.min(i + 200, rows.length)} / ${rows.length}...`);
    const { data: inserted, error: insErr } = await supabase
      .from("records")
      .insert(rows.slice(i, i + 200))
      .select("id");
    if (insErr) throw new Error(`Import stopped at row ${i}: ${insErr.message}`);
    recordIds.push(...(inserted ?? []).map((r: { id: string }) => r.id));
  }

  await supabase.from("import_batches").update({ record_count: rows.length }).eq("id", batch.id);

  return { imported: rows.length, duplicates, uncorroborated, recordIds, batchId: batch.id };
}
