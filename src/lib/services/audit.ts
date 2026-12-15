import type { SupabaseClient } from "@supabase/supabase-js";

export interface ActionLogInput {
  organizationId: string;
  actorUserId?: string | null;
  actorChannel: "web" | "ai_assistant" | "whatsapp" | "n8n" | "system";
  actionName: string;
  entityType?: string | null;
  entityId?: string | null;
  status: "success" | "failed" | "denied" | "pending_approval";
  inputSummary?: Record<string, unknown>;
  outputSummary?: Record<string, unknown>;
  errorMessage?: string | null;
  idempotencyKey?: string | null;
}

export async function recordActionLog(
  db: SupabaseClient,
  entry: ActionLogInput
): Promise<void> {
  await db.from("action_logs").insert({
    organization_id: entry.organizationId,
    actor_user_id: entry.actorUserId ?? null,
    actor_channel: entry.actorChannel,
    action_name: entry.actionName,
    entity_type: entry.entityType ?? null,
    entity_id: entry.entityId ?? null,
    status: entry.status,
    input_summary: entry.inputSummary ?? {},
    output_summary: entry.outputSummary ?? {},
    error_message: entry.errorMessage ?? null,
    idempotency_key: entry.idempotencyKey ?? null,
  });
}
