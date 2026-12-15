import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { verifyN8nRequestSignature } from "@/lib/n8n/auth";

export async function authenticateN8nWebhookRequest(request: Request): Promise<
  | {
      ok: true;
      rawBody: string;
      parsedBody: unknown;
      idempotencyKey: string;
      adminDb: SupabaseClient;
    }
  | { ok: false; response: NextResponse }
> {
  const rawBody = await request.text();
  const timestampHeader = request.headers.get("x-aspread-timestamp");
  const signatureHeader = request.headers.get("x-aspread-signature");
  const idempotencyKey = request.headers.get("x-idempotency-key")?.trim();

  const auth = verifyN8nRequestSignature({
    rawBody,
    timestampHeader,
    signatureHeader,
  });

  if (!auth.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: auth.error },
        { status: auth.statusCode }
      ),
    };
  }

  if (!idempotencyKey || idempotencyKey.length < 6) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Missing or invalid x-idempotency-key header" },
        { status: 400 }
      ),
    };
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid JSON payload" },
        { status: 400 }
      ),
    };
  }

  const adminDb = createSupabaseAdminClient();
  if (!adminDb) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Database admin client unavailable" },
        { status: 503 }
      ),
    };
  }

  return {
    ok: true,
    rawBody,
    parsedBody,
    idempotencyKey,
    adminDb,
  };
}
