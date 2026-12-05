import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * SERVER ONLY. Encryption for the OpenProject API token and the
 * per-review webhook secret, both keyed by OPENPROJECT_SECRET_KEY.
 *
 * The token is stored as AES-256-GCM ciphertext ("v1.<iv>.<tag>.<data>",
 * base64url); the database never sees the key, and the browser never
 * sees the token again after it is saved.
 *
 * The webhook secret is derived (HMAC of the review id), so the
 * webhook route can check a signature without a database lookup.
 */

export function secretKeyConfigured(): boolean {
  return Boolean(process.env.OPENPROJECT_SECRET_KEY?.trim());
}

function masterKey(): Buffer {
  const raw = process.env.OPENPROJECT_SECRET_KEY?.trim();
  if (!raw) {
    throw new Error(
      "OpenProject is not configured on this deployment: OPENPROJECT_SECRET_KEY is missing."
    );
  }
  // Any length works; hashing gives a uniform 32-byte key.
  return createHash("sha256").update(`simpleslr-openproject:${raw}`).digest();
}

export function encryptToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptToken(payload: string): string {
  const [v, iv, tag, data] = payload.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unreadable stored token.");
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/** Last four characters, for "token ending in ...abcd". */
export function tokenHint(token: string): string {
  return token.trim().slice(-4);
}

/** The secret to paste into OpenProject's webhook form for one review. */
export function webhookSecret(projectId: string): string {
  return createHmac("sha256", masterKey())
    .update(`webhook:${projectId}`)
    .digest("hex")
    .slice(0, 40);
}

/**
 * OpenProject signs webhook bodies as X-OP-Signature: sha1=<hex HMAC-SHA1
 * of the raw body with the webhook secret>.
 */
export function verifyWebhookSignature(
  rawBody: string,
  header: string | null,
  secret: string
): boolean {
  if (!header) return false;
  const m = header.trim().match(/^sha1=([0-9a-f]{40})$/i);
  if (!m) return false;
  const expected = createHmac("sha1", secret).update(rawBody, "utf8").digest();
  const given = Buffer.from(m[1], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * A value signed with the server key, for short-lived round trips such
 * as the OAuth state of "Connect Mendeley": "<value>.<signature>".
 */
export function signValue(value: string): string {
  const sig = createHmac("sha256", masterKey()).update(`signed:${value}`).digest("base64url");
  return `${value}.${sig}`;
}

/** The value of a signValue() string, or null if the signature is wrong. */
export function verifySigned(signed: string): string | null {
  const i = signed.lastIndexOf(".");
  if (i <= 0) return null;
  const value = signed.slice(0, i);
  const given = Buffer.from(signed.slice(i + 1), "base64url");
  const expected = createHmac("sha256", masterKey()).update(`signed:${value}`).digest();
  return given.length === expected.length && timingSafeEqual(given, expected) ? value : null;
}
