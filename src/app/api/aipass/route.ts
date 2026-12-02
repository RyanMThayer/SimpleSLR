import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AI_DISABLED_MESSAGE, aiEnabled } from "@/lib/projectSettings";
import { buildAnchor } from "@/lib/anchors";
import {
  normQuote,
  normalizeNewConceptLabel,
  parseModelJson,
  systemPrompt,
  verifyQuote,
  vocabBlock,
} from "@/lib/aipass";
import { installPdfNodeShims } from "@/lib/pdfNodeShims";
import { aiClearance, needsAck, type OaFields } from "@/lib/openAccess";
import { cacheOpenAccess, MIGRATION_0028_MESSAGE } from "@/lib/openAccessServer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MODEL_PROVIDERS, PRESCREEN_MODELS } from "@/lib/aiModels";
import { MAX_OUTPUT_TOKENS } from "@/lib/costEstimate";

/**
 * The AI concept pass: one paper, one call. Downloads the stored PDF,
 * extracts (and caches) per page text, asks the model for concept
 * suggestions with verbatim quotes, verifies every quote against the
 * real page text, anchors the survivors, and inserts them as PENDING
 * rows in concept_suggestions. Nothing touches concepts, tags, or
 * excerpts until a member accepts a suggestion in the reading room.
 *
 * The caller's Anthropic API key is relayed to api.anthropic.com for
 * this one request and never stored or logged. All database access
 * runs under the caller's own session, so RLS enforces membership.
 *
 * POST { projectId, recordId, apiKey }
 *  -> { suggested, droppedUnverified, droppedDuplicate, pages, truncated?, error? }
 */

export const maxDuration = 60;

/** Allowed models (one list, shared with the picker); the key the
 * user supplies must match the provider. */
const MODELS = MODEL_PROVIDERS;
const DEFAULT_MODEL = PRESCREEN_MODELS.anthropic;
const MAX_PAGES = 60;
const MAX_CHARS = 180_000;

type PageRow = { page: number; content: string };

async function extractAllPages(
  buf: ArrayBuffer
): Promise<{ pages: PageRow[] } | { failure: string }> {
  try {
    installPdfNodeShims();
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({
      data: new Uint8Array(buf),
      disableFontFace: true,
      useSystemFonts: true,
    });
    const doc = await task.promise;
    const out: PageRow[] = [];
    const pages = Math.min(doc.numPages, MAX_PAGES);
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      // IMPORTANT: joined with no separator, matching the reading
      // room's text layer concatenation, so anchors line up client side.
      const content = tc.items
        .map((it) => ("str" in it ? it.str : ""))
        .join("");
      out.push({ page: p, content });
    }
    await task.destroy();
    return { pages: out };
  } catch (e) {
    // Surface the real cause: an extraction CRASH is a server problem,
    // not a scanned PDF, and conflating them hid a production bug.
    console.error("aipass: pdf extraction failed:", e);
    return { failure: e instanceof Error ? e.message : String(e) };
  }
}

// systemPrompt and vocabBlock live in @/lib/aipass, shared with the
// client's cost preview so both measure the same strings.

type ModelUsage = { inputTokens: number; outputTokens: number };

/** One model call; returns the response text or an error message. */
async function callModel(
  model: string,
  apiKey: string,
  system: string,
  userPrompt: string
): Promise<{ text?: string; error?: string; usage?: ModelUsage }> {
  const provider = MODELS[model];
  try {
    if (provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          // If a safety classifier declines a paper, the API reruns the
          // request on a suitable fallback model inside the same call.
          "anthropic-beta": "server-side-fallback-2026-07-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          // Current Claude models always think; the cap covers thinking
          // plus the JSON answer, and medium effort keeps a pass fast.
          max_tokens: MAX_OUTPUT_TOKENS,
          output_config: { effort: "medium" },
          fallbacks: "default",
          system,
          messages: [{ role: "user", content: userPrompt }],
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const msg =
          (data as { error?: { message?: string } })?.error?.message ??
          `Anthropic responded ${res.status}`;
        return { error: res.status === 401 ? "Invalid Anthropic API key." : msg };
      }
      const stop = (data as { stop_reason?: string })?.stop_reason;
      if (stop === "refusal") {
        return { error: "The model declined to read this paper." };
      }
      if (stop === "max_tokens") {
        return {
          error: "The model's response was cut off at the length cap; try again.",
        };
      }
      const text = (
        (data as { content?: { type: string; text?: string }[] })?.content ?? []
      )
        .filter((b) => b.type === "text")
        .map((b) => b.text ?? "")
        .join("");
      const au = (
        data as {
          usage?: { input_tokens?: number; output_tokens?: number };
        }
      )?.usage;
      return {
        text,
        usage:
          typeof au?.input_tokens === "number" &&
          typeof au?.output_tokens === "number"
            ? { inputTokens: au.input_tokens, outputTokens: au.output_tokens }
            : undefined,
      };
    }
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        // Reasoning tokens count toward this cap too.
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        reasoning_effort: "medium",
        messages: [
          { role: "system", content: system },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        (data as { error?: { message?: string } })?.error?.message ??
        `OpenAI responded ${res.status}`;
      return { error: res.status === 401 ? "Invalid OpenAI API key." : msg };
    }
    const choice = (
      data as {
        choices?: {
          finish_reason?: string;
          message?: { content?: string | null; refusal?: string | null };
        }[];
      }
    )?.choices?.[0];
    if (choice?.message?.refusal) {
      return { error: "The model declined to read this paper." };
    }
    if (choice?.finish_reason === "length") {
      return {
        error: "The model's response was cut off at the length cap; try again.",
      };
    }
    const text = choice?.message?.content ?? "";
    const ou = (
      data as {
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      }
    )?.usage;
    return {
      text,
      usage:
        typeof ou?.prompt_tokens === "number" &&
        typeof ou?.completion_tokens === "number"
          ? { inputTokens: ou.prompt_tokens, outputTokens: ou.completion_tokens }
          : undefined,
    };
  } catch {
    return { error: `Could not reach the ${provider} API.` };
  }
}

type GateRecord = Partial<OaFields> & {
  id: string;
  title: string;
  doi?: string | null;
};

/**
 * Null when the paper may be sent; otherwise the response to return:
 * 409 with needsAck and the paper's status so the client can ask, or an
 * error when the check itself cannot run.
 */
async function fulltextGate(
  supabase: SupabaseClient,
  rec: GateRecord,
  userId: string
): Promise<NextResponse | null> {
  if (!("oa_checked_at" in rec)) {
    return NextResponse.json({ error: MIGRATION_0028_MESSAGE });
  }
  let fields: Partial<OaFields> = rec;
  if (!rec.oa_checked_at) {
    try {
      const fresh = await cacheOpenAccess(supabase, [
        { id: rec.id, doi: rec.doi ?? null },
      ]);
      fields = fresh.written.get(rec.id) ?? rec;
    } catch {
      // OpenAlex unreachable: status stays unknown, which still asks.
    }
  }
  const clearance = aiClearance(fields);
  if (!needsAck(clearance)) return null;
  const { data: ack, error } = await supabase
    .from("ai_fulltext_acks")
    .select("decision")
    .eq("record_id", rec.id)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    return NextResponse.json({
      error: /ai_fulltext_acks|does not exist|schema cache/i.test(error.message)
        ? MIGRATION_0028_MESSAGE
        : error.message,
    });
  }
  if (ack?.decision === "proceed") return null;
  return NextResponse.json(
    {
      needsAck: true,
      paper: {
        id: rec.id,
        title: rec.title,
        doi: rec.doi ?? null,
        clearance,
        oa_status: fields.oa_status ?? null,
        oa_license: fields.oa_license ?? null,
        oa_url: fields.oa_url ?? null,
      },
    },
    { status: 409 }
  );
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const projectId: unknown = body?.projectId;
  const recordId: unknown = body?.recordId;
  const apiKey: unknown = body?.apiKey;
  const model =
    typeof body?.model === "string" && body.model in MODELS
      ? (body.model as string)
      : DEFAULT_MODEL;
  if (
    typeof projectId !== "string" ||
    typeof recordId !== "string" ||
    typeof apiKey !== "string" ||
    apiKey.length < 8 ||
    apiKey.length > 300
  ) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  // Project-level AI switch (migration 0027). select("*") so a database
  // without the column still works and reads as on.
  const { data: aiProj } = await supabase
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .maybeSingle();
  if (!aiEnabled(aiProj)) {
    return NextResponse.json({ error: AI_DISABLED_MESSAGE }, { status: 403 });
  }

  // The record (RLS: only members can see it).
  const { data: rec, error: recErr } = await supabase
    .from("records")
    .select("*")
    .eq("id", recordId)
    .eq("project_id", projectId)
    .single();
  if (recErr || !rec) {
    return NextResponse.json({ error: "record not found" }, { status: 404 });
  }
  if (!rec.fulltext_path) {
    return NextResponse.json({ error: "This record has no PDF attached." });
  }

  // Open access gate (migration 0028). Full text of a paper whose
  // publisher version is not openly licensed is only sent once this
  // reviewer has chosen "proceed" for it. Checked before any PDF text
  // is extracted or sent. Fails closed if the migration has not run.
  const gate = await fulltextGate(supabase, rec as GateRecord, user.id);
  if (gate) return gate;

  // Page text: cached, or extracted now and cached.
  let pages: PageRow[] = [];
  const { data: cached, error: cacheErr } = await supabase
    .from("record_fulltext")
    .select("page, content")
    .eq("record_id", recordId)
    .order("page");
  if (cacheErr) {
    return NextResponse.json({
      error: cacheErr.message.includes("does not exist")
        ? "Run migration 0016_ai_pass.sql in the Supabase SQL Editor first."
        : cacheErr.message,
    });
  }
  if (cached && cached.length > 0) {
    pages = cached as PageRow[];
  } else {
    const { data: blob, error: dlErr } = await supabase.storage
      .from("fulltexts")
      .download(rec.fulltext_path);
    if (dlErr || !blob) {
      return NextResponse.json({ error: "Could not download the PDF." });
    }
    const extracted = await extractAllPages(await blob.arrayBuffer());
    if ("failure" in extracted) {
      return NextResponse.json({
        error: `PDF text extraction failed on the server (${extracted.failure}). This is a server problem, not your PDF.`,
      });
    }
    if (extracted.pages.every((p) => !p.content.trim())) {
      return NextResponse.json({
        error:
          "No text layer in this PDF (likely a scan); the AI pass needs selectable text.",
      });
    }
    pages = extracted.pages;
    await supabase.from("record_fulltext").upsert(
      extracted.pages.map((p) => ({
        record_id: recordId,
        project_id: projectId,
        page: p.page,
        content: p.content,
      })),
      { onConflict: "record_id,page" }
    );
  }

  // Concept vocabulary (labels + definitions only; no other papers),
  // plus the review's framing so granularity lands at the level of the
  // research question.
  const [{ data: conceptRows }, { data: proj }] = await Promise.all([
    supabase
      .from("concepts")
      .select("id, label, description")
      .eq("project_id", projectId)
      .order("position"),
    supabase
      .from("projects")
      .select("research_question, inclusion_criteria")
      .eq("id", projectId)
      .single(),
  ]);
  const concepts = conceptRows ?? [];

  // Assemble the paper text, truncating very long documents.
  let total = 0;
  let truncated = false;
  const paperParts: string[] = [];
  for (const p of pages) {
    if (total >= MAX_CHARS) {
      truncated = true;
      break;
    }
    const room = MAX_CHARS - total;
    const content =
      p.content.length > room ? p.content.slice(0, room) : p.content;
    if (content.length < p.content.length) truncated = true;
    paperParts.push(`[Page ${p.page}]\n${content}`);
    total += content.length;
  }

  const vocab = vocabBlock(concepts);

  const userPrompt = `Existing concept vocabulary:\n${vocab}\n\nPaper title: ${rec.title}\n\n${paperParts.join("\n\n")}`;
  const system = systemPrompt(
    proj?.research_question ?? null,
    proj?.inclusion_criteria ?? null
  );

  // One call to the chosen provider with the caller's own key.
  const call = await callModel(model, apiKey, system, userPrompt);
  if (call.error || !call.text) {
    return NextResponse.json({
      error: call.error ?? "The model returned an empty response.",
    });
  }
  const modelText = call.text;

  const suggestions = parseModelJson(modelText);
  if (!suggestions) {
    return NextResponse.json({
      error: "The model returned no parseable suggestions; try again.",
    });
  }

  // Deduplication is PAIR level (quote + concept), deliberately not
  // quote level: a quote rejected under the wrong concept must stay
  // free to return under a different one, and only an exact repeat of
  // the same evidence for the same concept is noise. Reviewing what
  // re-runs resurface is the researcher's job, not ours.
  const pairKey = (
    quote: string,
    conceptId: string | null,
    label: string
  ): string =>
    `${conceptId ?? `label:${label.trim().toLowerCase()}`} ${normQuote(quote)}`;
  const seen = new Set<string>();
  const { data: exRows } = await supabase
    .from("concept_excerpts")
    .select("quote, concept_id")
    .eq("record_id", recordId);
  (exRows ?? []).forEach((r) => seen.add(pairKey(r.quote, r.concept_id, "")));
  const { data: sugRows } = await supabase
    .from("concept_suggestions")
    .select("quote, concept_id, concept_label")
    .eq("record_id", recordId);
  (sugRows ?? []).forEach((r) =>
    seen.add(pairKey(r.quote, r.concept_id, r.concept_label ?? ""))
  );

  const byLabel = new Map(
    concepts.map((c) => [c.label.trim().toLowerCase(), c.id])
  );
  const pageMap = new Map(pages.map((p) => [p.page, p.content]));
  const runId = crypto.randomUUID();
  const rows: Record<string, unknown>[] = [];
  let droppedUnverified = 0;
  let droppedDuplicate = 0;
  let droppedBadLabel = 0;

  // Budget enforced server side too: the prompt asks for at most 8,
  // and anything past 10 is dropped rather than flooding the review.
  for (const c of suggestions.slice(0, 10)) {
    const conceptId = byLabel.get(c.label.trim().toLowerCase()) ?? null;
    // Unmatched labels must be name shaped; salvage "Label: sentence"
    // into label + definition, or drop the concept entirely.
    let label = c.label;
    let definition = c.definition;
    if (!conceptId) {
      const fixed = normalizeNewConceptLabel(c.label, c.definition);
      if (!fixed) {
        droppedBadLabel++;
        continue;
      }
      label = fixed.label;
      definition = fixed.definition;
    }
    // A salvaged label may now match the vocabulary after all.
    const finalConceptId =
      conceptId ?? byLabel.get(label.trim().toLowerCase()) ?? null;
    for (const q of c.quotes) {
      const pageText = pageMap.get(q.page);
      const hit = pageText ? verifyQuote(pageText, q.quote) : null;
      if (!hit || !pageText) {
        droppedUnverified++;
        continue;
      }
      const anchor = buildAnchor(pageText, hit.start, hit.end);
      if (!anchor) {
        droppedUnverified++;
        continue;
      }
      const key = pairKey(anchor.quote, finalConceptId, label);
      if (seen.has(key)) {
        droppedDuplicate++;
        continue;
      }
      seen.add(key);
      rows.push({
        project_id: projectId,
        record_id: recordId,
        run_id: runId,
        concept_id: finalConceptId,
        concept_label: label,
        definition: finalConceptId ? null : (definition ?? null),
        quote: anchor.quote,
        page: q.page,
        pos_start: anchor.pos_start,
        pos_end: anchor.pos_end,
        prefix: anchor.prefix,
        suffix: anchor.suffix,
        note: q.note ?? null,
        model,
        created_by: user.id,
      });
    }
  }

  if (rows.length > 0) {
    const { error: insErr } = await supabase
      .from("concept_suggestions")
      .insert(rows);
    if (insErr) {
      return NextResponse.json({ error: insErr.message });
    }
  }

  // Distinct concepts this run actually surfaced, split by whether
  // they matched the vocabulary or propose something new.
  const matchedIds = new Set<string>();
  const newLabels = new Set<string>();
  for (const r of rows) {
    if (r.concept_id) matchedIds.add(String(r.concept_id));
    else newLabels.add(String(r.concept_label).trim().toLowerCase());
  }

  return NextResponse.json({
    suggested: rows.length,
    matchedConcepts: matchedIds.size,
    newConcepts: newLabels.size,
    droppedUnverified,
    droppedDuplicate,
    droppedBadLabel,
    pages: pages.length,
    truncated,
    // The provider's billed usage plus the exact characters we sent;
    // the client uses the pair to calibrate its cost preview.
    usage: call.usage
      ? { ...call.usage, inputChars: system.length + userPrompt.length }
      : null,
  });
}
