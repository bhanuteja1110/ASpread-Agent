import { NextResponse } from "next/server";
import { timingSafeEqualStrings, verifyMetaSignature256 } from "@/lib/auth/crypto";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { getServerEnv } from "@/lib/env";
import type { MetaWebhookPayload } from "@/lib/whatsapp/types";
import { processMetaWebhookPayload } from "@/lib/whatsapp/webhook";
import { runAssistantTurn } from "@/lib/ai/orchestrator";

/**
 * Meta WhatsApp Webhook Verification (GET)
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const env = getServerEnv();

  if (
    mode === "subscribe" &&
    token &&
    challenge &&
    env.whatsappVerifyToken &&
    timingSafeEqualStrings(token, env.whatsappVerifyToken)
  ) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return NextResponse.json(
    { error: "Webhook verification failed" },
    { status: 403 }
  );
}

/**
 * Meta WhatsApp Incoming Webhook Handler (POST)
 * Validates X-Hub-Signature-256 against the raw byte payload before JSON parsing.
 */
export async function POST(request: Request) {
  const env = getServerEnv();
  if (!env.whatsappAppSecret) {
    return NextResponse.json(
      { error: "WHATSAPP_APP_SECRET is not configured on the server" },
      { status: 503 }
    );
  }

  const rawBuffer = Buffer.from(await request.arrayBuffer());
  const signature = request.headers.get("x-hub-signature-256");

  if (!verifyMetaSignature256(env.whatsappAppSecret, rawBuffer, signature)) {
    return NextResponse.json(
      { error: "Invalid X-Hub-Signature-256 signature" },
      { status: 401 }
    );
  }

  let payload: MetaWebhookPayload;
  try {
    payload = JSON.parse(rawBuffer.toString("utf8")) as MetaWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const adminDb = createSupabaseAdminClient();
  if (!adminDb) {
    return NextResponse.json(
      { error: "Database admin client is unavailable" },
      { status: 503 }
    );
  }

  const result = await processMetaWebhookPayload(
    adminDb,
    payload,
    async ({ db, actor, conversationId, text }) => {
      const turn = await runAssistantTurn({
        db,
        actor,
        conversationId,
        userMessage: text,
        skipPersistMessages: true,
      });
      return { replyText: turn.replyText };
    }
  );
  return NextResponse.json({ ok: true, ...result });
}
