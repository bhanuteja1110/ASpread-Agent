import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AuthenticatedActor,
  MemberRole,
  TelegramContact,
} from "@/lib/domain/types";
import { recordActionLog } from "@/lib/services/audit";
import {
  normalizeTelegramUsername,
  sendTelegramMessage,
} from "@/lib/telegram/client";
import type { TelegramUpdate } from "@/lib/telegram/types";

export type TelegramTextCommandProcessor = (params: {
  db: SupabaseClient;
  actor: AuthenticatedActor;
  conversationId: string;
  text: string;
}) => Promise<{ replyText: string }>;

const defaultInboundProcessor: TelegramTextCommandProcessor = async ({
  actor,
  text,
}) => ({
  replyText: `Received by ASpread AI (${actor.organizationName}): "${text.slice(0, 120)}". Text commands are verified and logged.`,
});

export async function processTelegramUpdate(
  db: SupabaseClient,
  update: TelegramUpdate,
  textProcessor: TelegramTextCommandProcessor = defaultInboundProcessor
): Promise<{
  processedMessages: number;
  deduplicatedUpdates: number;
  rejectedUnverified: number;
  ignoredNonPrivate: number;
}> {
  let processedMessages = 0;
  let deduplicatedUpdates = 0;
  let rejectedUnverified = 0;
  let ignoredNonPrivate = 0;

  if (typeof update?.update_id !== "number") {
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  const updateKey = String(update.update_id);

  // Idempotency / duplicate Telegram webhook update guard
  const { data: existingIdem } = await db
    .from("idempotency_keys")
    .select("id")
    .eq("scope", "telegram_webhook")
    .eq("idempotency_key", updateKey)
    .maybeSingle();

  if (existingIdem) {
    deduplicatedUpdates += 1;
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  const msg = update.message;
  if (!msg || !msg.chat || msg.from?.is_bot) {
    await db.from("idempotency_keys").insert({
      scope: "telegram_webhook",
      idempotency_key: updateKey,
      response_snapshot: { ignored: true, reason: "non_message_or_bot" },
    });
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  // Enforce 1:1 private DM threads only so group messages never impersonate members
  if (msg.chat.type !== "private") {
    await db.from("idempotency_keys").insert({
      scope: "telegram_webhook",
      idempotency_key: updateKey,
      response_snapshot: { ignored: true, chatType: msg.chat.type },
    });
    ignoredNonPrivate += 1;
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  const chatId = String(msg.chat.id);
  const incomingUsername = msg.from?.username
    ? normalizeTelegramUsername(msg.from.username)
    : null;

  let { data: contactRow } = await db
    .from("telegram_contacts")
    .select("*")
    .eq("telegram_chat_id", chatId)
    .eq("is_verified", true)
    .maybeSingle();

  // If an admin pre-registered a verified @username before the employee sent /start,
  // securely bind their numeric telegram_chat_id on first verified DM.
  if (!contactRow && incomingUsername) {
    const { data: preRegistered } = await db
      .from("telegram_contacts")
      .select("*")
      .ilike("telegram_username", incomingUsername)
      .eq("is_verified", true)
      .is("telegram_chat_id", null)
      .maybeSingle();

    if (preRegistered) {
      const { data: bound } = await db
        .from("telegram_contacts")
        .update({
          telegram_chat_id: chatId,
          telegram_username: incomingUsername,
        })
        .eq("id", preRegistered.id)
        .select("*")
        .maybeSingle();
      contactRow = bound ?? preRegistered;
    }
  }

  const contact = contactRow as TelegramContact | null;
  const fallbackOrgId: string | null = contact?.organization_id ?? null;

  await db.from("idempotency_keys").insert({
    organization_id: fallbackOrgId,
    scope: "telegram_webhook",
    idempotency_key: updateKey,
    response_snapshot: {
      chatId,
      username: incomingUsername,
      hasText: Boolean(msg.text),
    },
  });

  if (!contact || !contact.user_id) {
    rejectedUnverified += 1;
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  const { data: membership } = await db
    .from("memberships")
    .select("role, is_active")
    .eq("organization_id", contact.organization_id)
    .eq("user_id", contact.user_id)
    .eq("is_active", true)
    .maybeSingle();

  if (!membership) {
    rejectedUnverified += 1;
    await recordActionLog(db, {
      organizationId: contact.organization_id,
      actorUserId: contact.user_id,
      actorChannel: "telegram",
      actionName: "telegram.inbound_rejected",
      status: "denied",
      inputSummary: { chatId, username: incomingUsername },
      errorMessage: "Membership inactive or missing for Telegram contact",
    });
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  const nowIso = new Date().toISOString();
  await db
    .from("telegram_contacts")
    .update({
      last_inbound_at: nowIso,
      telegram_chat_id: chatId,
      ...(incomingUsername ? { telegram_username: incomingUsername } : {}),
    })
    .eq("id", contact.id);

  // Enforce TEXT ONLY scope — reject voice notes, audio, video notes, and media commands
  if (
    msg.voice ||
    msg.audio ||
    msg.video_note ||
    !msg.text ||
    msg.text.trim().length === 0
  ) {
    await sendTelegramMessage(db, {
      organizationId: contact.organization_id,
      recipientUserId: contact.user_id,
      body: "ASpread AI supports text messages only. Voice notes, audio, and media commands are not supported in this version.",
      actorUserId: contact.user_id,
      actorChannel: "telegram",
    });
    processedMessages += 1;
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  const cleanText = msg.text.trim();

  // Resolve profile + org for actor identity
  const [{ data: profile }, { data: org }] = await Promise.all([
    db
      .from("profiles")
      .select("email, full_name, job_title")
      .eq("id", contact.user_id)
      .maybeSingle(),
    db
      .from("organizations")
      .select("name")
      .eq("id", contact.organization_id)
      .maybeSingle(),
  ]);

  const actor: AuthenticatedActor = {
    userId: contact.user_id,
    email: (profile?.email as string) ?? "",
    fullName: (profile?.full_name as string) ?? contact.display_name,
    jobTitle: (profile?.job_title as string | null) ?? null,
    organizationId: contact.organization_id,
    organizationName: (org?.name as string) ?? "ASpread Studio",
    role: membership.role as MemberRole,
    isActive: true,
    channel: "telegram",
  };

  if (cleanText === "/start" || cleanText.startsWith("/start ") || cleanText === "/help") {
    await sendTelegramMessage(db, {
      organizationId: contact.organization_id,
      recipientUserId: contact.user_id,
      body: `Connected to ASpread AI (${actor.organizationName}) as ${actor.fullName} (${actor.role}). Send text commands such as "Show overdue tasks" or "What is Rahul working on?".`,
      actorUserId: contact.user_id,
      actorChannel: "telegram",
    });
    processedMessages += 1;
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  // Resolve or create 1:1 Telegram conversation
  let { data: conversation } = await db
    .from("conversations")
    .select("id")
    .eq("organization_id", contact.organization_id)
    .eq("channel", "telegram")
    .eq("telegram_contact_id", contact.id)
    .maybeSingle();

  if (!conversation) {
    const { data: createdConv } = await db
      .from("conversations")
      .insert({
        organization_id: contact.organization_id,
        channel: "telegram",
        user_id: contact.user_id,
        telegram_contact_id: contact.id,
        title: `Telegram: ${contact.display_name}`,
        last_message_at: nowIso,
      })
      .select("id")
      .single();
    conversation = createdConv;
  } else {
    await db
      .from("conversations")
      .update({ last_message_at: nowIso })
      .eq("id", conversation.id);
  }

  if (!conversation) {
    return {
      processedMessages,
      deduplicatedUpdates,
      rejectedUnverified,
      ignoredNonPrivate,
    };
  }

  await db.from("messages").insert({
    organization_id: contact.organization_id,
    conversation_id: conversation.id,
    sender_type: "telegram_user",
    sender_user_id: contact.user_id,
    body: cleanText,
    external_message_id: String(msg.message_id),
  });

  const { replyText } = await textProcessor({
    db,
    actor,
    conversationId: conversation.id as string,
    text: cleanText,
  });

  await db.from("messages").insert({
    organization_id: contact.organization_id,
    conversation_id: conversation.id,
    sender_type: "assistant",
    body: replyText,
  });

  await sendTelegramMessage(db, {
    organizationId: contact.organization_id,
    recipientUserId: contact.user_id,
    body: replyText,
    actorUserId: contact.user_id,
    actorChannel: "telegram",
    idempotencyKey: `tg-reply:${updateKey}`,
  });

  processedMessages += 1;
  return {
    processedMessages,
    deduplicatedUpdates,
    rejectedUnverified,
    ignoredNonPrivate,
  };
}
