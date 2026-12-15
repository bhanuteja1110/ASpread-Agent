import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { getServerEnv, resolveAppBaseUrl } from "@/lib/env";
import { apiErrorResponse } from "@/lib/http/responses";
import { recordActionLog } from "@/lib/services/audit";

/**
 * Registers the Telegram Bot API webhook (`setWebhook`) with Telegram servers
 * pointing to `{appBaseUrl}/api/webhooks/telegram` and `TELEGRAM_WEBHOOK_SECRET`.
 */
export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("settings:manage");
    const env = getServerEnv();

    if (!env.telegramOutboundConfigured) {
      return NextResponse.json(
        { error: "TELEGRAM_BOT_TOKEN is not configured on the server." },
        { status: 400 }
      );
    }
    if (
      !env.telegramWebhookSecret ||
      env.telegramWebhookSecret.includes("replace")
    ) {
      return NextResponse.json(
        { error: "TELEGRAM_WEBHOOK_SECRET is not configured on the server." },
        { status: 400 }
      );
    }

    const webhookUrl = `${resolveAppBaseUrl(request)}/api/webhooks/telegram`;
    const res = await fetch(
      `https://api.telegram.org/bot${env.telegramBotToken}/setWebhook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: env.telegramWebhookSecret,
          allowed_updates: ["message"],
          drop_pending_updates: false,
        }),
        signal: AbortSignal.timeout(10000),
      }
    );

    const data = (await res.json()) as {
      ok?: boolean;
      description?: string;
    };

    if (!res.ok || !data.ok) {
      await recordActionLog(adminDb, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        actorChannel: "web",
        actionName: "telegram.webhook_register",
        status: "failed",
        inputSummary: { webhookUrl },
        errorMessage: data.description ?? `HTTP ${res.status}`,
      });
      return NextResponse.json(
        { error: data.description ?? "Failed to register Telegram webhook" },
        { status: 502 }
      );
    }

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "telegram.webhook_register",
      status: "success",
      outputSummary: { webhookUrl },
    });

    return NextResponse.json({
      ok: true,
      webhookUrl,
      description: data.description ?? "Webhook was set",
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
