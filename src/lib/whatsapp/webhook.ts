import type { SupabaseClient } from "@supabase/supabase-js";
import { recordActionLog } from "@/lib/services/audit";
import { normalizeE164, sendWhatsAppMessage } from "@/lib/whatsapp/client";
import type { MetaWebhookPayload } from "@/lib/whatsapp/types";
import type { AuthenticatedActor, MemberRole } from "@/lib/domain/types";

export type WhatsAppTextCommandProcessor = (params: {
  db: SupabaseClient;
  actor: AuthenticatedActor;
  conversationId: string;
  text: string;
}) => Promise<{ replyText: string }>;

const defaultInboundProcessor: WhatsAppTextCommandProcessor = async ({
  actor,
  text,
}) => ({
  replyText: `Received by ASpread AI (${actor.organizationName}): "${text.slice(0, 120)}". Text commands are verified and logged.`,
});

export async function processMetaWebhookPayload(
  db: SupabaseClient,
  payload: MetaWebhookPayload,
  textProcessor: WhatsAppTextCommandProcessor = defaultInboundProcessor
): Promise<{
  processedMessages: number;
  deduplicatedMessages: number;
  rejectedUnverified: number;
  updatedStatuses: number;
}> {
  let processedMessages = 0;
  let deduplicatedMessages = 0;
  let rejectedUnverified = 0;
  let updatedStatuses = 0;

  if (payload.object !== "whatsapp_business_account") {
    return {
      processedMessages,
      deduplicatedMessages,
      rejectedUnverified,
      updatedStatuses,
    };
  }

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;

      // 1. Handle delivery statuses (sent, delivered, read, failed)
      for (const st of value.statuses ?? []) {
        if (!st.id || !st.status) continue;
        const { data: logMatch } = await db
          .from("notification_logs")
          .select("id, organization_id")
          .eq("provider_message_id", st.id)
          .maybeSingle();

        if (logMatch) {
          await db
            .from("notification_logs")
            .update({
              status: st.status,
              error_message: st.errors?.[0]?.title ?? st.errors?.[0]?.message ?? null,
            })
            .eq("id", logMatch.id);

          await recordActionLog(db, {
            organizationId: logMatch.organization_id as string,
            actorChannel: "whatsapp",
            actionName: `whatsapp.status_${st.status}`,
            entityType: "notification_log",
            entityId: logMatch.id as string,
            status: st.status === "failed" ? "failed" : "success",
            outputSummary: { providerMessageId: st.id },
          });
          updatedStatuses += 1;
        }
      }

      // 2. Handle incoming messages (text only)
      for (const msg of value.messages ?? []) {
        if (!msg.id || !msg.from) continue;

        // Idempotency / duplicate webhook guard
        const { data: existingIdem } = await db
          .from("idempotency_keys")
          .select("id")
          .eq("scope", "whatsapp_webhook")
          .eq("idempotency_key", msg.id)
          .maybeSingle();

        if (existingIdem) {
          deduplicatedMessages += 1;
          continue;
        }

        const phoneE164 = normalizeE164(msg.from);
        const { data: contact } = await db
          .from("whatsapp_contacts")
          .select("*")
          .eq("phone_e164", phoneE164)
          .eq("is_verified", true)
          .maybeSingle();

        let fallbackOrgId: string | null =
          (contact?.organization_id as string | undefined) ?? null;
        if (!fallbackOrgId && value.metadata?.phone_number_id) {
          const { data: matchedSettings } = await db
            .from("business_settings")
            .select("organization_id")
            .eq("whatsapp_phone_number_id", value.metadata.phone_number_id)
            .maybeSingle();
          fallbackOrgId =
            (matchedSettings?.organization_id as string | undefined) ?? null;
        }

        await db.from("idempotency_keys").insert({
          organization_id: fallbackOrgId,
          scope: "whatsapp_webhook",
          idempotency_key: msg.id,
          response_snapshot: { from: phoneE164, type: msg.type ?? "unknown" },
        });

        if (!contact || !contact.user_id) {
          rejectedUnverified += 1;
          if (fallbackOrgId) {
            await recordActionLog(db, {
              organizationId: fallbackOrgId,
              actorChannel: "whatsapp",
              actionName: "whatsapp.inbound_rejected",
              status: "denied",
              inputSummary: { phoneE164, messageType: msg.type ?? "unknown" },
              errorMessage: "Unverified or unlinked WhatsApp sender",
            });
          }
          continue;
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
          continue;
        }

        const nowIso = new Date().toISOString();
        await db
          .from("whatsapp_contacts")
          .update({
            last_inbound_at: nowIso,
            wa_id: msg.from,
          })
          .eq("id", contact.id);

        // Enforce TEXT ONLY scope — reject voice/audio/unsupported media cleanly
        if (msg.type !== "text" || !msg.text?.body) {
          await sendWhatsAppMessage(db, {
            organizationId: contact.organization_id as string,
            recipientUserId: contact.user_id as string,
            messageType: "text",
            body: "ASpread AI supports text messages only. Voice notes and media commands are not supported in this version.",
            actorUserId: contact.user_id as string,
            actorChannel: "whatsapp",
          });
          processedMessages += 1;
          continue;
        }

        // Resolve or create 1:1 WhatsApp conversation
        let { data: conversation } = await db
          .from("conversations")
          .select("id")
          .eq("organization_id", contact.organization_id)
          .eq("channel", "whatsapp")
          .eq("whatsapp_contact_id", contact.id)
          .maybeSingle();

        if (!conversation) {
          const { data: createdConv } = await db
            .from("conversations")
            .insert({
              organization_id: contact.organization_id,
              channel: "whatsapp",
              user_id: contact.user_id,
              whatsapp_contact_id: contact.id,
              title: `WhatsApp: ${contact.display_name}`,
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

        if (!conversation) continue;

        await db.from("messages").insert({
          organization_id: contact.organization_id,
          conversation_id: conversation.id,
          sender_type: "whatsapp_user",
          sender_user_id: contact.user_id,
          body: msg.text.body,
          external_message_id: msg.id,
        });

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
          userId: contact.user_id as string,
          email: (profile?.email as string) ?? "",
          fullName: (profile?.full_name as string) ?? contact.display_name,
          jobTitle: (profile?.job_title as string | null) ?? null,
          organizationId: contact.organization_id as string,
          organizationName: (org?.name as string) ?? "ASpread Studio",
          role: membership.role as MemberRole,
          isActive: true,
          channel: "whatsapp",
        };

        const { replyText } = await textProcessor({
          db,
          actor,
          conversationId: conversation.id as string,
          text: msg.text.body,
        });

        await db.from("messages").insert({
          organization_id: contact.organization_id,
          conversation_id: conversation.id,
          sender_type: "assistant",
          body: replyText,
        });

        await sendWhatsAppMessage(db, {
          organizationId: contact.organization_id as string,
          recipientUserId: contact.user_id as string,
          messageType: "text",
          body: replyText,
          actorUserId: contact.user_id as string,
          actorChannel: "whatsapp",
        });

        processedMessages += 1;
      }
    }
  }

  return {
    processedMessages,
    deduplicatedMessages,
    rejectedUnverified,
    updatedStatuses,
  };
}
