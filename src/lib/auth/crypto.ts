import crypto from "node:crypto";

export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("hex");
}

export function hashTokenSha256(token: string, pepper = ""): string {
  return crypto
    .createHash("sha256")
    .update(`${pepper}:${token}`, "utf8")
    .digest("hex");
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function computeHmacSha256Hex(
  secret: string,
  payload: string | Buffer
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");
}

/**
 * Verifies Telegram Bot API webhook secret header (`X-Telegram-Bot-Api-Secret-Token`)
 * using constant-time string comparison.
 */
export function verifyTelegramWebhookSecret(
  expectedSecret: string,
  headerValue: string | null | undefined
): boolean {
  if (!expectedSecret || !headerValue) return false;
  return timingSafeEqualStrings(expectedSecret.trim(), headerValue.trim());
}

/**
 * Verifies a generic HMAC-SHA256 "sha256=<hex>" webhook signature header against raw bytes.
 */
export function verifyHmacSha256Signature(
  secret: string,
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined
): boolean {
  if (!secret || !signatureHeader) return false;
  const trimmed = signatureHeader.trim();
  if (!trimmed.startsWith("sha256=")) return false;
  const providedHex = trimmed.slice("sha256=".length).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) return false;

  const expectedHex = computeHmacSha256Hex(secret, rawBody).toLowerCase();
  return timingSafeEqualStrings(providedHex, expectedHex);
}
