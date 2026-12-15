import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "@/lib/auth/permissions";
import { AuthError } from "@/lib/auth/session";
import { resolveNaturalDeadline, toUtcIso } from "@/lib/domain/dates";
import type { AuthenticatedActor, Reminder } from "@/lib/domain/types";
import { recordActionLog } from "@/lib/services/audit";

export async function scheduleReminder(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  input: {
    targetUserId: string;
    taskId?: string | null;
    message: string;
    channel?: "whatsapp" | "in_app";
    scheduledFor: string;
    idempotencyKey?: string | null;
  },
  actorChannel: "web" | "ai_assistant" | "whatsapp" | "n8n" = "web"
): Promise<{ reminder: Reminder; deduplicated: boolean }> {
  if (!hasPermission(actor.role, "reminders:schedule")) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel,
      actionName: "reminder.schedule",
      status: "denied",
      errorMessage: `Role ${actor.role} cannot schedule reminders`,
    });
    throw new AuthError("Permission denied to schedule reminders", 403);
  }

  if (input.idempotencyKey) {
    const { data: existing } = await db
      .from("reminders")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();
    if (existing) {
      return { reminder: existing as Reminder, deduplicated: true };
    }
  }

  const scheduledUtc =
    resolveNaturalDeadline(input.scheduledFor) ?? toUtcIso(input.scheduledFor);

  const { data, error } = await db
    .from("reminders")
    .insert({
      organization_id: actor.organizationId,
      target_user_id: input.targetUserId,
      task_id: input.taskId ?? null,
      message: input.message,
      channel: input.channel ?? "whatsapp",
      scheduled_for: scheduledUtc,
      status: "scheduled",
      created_by: actor.userId,
      idempotency_key: input.idempotencyKey ?? null,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to schedule reminder");
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel,
    actionName: "reminder.schedule",
    entityType: "reminder",
    entityId: data.id,
    status: "success",
    inputSummary: {
      targetUserId: input.targetUserId,
      channel: input.channel ?? "whatsapp",
      scheduledFor: scheduledUtc,
    },
  });

  return { reminder: data as Reminder, deduplicated: false };
}
