import {
  extractionPrompt,
  factsUserPrompt,
  FRAMINGS,
  vetoPrompt,
  votePrompt,
  voteUserPrompt,
} from "@/lib/prescreen";
import { systemPrompt as aipassSystemPrompt, vocabBlock } from "@/lib/aipass";

/**
 * The verbatim prompts SimpleSLR's AI features send, filled with a
 * project's own research question and criteria. Shared by the Report
 * page and the AI section of project settings so both always show
 * exactly what the models receive.
 */
export type PromptText = { label: string; text: string };

export function prescreenPromptList(
  rq: string | null,
  inclusion: string | null,
  exclusion: string
): PromptText[] {
  return [
    { label: "Step 1 · criteria-blind extraction", text: extractionPrompt() },
    ...FRAMINGS.map((f) => ({
      label: `Vote · ${f} framing`,
      text: votePrompt(f, rq, inclusion, exclusion),
    })),
    {
      label: "Record text appended to each vote",
      text: voteUserPrompt(
        "[record title]",
        "[record abstract]",
        "[extracted facts JSON]"
      ),
    },
    {
      label: "Record text for the facts framing (abstract withheld by design)",
      text: factsUserPrompt("[record title]", "[extracted facts JSON]"),
    },
    {
      label: "Final safeguard · plausibility check",
      text: vetoPrompt(rq, inclusion, exclusion),
    },
  ];
}

export function aipassPromptList(
  rq: string | null,
  inclusion: string | null
): PromptText[] {
  return [
    {
      label: "Concept pass · system prompt",
      text: aipassSystemPrompt(rq, inclusion),
    },
    {
      label: "Appended concept vocabulary (template)",
      text: vocabBlock([
        { label: "[existing concept label]", description: "[its description]" },
      ]),
    },
  ];
}

/** Exclusion reasons as the prompts list them. */
export function exclusionList(reasons: { label: string }[]): string {
  return reasons.map((r) => `- ${r.label}`).join("\n");
}
