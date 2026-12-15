import { NextResponse } from "next/server";
import { requireAuthenticatedActor } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { approvalDecisionSchema, uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuthenticatedActor("approvals:decide");
    const { id } = await context.params;
    const approvalId = uuidSchema.parse(id);
    const input = await parseJsonBody(request, approvalDecisionSchema);

    const db =
      createSupabaseAdminClient() ?? (await createSupabaseServerClient());
    if (!db) {
      return NextResponse.json(
        { error: "Database unavailable" },
        { status: 503 }
      );
    }

    const { data: existing, error: fetchError } = await db
      .from("approvals")
      .select("*")
      .eq("id", approvalId)
      .eq("organization_id", actor.organizationId)
      .maybeSingle();

    if (fetchError || !existing) {
      return NextResponse.json(
        { error: "Approval request not found" },
        { status: 404 }
      );
    }

    if (existing.status !== "pending") {
      return NextResponse.json(
        { error: `Approval already finalized as ${existing.status}` },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateError } = await db
      .from("approvals")
      .update({
        status: input.decision,
        decided_by: actor.userId,
        decided_at: nowIso,
        decision_note: input.note ?? null,
      })
      .eq("id", approvalId)
      .eq("organization_id", actor.organizationId)
      .eq("status", "pending")
      .select("*")
      .single();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: updateError?.message ?? "Failed to update approval" },
        { status: 500 }
      );
    }

    await db.from("action_logs").insert({
      organization_id: actor.organizationId,
      actor_user_id: actor.userId,
      actor_channel: "web",
      action_name: `approval.${input.decision}`,
      entity_type: "approval",
      entity_id: approvalId,
      status: "success",
      input_summary: {
        action_type: existing.action_type,
        title: existing.title,
      },
      output_summary: {
        decision: input.decision,
        decided_at: nowIso,
      },
    });

    return NextResponse.json({ approval: updated });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
