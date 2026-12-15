import { NextResponse } from "next/server";
import { z } from "zod";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { toggleAutomationSchema } from "@/lib/domain/schemas";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import {
  runDailyReportBatch,
  runDueRemindersBatch,
  runProgressCheckBatch,
} from "@/lib/n8n/engine";
import { recordActionLog } from "@/lib/services/audit";

const manualRunSchema = z.object({
  workflowCode: z.enum([
    "SAI-04-Reminder-Engine",
    "SAI-05-Progress-Tracking",
    "SAI-06-Daily-Report",
  ]),
});

export async function GET() {
  try {
    const { actor, db } = await getProtectedRouteContext("projects:read");
    const [{ data: configs }, { data: runs }] = await Promise.all([
      db
        .from("automation_configs")
        .select("*")
        .eq("organization_id", actor.organizationId)
        .order("workflow_code", { ascending: true }),
      db
        .from("automation_runs")
        .select("*")
        .eq("organization_id", actor.organizationId)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    return NextResponse.json({
      configs: configs ?? [],
      runs: runs ?? [],
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("automations:manage");
    const input = await parseJsonBody(request, toggleAutomationSchema);

    const { data, error } = await adminDb
      .from("automation_configs")
      .update({
        is_enabled: input.isEnabled,
        updated_by: actor.userId,
      })
      .eq("organization_id", actor.organizationId)
      .eq("workflow_code", input.workflowCode)
      .select("*")
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? "Workflow config not found" },
        { status: error ? 500 : 404 }
      );
    }

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "automation.toggle",
      entityType: "automation_config",
      entityId: data.id,
      status: "success",
      inputSummary: {
        workflowCode: input.workflowCode,
        isEnabled: input.isEnabled,
      },
    });

    return NextResponse.json({ config: data });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("automations:manage");
    const input = await parseJsonBody(request, manualRunSchema);
    const idempotencyKey = `manual-${Date.now()}`;

    let result: unknown;
    if (input.workflowCode === "SAI-04-Reminder-Engine") {
      result = await runDueRemindersBatch(
        adminDb,
        actor.organizationId,
        `manual:${actor.email}`,
        idempotencyKey
      );
    } else if (input.workflowCode === "SAI-05-Progress-Tracking") {
      result = await runProgressCheckBatch(
        adminDb,
        actor.organizationId,
        `manual:${actor.email}`,
        idempotencyKey,
        actor.userId
      );
    } else {
      result = await runDailyReportBatch(
        adminDb,
        actor.organizationId,
        `manual:${actor.email}`,
        idempotencyKey,
        actor.userId
      );
    }

    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
