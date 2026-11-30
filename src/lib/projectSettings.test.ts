import { describe, expect, it } from "vitest";
import { aiEnabled, parseEmails } from "./projectSettings";

describe("aiEnabled", () => {
  it("is on unless explicitly turned off", () => {
    expect(aiEnabled({ ai_enabled: true })).toBe(true);
    expect(aiEnabled({ ai_enabled: null })).toBe(true);
    expect(aiEnabled({})).toBe(true);
    expect(aiEnabled(null)).toBe(true);
    expect(aiEnabled({ ai_enabled: false })).toBe(false);
  });
});

describe("parseEmails", () => {
  it("splits on commas, semicolons, spaces and new lines", () => {
    expect(parseEmails("a@x.org, b@y.edu;c@z.com\nd@w.de").valid).toEqual([
      "a@x.org",
      "b@y.edu",
      "c@z.com",
      "d@w.de",
    ]);
  });
  it("normalizes case, strips angle brackets and de-duplicates", () => {
    expect(parseEmails("<A@X.org> a@x.org").valid).toEqual(["a@x.org"]);
  });
  it("reports what is not an address", () => {
    expect(parseEmails("a@x.org nope")).toEqual({
      valid: ["a@x.org"],
      invalid: ["nope"],
    });
  });
});
