import { NextResponse } from "next/server";
import { runAssistantTurn } from "@/lib/ai/orchestrator";
import { verifyTelegramWebhookSecret } from "@/lib/auth/crypto";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { getServerEnv } from "@/lib/env";
import type { TelegramUpdate } from "@/lib/telegram/types";
import { processTelegramUpdate } from "@/lib/telegram/webhook";

/**
 * Telegram Bot Webhook Readiness Check (GET)
 * Never exposes secret tokens or credentials.
 */
export async function GET() {
  const env = getServerEnv();
  return NextResponse.json({
    ok: true,
    channel: "telegram",
    webhookPath: "/api/webhooks/telegram",
    botConfigured: env.telegramOutboundConfigured,
    webhookSecretConfigured: Boolean(
      env.telegramWebhookSecret &&
        !env.telegramWebhookSecret.includes("replace")
    ),
  });
}

/**
 * Telegram Bot API Incoming Webhook Handler (POST)
 * Validates X-Telegram-Bot-Api-Secret-Token before processing updates.
 */
export async function POST(request: Request) {
  const env = getServerEnv();
  if (
    !env.telegramWebhookSecret ||
    env.telegramWebhookSecret.includes("replace")
  ) {
    return NextResponse.json(
      { error: "TELEGRAM_WEBHOOK_SECRET is not configured on the server" },
      { status: 503 }
    );
  }

  const providedSecret = request.headers.get("x-telegram-bot-api-secret-token");
  if (!verifyTelegramWebhookSecret(env.telegramWebhookSecret, providedSecret)) {
    return NextResponse.json(
      { error: "Invalid X-Telegram-Bot-Api-Secret-Token header" },
      { status: 401 }
    );
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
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

  const result = await processTelegramUpdate(
    adminDb,
    update,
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
