import type { SupabaseClient } from "@supabase/supabase-js";
import { formatValue, studyExtraction } from "./extraction";
import type { ExtractionField, ExtractionMode, ExtractionStatus, ExtractionValue } from "./types";

export type NoteExtraction = { field: string; value: string }[];

/**
 * A study's final extracted values as label and text, in form order,
 * for the note SimpleSLR keeps on a Zotero or Mendeley item. Only
 * values the Report shows count: nothing while independent extraction
 * is still unresolved, and blank fields are left out.
 */
export function noteExtraction(input: {
  mode: ExtractionMode;
  fields: ExtractionField[];
  values: ExtractionValue[];
  statuses: ExtractionStatus[];
  recordId: string;
}): NoteExtraction {
  const ex = studyExtraction(input);
  if (ex.state !== "final") return [];
  return input.fields.flatMap((f, i) => {
    const value = formatValue(ex.cells[i]);
    return value ? [{ field: f.label, value }] : [];
  });
}

const PAGE = 1000;

async function paged<T>(
  fetch: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetch(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/**
 * Loads what the sync needs to write extracted values into notes.
 * Returns a lookup that gives nothing when extraction is off or its
 * tables are missing (before migration 0044), so the sync carries on.
 */
export async function loadNoteExtraction(
  supabase: SupabaseClient,
  project: { id: string; extraction_enabled?: boolean; extraction_mode?: string }
): Promise<(recordId: string) => NoteExtraction> {
  const none = () => [];
  if (!project.extraction_enabled) return none;
  try {
    const [fields, values, statuses] = await Promise.all([
      paged<ExtractionField>((a, b) =>
        supabase
          .from("extraction_fields")
          .select("*")
          .eq("project_id", project.id)
          .order("position")
          .order("created_at")
          .range(a, b)
      ),
      paged<ExtractionValue>((a, b) =>
        supabase
          .from("extraction_values")
          .select("*")
          .eq("project_id", project.id)
          .is("extractor_id", null)
          .order("id")
          .range(a, b)
      ),
      paged<ExtractionStatus>((a, b) =>
        supabase
          .from("extraction_status")
          .select("*")
          .eq("project_id", project.id)
          .eq("step", "resolved")
          .order("id")
          .range(a, b)
      ),
    ]);
    if (fields.length === 0) return none;
    const mode = (project.extraction_mode ?? "single") as ExtractionMode;
    const byRecord = new Map<string, ExtractionValue[]>();
    for (const v of values) {
      const list = byRecord.get(v.record_id) ?? [];
      list.push(v);
      byRecord.set(v.record_id, list);
    }
    return (recordId) =>
      noteExtraction({
        mode,
        fields,
        values: byRecord.get(recordId) ?? [],
        statuses: statuses.filter((s) => s.record_id === recordId),
        recordId,
      });
  } catch {
    return none;
  }
}
