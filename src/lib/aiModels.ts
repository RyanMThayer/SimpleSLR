/**
 * The models SimpleSLR's AI features can call, with provider routing
 * and list prices (USD per million input/output tokens) for the cost
 * preview. One source of truth shared by the reading room, the
 * prescreen, and the server allowlists.
 */

export const AI_MODELS = [
  {
    id: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    provider: "anthropic",
    inPerMTok: 2,
    outPerMTok: 10,
  },
  {
    id: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    provider: "anthropic",
    inPerMTok: 4,
    outPerMTok: 20,
  },
  {
    id: "claude-fable-5-2",
    label: "Claude Fable 5.2",
    provider: "anthropic",
    inPerMTok: 8,
    outPerMTok: 40,
  },
  {
    id: "gpt-6-luna",
    label: "GPT-6 Luna",
    provider: "openai",
    inPerMTok: 0.1,
    outPerMTok: 0.5,
  },
  {
    id: "gpt-6.2-sol",
    label: "GPT-6.2 Sol",
    provider: "openai",
    inPerMTok: 2,
    outPerMTok: 10,
  },
  {
    id: "gpt-6.2-astra",
    label: "GPT-6.2 Astra",
    provider: "openai",
    inPerMTok: 8,
    outPerMTok: 40,
  },
] as const;

/**
 * Display names for models SimpleSLR used to offer. Saved prescreen
 * runs and reports keep the model id they ran on, so those stay
 * readable after an upgrade. Never offered for new runs.
 */
const RETIRED_MODEL_LABELS: Record<string, string> = {
  "claude-sonnet-5": "Claude Sonnet 5",
  "claude-opus-5": "Claude Opus 5",
  "claude-fable-5": "Claude Fable 5",
  "gpt-5.6-sol": "GPT-5.6 Sol",
  "gpt-5.6-terra": "GPT-5.6 Terra",
  "gpt-5.6-luna": "GPT-5.6 Luna",
};

/** The mid-tier model each provider's prescreen and default runs use. */
export const PRESCREEN_MODELS = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-6.2-sol",
} as const satisfies Record<string, AiModelId>;

export type AiModelId = (typeof AI_MODELS)[number]["id"];
export type AiProvider = "anthropic" | "openai";

export const MODEL_PROVIDERS: Record<string, AiProvider> = Object.fromEntries(
  AI_MODELS.map((m) => [m.id, m.provider])
);

export function providerOf(model: string): AiProvider {
  return MODEL_PROVIDERS[model] ?? "anthropic";
}

export function keyStoreFor(provider: AiProvider): string {
  return `simpleslr-${provider}-key`;
}

/**
 * The fixed cross-provider partner for prescreen voting: one solid
 * mid-tier model from the other provider, deliberately not
 * configurable so runs stay simple to report and reproduce.
 */
export function partnerModelFor(primary: string): AiModelId {
  return providerOf(primary) === "anthropic"
    ? PRESCREEN_MODELS.openai
    : PRESCREEN_MODELS.anthropic;
}

/**
 * The prescreen's prescribed instrument. Users choose a PROVIDER by
 * saving its key, never a model: every run uses the same fixed
 * mid-tier models, so results are cohesive across teams and nobody
 * can pin a bad screen on a bargain model choice. With both keys the
 * five procedures split across providers, Anthropic primary.
 */
export function prescreenPlan(
  hasAnthropic: boolean,
  hasOpenai: boolean
): { primary: AiModelId; partner: AiModelId | null } | null {
  if (hasAnthropic) {
    return {
      primary: PRESCREEN_MODELS.anthropic,
      partner: hasOpenai ? PRESCREEN_MODELS.openai : null,
    };
  }
  if (hasOpenai) return { primary: PRESCREEN_MODELS.openai, partner: null };
  return null;
}

/** Display label for a model id ("claude-sonnet-5-5" -> "Claude Sonnet 5.5"),
 * including models SimpleSLR has since retired. */
export function modelLabel(id: string): string {
  return (
    AI_MODELS.find((m) => m.id === id)?.label ?? RETIRED_MODEL_LABELS[id] ?? id
  );
}
