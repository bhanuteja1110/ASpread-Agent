import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";
import { recordActionLog } from "@/lib/services/audit";
import type {
  SendWhatsAppParams,
  SendWhatsAppResult,
} from "@/lib/whatsapp/types";
import type { WhatsAppContact } from "@/lib/domain/types";

const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

export function normalizeE164(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  return `+${digits}`;
}

export function isWithin24HourWindow(
  lastInboundAt: string | null | undefined,
  referenceNow: Date = new Date()
): boolean {
  if (!lastInboundAt) return false;
  const lastMs = new Date(lastInboundAt).getTime();
  if (Number.isNaN(lastMs)) return false;
  const diff = referenceNow.getTime() - lastMs;
  return diff >= 0 && diff <= WHATSAPP_WINDOW_MS;
}

export async function resolveVerifiedContact(
  db: SupabaseClient,
  params: {
    organizationId: string;
    recipientUserId?: string | null;
    recipientPhone?: string | null;
  }
): Promise<WhatsAppContact | null> {
  if (params.recipientUserId) {
    const { data } = await db
      .from("whatsapp_contacts")
      .select("*")
      .eq("organization_id", params.organizationId)
      .eq("user_id", params.recipientUserId)
      .maybeSingle();
    if (data) return data as WhatsAppContact;
  }

  if (params.recipientPhone) {
    const normalized = normalizeE164(params.recipientPhone);
    const { data } = await db
      .from("whatsapp_contacts")
      .select("*")
      .eq("organization_id", params.organizationId)
      .eq("phone_e164", normalized)
      .maybeSingle();
    if (data) return data as WhatsAppContact;
  }

  return null;
}

/**
 * Sends a text or approved template message through the official Meta WhatsApp
 * Business Cloud API, respecting verification, opt-in, and 24-hour messaging
 * window rules. Uses explicitly labeled mock mode only when live Meta tokens
 * are unavailable and WHATSAPP_DEV_MOCK is enabled.
 */
export async function sendWhatsAppMessage(
  db: SupabaseClient,
  params: SendWhatsAppParams,
  fetchImpl: typeof fetch = fetch
): Promise<SendWhatsAppResult> {
  const env = getServerEnv();

  const contact = await resolveVerifiedContact(db, {
    organizationId: params.organizationId,
    recipientUserId: params.recipientUserId,
    recipientPhone: params.recipientPhone,
  });

  if (!contact) {
    const target = params.recipientPhone ?? params.recipientUserId ?? "unknown";
    await recordActionLog(db, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorChannel: params.actorChannel ?? "system",
      actionName: "whatsapp.send",
      status: "denied",
      inputSummary: { target, messageType: params.messageType },
      errorMessage: "Recipient is not a registered WhatsApp contact",
    });
    return {
      ok: false,
      deliveryMode: env.whatsappLiveConfigured ? "live" : "mock",
      status: "failed",
      providerMessageId: null,
      notificationLogId: null,
      recipientPhone: params.recipientPhone ?? "",
      error: "Recipient is not registered in WhatsApp contacts.",
    };
  }

  if (!contact.is_verified || !contact.opted_in) {
    await recordActionLog(db, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorChannel: params.actorChannel ?? "system",
      actionName: "whatsapp.send",
      entityType: "whatsapp_contact",
      entityId: contact.id,
      status: "denied",
      errorMessage: !contact.is_verified
        ? "WhatsApp number is not verified"
        : "Recipient has opted out of WhatsApp notifications",
    });
    return {
      ok: false,
      deliveryMode: env.whatsappLiveConfigured ? "live" : "mock",
      status: "failed",
      providerMessageId: null,
      notificationLogId: null,
      recipientPhone: contact.phone_e164,
      error: !contact.is_verified
        ? "Recipient WhatsApp number must be verified before messaging."
        : "Recipient has not opted in to WhatsApp messages.",
    };
  }

  let effectiveType = params.messageType;
  let templateName = params.templateName ?? null;
  const withinWindow = isWithin24HourWindow(contact.last_inbound_at);

  if (effectiveType === "text" && !withinWindow) {
    if (templateName) {
      effectiveType = "template";
    } else {
      const msg =
        "24 hour WhatsApp customer service window is closed for this contact. Specify an approved WhatsApp template message instead.";
      await db.from("notification_logs").insert({
        organization_id: params.organizationId,
        recipient_user_id: contact.user_id,
        recipient_phone: contact.phone_e164,
        channel: "whatsapp",
        message_type: "text",
        body_preview: params.body.slice(0, 240),
        status: "failed",
        delivery_mode: env.whatsappOutboundConfigured ? "live" : "mock",
        error_message: msg,
      });
      return {
        ok: false,
        deliveryMode: env.whatsappOutboundConfigured ? "live" : "mock",
        status: "failed",
        providerMessageId: null,
        notificationLogId: null,
        recipientPhone: contact.phone_e164,
        error: msg,
      };
    }
  }

  if (effectiveType === "template" && !templateName) {
    templateName = "aspread_task_notification";
  }

  // Development Mock Mode (never claims live Meta transmission)
  if (!env.whatsappOutboundConfigured) {
    if (!env.whatsappDevMock) {
      const errMsg =
        "WhatsApp Cloud API credentials are missing and WHATSAPP_DEV_MOCK is disabled.";
      return {
        ok: false,
        deliveryMode: "live",
        status: "failed",
        providerMessageId: null,
        notificationLogId: null,
        recipientPhone: contact.phone_e164,
        error: errMsg,
      };
    }

    const mockMessageId = `wamid.mock.${Date.now()}.${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    const { data: logRow } = await db
      .from("notification_logs")
      .insert({
        organization_id: params.organizationId,
        recipient_user_id: contact.user_id,
        recipient_phone: contact.phone_e164,
        channel: "whatsapp",
        message_type: effectiveType,
        template_name: templateName,
        body_preview: params.body.slice(0, 240),
        provider_message_id: mockMessageId,
        status: "simulated_mock",
        delivery_mode: "mock",
        metadata: {
          note: "Simulated in development mock mode; not delivered to Meta Cloud API.",
          within24hWindow: withinWindow,
        },
      })
      .select("id")
      .single();

    await recordActionLog(db, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorChannel: params.actorChannel ?? "system",
      actionName: "whatsapp.send_mock",
      entityType: "whatsapp_contact",
      entityId: contact.id,
      status: "success",
      inputSummary: {
        recipientPhone: contact.phone_e164,
        messageType: effectiveType,
        templateName,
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
      recipientPhone: contact.phone_e164,
    };
  }

  // Official Meta WhatsApp Business Cloud API request
  const endpoint = `https://graph.facebook.com/${env.whatsappApiVersion}/${env.whatsappPhoneNumberId}/messages`;
  const graphPayload =
    effectiveType === "template"
      ? {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: contact.phone_e164.replace(/^\+/, ""),
          type: "template",
          template: {
            name: templateName,
            language: { code: "en" },
            components:
              params.templateParams && params.templateParams.length > 0
                ? [
                    {
                      type: "body",
                      parameters: params.templateParams.map((text) => ({
                        type: "text",
                        text,
                      })),
                    },
                  ]
                : undefined,
          },
        }
      : {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: contact.phone_e164.replace(/^\+/, ""),
          type: "text",
          text: {
            preview_url: false,
            body: params.body,
          },
        };

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.whatsappAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(graphPayload),
    });

    const responseJson = (await response.json()) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; code?: number };
    };

    if (!response.ok || !responseJson.messages?.[0]?.id) {
      const apiError =
        responseJson.error?.message ??
        `Meta Graph API returned status ${response.status}`;

      const { data: errLog } = await db
        .from("notification_logs")
        .insert({
          organization_id: params.organizationId,
          recipient_user_id: contact.user_id,
          recipient_phone: contact.phone_e164,
          channel: "whatsapp",
          message_type: effectiveType,
          template_name: templateName,
          body_preview: params.body.slice(0, 240),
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
        actionName: "whatsapp.send_live",
        entityType: "whatsapp_contact",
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
        recipientPhone: contact.phone_e164,
        error: apiError,
      };
    }

    const providerMessageId = responseJson.messages[0].id;
    const { data: logRow } = await db
      .from("notification_logs")
      .insert({
        organization_id: params.organizationId,
        recipient_user_id: contact.user_id,
        recipient_phone: contact.phone_e164,
        channel: "whatsapp",
        message_type: effectiveType,
        template_name: templateName,
        body_preview: params.body.slice(0, 240),
        provider_message_id: providerMessageId,
        status: "sent",
        delivery_mode: "live",
      })
      .select("id")
      .single();

    await recordActionLog(db, {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorChannel: params.actorChannel ?? "system",
      actionName: "whatsapp.send_live",
      entityType: "whatsapp_contact",
      entityId: contact.id,
      status: "success",
      outputSummary: { providerMessageId, recipientPhone: contact.phone_e164 },
      idempotencyKey: params.idempotencyKey ?? null,
    });

    return {
      ok: true,
      deliveryMode: "live",
      status: "sent",
      providerMessageId,
      notificationLogId: logRow?.id ?? null,
      recipientPhone: contact.phone_e164,
    };
  } catch (err) {
    const errMessage =
      err instanceof Error ? err.message : "Network error calling Meta API";
    return {
      ok: false,
      deliveryMode: "live",
      status: "failed",
      providerMessageId: null,
      notificationLogId: null,
      recipientPhone: contact.phone_e164,
      error: errMessage,
    };
  }
}
