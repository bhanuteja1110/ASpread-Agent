import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { uuidSchema } from "@/lib/domain/schemas";
import type { AuthenticatedActor, MemberRole, Task } from "@/lib/domain/types";
import { isOverdue } from "@/lib/domain/dates";
import { recordActionLog } from "@/lib/services/audit";
import { createLead } from "@/lib/services/leads";
import { generateOperationalReport } from "@/lib/services/reports";
import { createTask } from "@/lib/services/tasks";
import { sendTelegramMessage } from "@/lib/telegram/client";

export const n8nEventBodySchema = z.object({
  organizationId: uuidSchema,
  workflowCode: z.string().trim().min(3).max(80),
  triggerSource: z.string().trim().default("n8n"),
  actorUserId: uuidSchema.optional(),
  eventType: z.enum([
    "task_create",
    "task_assignment_notify",
    "client_enquiry",
    "telegram_incoming_event",
    "error_report",
  ]),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export const n8nOrgTriggerSchema = z.object({
  organizationId: uuidSchema,
  workflowCode: z.string().trim().min(3).max(80).optional(),
  triggerSource: z.string().trim().default("n8n-cron"),
});

async function resolveN8nActor(
  db: SupabaseClient,
  organizationId: string,
  preferredUserId?: string
): Promise<AuthenticatedActor | null> {
  const { data: org } = await db
    .from("organizations")
    .select("id, name")
    .eq("id", organizationId)
    .maybeSingle();
  if (!org) return null;

  let membership: {
    user_id: string;
    role: string;
    is_active: boolean;
  } | null = null;

  if (preferredUserId) {
    const { data } = await db
      .from("memberships")
      .select("user_id, role, is_active")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .eq("user_id", preferredUserId)
      .limit(1)
      .maybeSingle();
    membership = (data as typeof membership) ?? null;
  }

  if (!membership) {
    const { data: candidates } = await db
      .from("memberships")
      .select("user_id, role, is_active")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .limit(25);

    const priority = { owner: 0, admin: 1, manager: 2 } as const;
    const rows = ((candidates ?? []) as Array<{
      user_id: string;
      role: string;
      is_active: boolean;
    }>)
      .filter((r) => r.role === "owner" || r.role === "admin" || r.role === "manager")
      .sort((a, b) => {
        const pa = priority[a.role as keyof typeof priority] ?? 99;
        const pb = priority[b.role as keyof typeof priority] ?? 99;
        return pa - pb;
      });
    membership = rows[0] ?? null;
  }

  if (!membership) return null;

  const { data: profile } = await db
    .from("profiles")
    .select("email, full_name, job_title")
    .eq("id", membership.user_id)
    .maybeSingle();

  return {
    userId: membership.user_id as string,
    email: (profile?.email as string) ?? "",
    fullName: (profile?.full_name as string) ?? "n8n Automation Actor",
    jobTitle: (profile?.job_title as string | null) ?? null,
    organizationId,
    organizationName: org.name as string,
    role: membership.role as MemberRole,
    isActive: true,
    channel: "n8n",
  };
}

async function isWorkflowEnabled(
  db: SupabaseClient,
  organizationId: string,
  workflowCode: string
): Promise<boolean> {
  const { data } = await db
    .from("automation_configs")
    .select("is_enabled")
    .eq("organization_id", organizationId)
    .eq("workflow_code", workflowCode)
    .maybeSingle();

  if (!data) return true;
  return Boolean(data.is_enabled);
}

async function recordAutomationRun(
  db: SupabaseClient,
  params: {
    organizationId: string;
    workflowCode: string;
    triggerSource: string;
    status: "success" | "failed" | "skipped";
    idempotencyKey?: string | null;
    summary?: Record<string, unknown>;
    errorMessage?: string | null;
  }
) {
  const nowIso = new Date().toISOString();
  await db.from("automation_runs").insert({
    organization_id: params.organizationId,
    workflow_code: params.workflowCode,
    trigger_source: params.triggerSource,
    status: params.status,
    idempotency_key: params.idempotencyKey ?? null,
    summary: params.summary ?? {},
    error_message: params.errorMessage ?? null,
    started_at: nowIso,
    finished_at: nowIso,
  });

  await db
    .from("automation_configs")
    .update({
      last_run_at: nowIso,
      last_status: params.status,
    })
    .eq("organization_id", params.organizationId)
    .eq("workflow_code", params.workflowCode);
}

export async function processN8nEvent(
  db: SupabaseClient,
  rawBody: unknown,
  idempotencyKey: string
): Promise<{ ok: boolean; deduplicated?: boolean; skipped?: boolean; summary: Record<string, unknown> }> {
  const input = n8nEventBodySchema.parse(rawBody);
  const scopedKey = `${input.workflowCode}:${idempotencyKey}`;

  const { data: existingIdem } = await db
    .from("idempotency_keys")
    .select("response_snapshot")
    .eq("scope", "n8n_event")
    .eq("idempotency_key", scopedKey)
    .maybeSingle();

  if (existingIdem) {
    return {
      ok: true,
      deduplicated: true,
      summary: (existingIdem.response_snapshot ?? {}) as Record<string, unknown>,
    };
  }

  const enabled = await isWorkflowEnabled(
    db,
    input.organizationId,
    input.workflowCode
  );
  if (!enabled) {
    await recordAutomationRun(db, {
      organizationId: input.organizationId,
      workflowCode: input.workflowCode,
      triggerSource: input.triggerSource,
      status: "skipped",
      idempotencyKey,
      summary: { reason: "Workflow disabled in studio automation controls" },
    });
    return {
      ok: true,
      skipped: true,
      summary: { skipped: true, reason: "Workflow disabled" },
    };
  }

  const actor = await resolveN8nActor(
    db,
    input.organizationId,
    input.actorUserId
  );
  if (!actor) {
    await recordAutomationRun(db, {
      organizationId: input.organizationId,
      workflowCode: input.workflowCode,
      triggerSource: input.triggerSource,
      status: "failed",
      idempotencyKey,
      errorMessage: "No active authorized actor found for organization",
    });
    throw new Error("Authorized actor not found for organization");
  }

  let summary: Record<string, unknown> = {};

  try {
    if (input.eventType === "task_create") {
      const { task } = await createTask(
        db,
        actor,
        {
          ...input.payload,
          idempotencyKey: scopedKey,
        },
        "n8n"
      );
      summary = { taskId: task.id, title: task.title };
    } else if (input.eventType === "task_assignment_notify") {
      const targetUserId = z.string().uuid().parse(input.payload.assigneeUserId);
      const taskTitle = z.string().min(1).parse(input.payload.taskTitle);
      const sendRes = await sendTelegramMessage(db, {
        organizationId: input.organizationId,
        recipientUserId: targetUserId,
        body: `Task Assigned: ${taskTitle}. Check ASpread AI for deadline and project notes.`,
        actorUserId: actor.userId,
        actorChannel: "n8n",
        idempotencyKey: scopedKey,
      });
      summary = {
        notified: sendRes.ok,
        deliveryMode: sendRes.deliveryMode,
        status: sendRes.status,
      };
    } else if (input.eventType === "client_enquiry") {
      const { lead } = await createLead(
        db,
        actor,
        {
          ...input.payload,
          source: (input.payload.source as string) ?? "website",
          idempotencyKey: scopedKey,
        },
        "n8n"
      );
      summary = { leadId: lead.id, companyName: lead.company_name };
    } else if (input.eventType === "telegram_incoming_event") {
      await recordActionLog(db, {
        organizationId: input.organizationId,
        actorUserId: actor.userId,
        actorChannel: "n8n",
        actionName: "n8n.telegram_routed",
        status: "success",
        inputSummary: input.payload,
        idempotencyKey: scopedKey,
      });
      summary = { routed: true };
    } else if (input.eventType === "error_report") {
      await recordActionLog(db, {
        organizationId: input.organizationId,
        actorUserId: actor.userId,
        actorChannel: "n8n",
        actionName: "n8n.workflow_error",
        status: "failed",
        inputSummary: input.payload,
        errorMessage:
          typeof input.payload.errorMessage === "string"
            ? input.payload.errorMessage
            : "n8n workflow reported an execution error",
        idempotencyKey: scopedKey,
      });
      summary = { loggedError: true };
    }

    await db.from("idempotency_keys").insert({
      organization_id: input.organizationId,
      scope: "n8n_event",
      idempotency_key: scopedKey,
      response_snapshot: summary,
    });

    await recordAutomationRun(db, {
      organizationId: input.organizationId,
      workflowCode: input.workflowCode,
      triggerSource: input.triggerSource,
      status: "success",
      idempotencyKey,
      summary,
    });

    return { ok: true, summary };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Automation execution failed";
    await recordAutomationRun(db, {
      organizationId: input.organizationId,
      workflowCode: input.workflowCode,
      triggerSource: input.triggerSource,
      status: "failed",
      idempotencyKey,
      errorMessage: errMsg,
    });
    throw err;
  }
}

export async function runDueRemindersBatch(
  db: SupabaseClient,
  organizationId: string,
  triggerSource = "n8n-cron",
  idempotencyKey?: string
): Promise<{ processed: number; sent: number; failed: number; skipped?: boolean }> {
  const workflowCode = "SAI-04-Reminder-Engine";
  if (!(await isWorkflowEnabled(db, organizationId, workflowCode))) {
    await recordAutomationRun(db, {
      organizationId,
      workflowCode,
      triggerSource,
      status: "skipped",
      idempotencyKey,
    });
    return { processed: 0, sent: 0, failed: 0, skipped: true };
  }

  const nowIso = new Date().toISOString();
  const { data: dueReminders } = await db
    .from("reminders")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("status", "scheduled")
    .lte("scheduled_for", nowIso)
    .limit(50);

  let sent = 0;
  let failed = 0;
  const rows = dueReminders ?? [];

  for (const rem of rows) {
    if (rem.channel === "telegram") {
      const dispatch = await sendTelegramMessage(db, {
        organizationId,
        recipientUserId: rem.target_user_id as string,
        body: rem.message as string,
        actorChannel: "n8n",
      });
      await db
        .from("reminders")
        .update({
          status: dispatch.ok ? "sent" : "failed",
          sent_at: dispatch.ok ? nowIso : null,
        })
        .eq("id", rem.id);
      if (dispatch.ok) sent += 1;
      else failed += 1;
    } else {
      await db.from("notification_logs").insert({
        organization_id: organizationId,
        recipient_user_id: rem.target_user_id,
        channel: "in_app",
        message_type: "text",
        body_preview: String(rem.message).slice(0, 240),
        status: "sent",
        delivery_mode: "live",
      });
      await db
        .from("reminders")
        .update({ status: "sent", sent_at: nowIso })
        .eq("id", rem.id);
      sent += 1;
    }
  }

  await recordAutomationRun(db, {
    organizationId,
    workflowCode,
    triggerSource,
    status: "success",
    idempotencyKey,
    summary: { processed: rows.length, sent, failed },
  });

  return { processed: rows.length, sent, failed };
}

export async function runProgressCheckBatch(
  db: SupabaseClient,
  organizationId: string,
  triggerSource = "n8n-cron",
  idempotencyKey?: string,
  preferredActorUserId?: string
): Promise<{ overdueTasks: number; blockedTasks: number; skipped?: boolean }> {
  const workflowCode = "SAI-05-Progress-Tracking";
  if (!(await isWorkflowEnabled(db, organizationId, workflowCode))) {
    await recordAutomationRun(db, {
      organizationId,
      workflowCode,
      triggerSource,
      status: "skipped",
      idempotencyKey,
    });
    return { overdueTasks: 0, blockedTasks: 0, skipped: true };
  }

  const { data: tasksData } = await db
    .from("tasks")
    .select("*")
    .eq("organization_id", organizationId);

  const tasks = (tasksData ?? []) as Task[];
  const now = new Date();
  const overdueTasks = tasks.filter((t) => isOverdue(t.due_at, t.status, now));
  const blockedTasks = tasks.filter((t) => t.status === "blocked");

  let ownerNotified = false;
  if (overdueTasks.length > 0 || blockedTasks.length > 0) {
    const ownerActor = await resolveN8nActor(
      db,
      organizationId,
      preferredActorUserId
    );
    if (ownerActor) {
      const alertText = `ASpread Progress Alert: ${overdueTasks.length} overdue task(s) and ${blockedTasks.length} blocked task(s) need attention.`;
      const tgResult = await sendTelegramMessage(db, {
        organizationId,
        recipientUserId: ownerActor.userId,
        body: alertText,
        actorUserId: ownerActor.userId,
        actorChannel: "n8n",
      });
      if (!tgResult.ok) {
        await db.from("notification_logs").insert({
          organization_id: organizationId,
          recipient_user_id: ownerActor.userId,
          channel: "in_app",
          message_type: "text",
          body_preview: alertText,
          status: "sent",
          delivery_mode: "live",
        });
      }
      ownerNotified = true;
    }
  }

  await recordAutomationRun(db, {
    organizationId,
    workflowCode,
    triggerSource,
    status: "success",
    idempotencyKey,
    summary: {
      overdueTasks: overdueTasks.length,
      blockedTasks: blockedTasks.length,
      ownerNotified,
    },
  });

  return {
    overdueTasks: overdueTasks.length,
    blockedTasks: blockedTasks.length,
  };
}

export async function runDailyReportBatch(
  db: SupabaseClient,
  organizationId: string,
  triggerSource = "n8n-cron",
  idempotencyKey?: string,
  preferredActorUserId?: string
): Promise<{ reportId?: string; skipped?: boolean }> {
  const workflowCode = "SAI-06-Daily-Report";
  if (!(await isWorkflowEnabled(db, organizationId, workflowCode))) {
    await recordAutomationRun(db, {
      organizationId,
      workflowCode,
      triggerSource,
      status: "skipped",
      idempotencyKey,
    });
    return { skipped: true };
  }

  const actor = await resolveN8nActor(db, organizationId, preferredActorUserId);
  if (!actor) {
    await recordAutomationRun(db, {
      organizationId,
      workflowCode,
      triggerSource,
      status: "failed",
      idempotencyKey,
      errorMessage:
        "No active owner, admin, or manager membership found to generate daily report",
    });
    throw new Error(
      "No active owner, admin, or manager membership found to generate daily report"
    );
  }

  const report = await generateOperationalReport(db, actor, "daily", "n8n");
  const digestText = report.summary_markdown.slice(0, 800);
  const tgResult = await sendTelegramMessage(db, {
    organizationId,
    recipientUserId: actor.userId,
    body: digestText,
    actorUserId: actor.userId,
    actorChannel: "n8n",
  });
  if (!tgResult.ok) {
    await db.from("notification_logs").insert({
      organization_id: organizationId,
      recipient_user_id: actor.userId,
      channel: "in_app",
      message_type: "text",
      body_preview: digestText.slice(0, 240),
      status: "sent",
      delivery_mode: "live",
    });
  }

  await recordAutomationRun(db, {
    organizationId,
    workflowCode,
    triggerSource,
    status: "success",
    idempotencyKey,
    summary: {
      reportId: report.id,
      ownerNotifiedViaTelegram: tgResult.ok,
      ...report.metrics,
    },
  });

  return { reportId: report.id };
}
