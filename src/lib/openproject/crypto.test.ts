import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { decryptToken, encryptToken, tokenHint, verifyWebhookSignature, webhookSecret } from "./crypto";

beforeAll(() => {
  process.env.OPENPROJECT_SECRET_KEY = "test-key-not-for-production";
});

describe("token encryption", () => {
  it("round-trips and never stores the plain token", () => {
    const token = "1cd677ebbcbf3285ce5783df48bba41b";
    const c = encryptToken(token);
    expect(c).not.toContain(token);
    expect(c.startsWith("v1.")).toBe(true);
    expect(decryptToken(c)).toBe(token);
    // Fresh IV each time.
    expect(encryptToken(token)).not.toBe(c);
    expect(tokenHint(token)).toBe("a41b");
  });
  it("rejects tampered ciphertext", () => {
    const c = encryptToken("secret");
    const parts = c.split(".");
    parts[3] = Buffer.from("other").toString("base64url");
    expect(() => decryptToken(parts.join("."))).toThrow();
  });
});

describe("webhook signatures", () => {
  it("accepts OpenProject's sha1 HMAC and rejects anything else", () => {
    const secret = webhookSecret("00000000-0000-0000-0000-000000000001");
    expect(secret).toHaveLength(40);
    expect(webhookSecret("00000000-0000-0000-0000-000000000002")).not.toBe(secret);
    const body = JSON.stringify({ action: "work_package:updated", work_package: { id: 1 } });
    const sig = `sha1=${createHmac("sha1", secret).update(body).digest("hex")}`;
    expect(verifyWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(body + " ", sig, secret)).toBe(false);
    expect(verifyWebhookSignature(body, sig, "other")).toBe(false);
    expect(verifyWebhookSignature(body, null, secret)).toBe(false);
    expect(verifyWebhookSignature(body, "sha256=abc", secret)).toBe(false);
  });
});
