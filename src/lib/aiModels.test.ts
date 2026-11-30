import { describe, expect, it } from "vitest";
import {
  AI_MODELS,
  modelLabel,
  partnerModelFor,
  prescreenPlan,
  providerOf,
} from "./aiModels";

describe("aiModels", () => {
  it("labels current and retired models", () => {
    expect(modelLabel("claude-opus-5-5")).toBe("Claude Opus 5.5");
    expect(modelLabel("gpt-6.2-sol")).toBe("GPT-6.2 Sol");
    // Older prescreen runs keep the id they ran on.
    expect(modelLabel("claude-sonnet-5")).toBe("Claude Sonnet 5");
    expect(modelLabel("gpt-5.6-terra")).toBe("GPT-5.6 Terra");
    expect(modelLabel("unknown-model")).toBe("unknown-model");
  });

  it("prescribes the mid-tier models for the prescreen", () => {
    expect(prescreenPlan(true, true)).toEqual({
      primary: "claude-sonnet-5-5",
      partner: "gpt-6.2-sol",
    });
    expect(prescreenPlan(false, true)).toEqual({
      primary: "gpt-6.2-sol",
      partner: null,
    });
    expect(prescreenPlan(false, false)).toBeNull();
    expect(partnerModelFor("gpt-6.2-sol")).toBe("claude-sonnet-5-5");
  });

  it("routes every offered model to its provider", () => {
    for (const m of AI_MODELS) expect(providerOf(m.id)).toBe(m.provider);
  });
});
