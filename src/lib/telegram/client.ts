import type { SupabaseClient } from "@supabase/supabase-js";
import { formatTelegramPlainText } from "@/lib/ai/format";
import type { TelegramContact } from "@/lib/domain/types";
import { getServerEnv } from "@/lib/env";
import { recordActionLog } from "@/lib/services/audit";
import type {
  SendTelegramParams,
  SendTelegramResult,
} from "@/lib/telegram/types";

export function normalizeTelegramChatId(raw: string): string {
  return raw.trim();
}

export function normalizeTelegramUsername(raw: string): string {
  return raw.trim().replace(/^@/, "").toLowerCase();
}

export async function resolveVerifiedTelegramContact(
  db: SupabaseClient,
  params: {
    organizationId: string;
    recipientUserId?: string | null;
    recipientChatId?: string | null;
    recipientUsername?: string | null;
  }
): Promise<TelegramContact | null> {
  if (params.recipientUserId) {
    const { data } = await db
      .from("telegram_contacts")
      .select("*")
      .eq("organization_id", params.organizationId)
      .eq("user_id", params.recipientUserId)
      .maybeSingle();
    if (data) return data as TelegramContact;
  }

  if (params.recipientChatId) {
    const chatId = normalizeTelegramChatId(params.recipientChatId);
    const { data } = await db
      .from("telegram_contacts")
      .select("*")
      .eq("organization_id", params.organizationId)
      .eq("telegram_chat_id", chatId)
      .maybeSingle();
    if (data) return data as TelegramContact;
  }

  if (params.recipientUsername) {
    const username = normalizeTelegramUsername(params.recipientUsername);
    const { data } = await db
      .from("telegram_contacts")
      .select("*")
      .eq("organization_id", params.organizationId)
      .ilike("telegram_username", username)
      .maybeSingle();
    if (data) return data as TelegramContact;
  }

  return null;
}

function formatContactLabel(contact: TelegramContact): string {
  if (contact.telegram_username) {
    return `@${contact.telegram_username}`;
  }
  return contact.telegram_chat_id ?? contact.display_name;
}

/**
 * Sends a text notification through the official Telegram Bot API (`sendMessage`),
 * enforcing contact verification, opt-in consent, and linked chat_id checks.
 * Uses explicitly labeled mock mode only when TELEGRAM_BOT_TOKEN is unavailable
 * and TELEGRAM_DEV_MOCK is enabled.
 */
export async function sendTelegramMessage(
  db: SupabaseClient,
  params: SendTelegramParams,
  fetchImpl: typeof fetch = fetch
): Promise<SendTelegramResult> {
  const env = getServerEnv();

  const contact = await resolveVerifiedTelegramContact(db, {
    organizationId: params.organizationId,
    recipientUserId: params.recipientUserId,
    recipientChatId: params.recipientChatId,
    recipientUsername: params.recipientUsername,
  });

  if (!contact) {
    const target =
      params.recipientChatId ??
      params.recipientUsername ??
      params.recipientUserId ??
      "unknown";
    await recordActionLog(db, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorChannel: params.actorChannel ?? "system",
      actionName: "telegram.send",
      status: "denied",
      inputSummary: { target },
      errorMessage: "Recipient is not a registered Telegram contact",
    });
    return {
      ok: false,
      deliveryMode: env.telegramOutboundConfigured ? "live" : "mock",
      status: "failed",
      providerMessageId: null,
      notificationLogId: null,
      recipientChatId: params.recipientChatId ?? "",
      recipientLabel: target,
      error: "Recipient is not registered in Telegram contacts.",
    };
  }

  const label = formatContactLabel(contact);

  if (!contact.is_verified || !contact.opted_in) {
    await recordActionLog(db, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorChannel: params.actorChannel ?? "system",
      actionName: "telegram.send",
      entityType: "telegram_contact",
      entityId: contact.id,
      status: "denied",
      errorMessage: !contact.is_verified
        ? "Telegram contact is not verified"
        : "Recipient has opted out of Telegram notifications",
    });
    return {
      ok: false,
      deliveryMode: env.telegramOutboundConfigured ? "live" : "mock",
      status: "failed",
      providerMessageId: null,
      notificationLogId: null,
      recipientChatId: contact.telegram_chat_id ?? "",
      recipientLabel: label,
      error: !contact.is_verified
        ? "Recipient Telegram account must be verified before messaging."
        : "Recipient has opted out of Telegram notifications.",
    };
  }

  if (!contact.telegram_chat_id) {
    const errMsg = contact.telegram_username
      ? `Employee @${contact.telegram_username} has not started the Telegram bot yet so their numeric chat_id is unlinked. Ask them to send /start to the ASpread Telegram bot.`
      : "Recipient does not have a linked Telegram chat_id yet. Ask them to message /start to the bot.";
    await db.from("notification_logs").insert({
      organization_id: params.organizationId,
      recipient_user_id: contact.user_id,
      recipient_telegram_chat_id: null,
      channel: "telegram",
      message_type: "text",
      body_preview: params.body.slice(0, 240),
      status: "failed",
      delivery_mode: env.telegramOutboundConfigured ? "live" : "mock",
      error_message: errMsg,
    });
    return {
      ok: false,
      deliveryMode: env.telegramOutboundConfigured ? "live" : "mock",
      status: "failed",
      providerMessageId: null,
      notificationLogId: null,
      recipientChatId: "",
      recipientLabel: label,
      error: errMsg,
    };
  }

  const outboundText = params.parseMode
    ? params.body
    : formatTelegramPlainText(params.body) || params.body;

  // Development Mock Mode (never claims live Telegram Bot API transmission)
  if (!env.telegramOutboundConfigured) {
    if (!env.telegramDevMock) {
      const errMsg =
        "TELEGRAM_BOT_TOKEN is missing and TELEGRAM_DEV_MOCK is disabled.";
      return {
        ok: false,
        deliveryMode: "live",
        status: "failed",
        providerMessageId: null,
        notificationLogId: null,
        recipientChatId: contact.telegram_chat_id,
        recipientLabel: label,
        error: errMsg,
      };
    }

    const mockMessageId = `tg.mock.${Date.now()}.${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    const { data: logRow } = await db
      .from("notification_logs")
      .insert({
        organization_id: params.organizationId,
        recipient_user_id: contact.user_id,
        recipient_telegram_chat_id: contact.telegram_chat_id,
        channel: "telegram",
        message_type: "text",
        body_preview: outboundText.slice(0, 240),
        provider_message_id: mockMessageId,
        status: "simulated_mock",
        delivery_mode: "mock",
        metadata: {
          note: "Simulated in development mock mode; not delivered to Telegram Bot API.",
          telegramUsername: contact.telegram_username,
        },
      })
      .select("id")
      .single();

    await recordActionLog(db, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorChannel: params.actorChannel ?? "system",
      actionName: "telegram.send_mock",
      entityType: "telegram_contact",
      entityId: contact.id,
      status: "success",
      inputSummary: {
        recipientChatId: contact.telegram_chat_id,
        recipientLabel: label,
      },
      outputSummary: {
        deliveryMode: "mock",
        status: "simulated_mock",
        mockMessageId,
      },
      idempotencyKey: params.idempotencyKey ?? null,
    });

    return {
      ok: true,
      deliveryMode: "mock",
      status: "simulated_mock",
      providerMessageId: mockMessageId,
      notificationLogId: logRow?.id ?? null,
      recipientChatId: contact.telegram_chat_id,
      recipientLabel: label,
    };
  }

  // Official Telegram Bot API sendMessage
  const endpoint = `https://api.telegram.org/bot${env.telegramBotToken}/sendMessage`;
  const payload = {
    chat_id: contact.telegram_chat_id,
    text: outboundText,
    disable_web_page_preview: true,
    ...(params.parseMode ? { parse_mode: params.parseMode } : {}),
  };

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });

    const responseJson = (await response.json()) as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
    };

    if (
      !response.ok ||
      !responseJson.ok ||
      responseJson.result?.message_id === undefined
    ) {
      const apiError =
        responseJson.description ??
        `Telegram Bot API returned HTTP ${response.status}`;

      const { data: errLog } = await db
        .from("notification_logs")
        .insert({
          organization_id: params.organizationId,
          recipient_user_id: contact.user_id,
          recipient_telegram_chat_id: contact.telegram_chat_id,
          channel: "telegram",
          message_type: "text",
          body_preview: outboundText.slice(0, 240),
          status: "failed",
          delivery_mode: "live",
          error_message: apiError,
        })
        .select("id")
        .single();

      await recordActionLog(db, {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorChannel: params.actorChannel ?? "system",
        actionName: "telegram.send_live",
        entityType: "telegram_contact",
        entityId: contact.id,
        status: "failed",
        errorMessage: apiError,
      });

      return {
        ok: false,
        deliveryMode: "live",
        status: "failed",
        providerMessageId: null,
        notificationLogId: errLog?.id ?? null,
        recipientChatId: contact.telegram_chat_id,
        recipientLabel: label,
        error: apiError,
      };
    }

    const providerMessageId = String(responseJson.result.message_id);
    const { data: logRow } = await db
      .from("notification_logs")
      .insert({
        organization_id: params.organizationId,
        recipient_user_id: contact.user_id,
        recipient_telegram_chat_id: contact.telegram_chat_id,
        channel: "telegram",
        message_type: "text",
        body_preview: outboundText.slice(0, 240),
        provider_message_id: providerMessageId,
        status: "sent",
        delivery_mode: "live",
        metadata: {
          telegramUsername: contact.telegram_username,
        },
      })
      .select("id")
      .single();

    await recordActionLog(db, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorChannel: params.actorChannel ?? "system",
      actionName: "telegram.send_live",
      entityType: "telegram_contact",
      entityId: contact.id,
      status: "success",
      outputSummary: {
        providerMessageId,
        recipientChatId: contact.telegram_chat_id,
        recipientLabel: label,
      },
      idempotencyKey: params.idempotencyKey ?? null,
    });

    return {
      ok: true,
      deliveryMode: "live",
      status: "sent",
      providerMessageId,
      notificationLogId: logRow?.id ?? null,
      recipientChatId: contact.telegram_chat_id,
      recipientLabel: label,
    };
  } catch (err) {
    const errMessage =
      err instanceof Error
        ? err.message
        : "Network error calling Telegram Bot API";
    return {
      ok: false,
      deliveryMode: "live",
      status: "failed",
      providerMessageId: null,
      notificationLogId: null,
      recipientChatId: contact.telegram_chat_id,
      recipientLabel: label,
      error: errMessage,
    };
  }
}
