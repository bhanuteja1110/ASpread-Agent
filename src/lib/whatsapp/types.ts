export interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        messaging_product?: string;
        metadata?: {
          display_phone_number?: string;
          phone_number_id?: string;
        };
        contacts?: Array<{
          profile?: { name?: string };
          wa_id?: string;
        }>;
        messages?: Array<{
          from?: string;
          id?: string;
          timestamp?: string;
          type?: string;
          text?: { body?: string };
        }>;
        statuses?: Array<{
          id?: string;
          status?: "sent" | "delivered" | "read" | "failed";
          timestamp?: string;
          recipient_id?: string;
          errors?: Array<{
            code?: number;
            title?: string;
            message?: string;
          }>;
        }>;
      };
    }>;
  }>;
}

export interface SendWhatsAppParams {
  organizationId: string;
  recipientUserId?: string | null;
  recipientPhone?: string | null;
  messageType: "text" | "template";
  body: string;
  templateName?: string;
  templateParams?: string[];
  actorUserId?: string | null;
  actorChannel?: "web" | "ai_assistant" | "whatsapp" | "n8n" | "system";
  idempotencyKey?: string | null;
}

export interface SendWhatsAppResult {
  ok: boolean;
  deliveryMode: "live" | "mock";
  status: "sent" | "simulated_mock" | "failed";
  providerMessageId: string | null;
  notificationLogId: string | null;
  recipientPhone: string;
  error?: string;
}
