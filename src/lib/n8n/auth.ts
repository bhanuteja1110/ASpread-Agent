import { computeHmacSha256Hex, timingSafeEqualStrings } from "@/lib/auth/crypto";
import { getServerEnv } from "@/lib/env";

const MAX_TIMESTAMP_SKEW_SECONDS = 300; // 5 minutes replay window

export interface N8nAuthVerificationResult {
  ok: boolean;
  statusCode: number;
  error?: string;
}

export function buildN8nSignatureHeaders(
  secret: string,
  rawBody: string,
  timestampSec: number = Math.floor(Date.now() / 1000)
): {
  "x-aspread-timestamp": string;
  "x-aspread-signature": string;
} {
  const ts = String(timestampSec);
  const digest = computeHmacSha256Hex(secret, `${ts}.${rawBody}`);
  return {
    "x-aspread-timestamp": ts,
    "x-aspread-signature": `sha256=${digest}`,
  };
}

export function verifyN8nRequestSignature(params: {
  rawBody: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  secretOverride?: string;
  nowMs?: number;
}): N8nAuthVerificationResult {
  const secret =
    params.secretOverride ?? getServerEnv().n8nInternalWebhookSecret;

  if (!secret) {
    return {
      ok: false,
      statusCode: 503,
      error: "N8N_INTERNAL_WEBHOOK_SECRET is not configured",
    };
  }

  if (!params.timestampHeader || !params.signatureHeader) {
    return {
      ok: false,
      statusCode: 401,
      error: "Missing x-aspread-timestamp or x-aspread-signature header",
    };
  }

  const tsNum = Number(params.timestampHeader);
  if (!Number.isFinite(tsNum)) {
    return {
      ok: false,
      statusCode: 401,
      error: "Invalid x-aspread-timestamp format",
    };
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSec - tsNum) > MAX_TIMESTAMP_SKEW_SECONDS) {
    return {
      ok: false,
      statusCode: 401,
      error: "Stale n8n webhook timestamp (outside 5 minute replay window)",
    };
  }

  const provided = params.signatureHeader.trim();
  if (!provided.startsWith("sha256=")) {
    return {
      ok: false,
      statusCode: 401,
      error: "Invalid signature prefix",
    };
  }

  const providedHex = provided.slice("sha256=".length).toLowerCase();
  const expectedHex = computeHmacSha256Hex(
    secret,
    `${params.timestampHeader}.${params.rawBody}`
  ).toLowerCase();

  if (!timingSafeEqualStrings(providedHex, expectedHex)) {
    return {
      ok: false,
      statusCode: 401,
      error: "Invalid n8n webhook signature",
    };
  }

  return { ok: true, statusCode: 200 };
}
