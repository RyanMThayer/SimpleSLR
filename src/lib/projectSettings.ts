import type { Project } from "@/lib/types";

/**
 * AI features (the AI prescreen and the AI pass) are on unless the
 * project explicitly turned them off. A missing column (before
 * migration 0026) reads as on, so older databases keep working.
 */
export function aiEnabled(project: Pick<Project, "ai_enabled"> | null | undefined): boolean {
  return project?.ai_enabled !== false;
}

/** Message shown by the API routes when a project has AI turned off. */
export const AI_DISABLED_MESSAGE =
  "AI features are turned off for this project. A project owner can turn them on in Project settings.";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Splits pasted text (commas, semicolons, spaces or new lines) into
 * normalized, de-duplicated email addresses, and the leftovers that do
 * not look like addresses.
 */
export function parseEmails(text: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const e = raw.trim().replace(/^<|>$/g, "").toLowerCase();
    if (!e) continue;
    if (EMAIL_RE.test(e)) {
      if (!valid.includes(e)) valid.push(e);
    } else if (!invalid.includes(raw.trim())) {
      invalid.push(raw.trim());
    }
  }
  return { valid, invalid };
}
