import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { updateAIPermissionSchema } from "@/lib/domain/schemas";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { recordActionLog } from "@/lib/services/audit";

export async function PATCH(request: Request) {
  try {
    // Only studio owner holds roles:manage permission
    const { actor, adminDb } = await getProtectedRouteContext("roles:manage");
    const input = await parseJsonBody(request, updateAIPermissionSchema);

    if (input.role === "owner" && !input.allowed) {
      return NextResponse.json(
        { error: "Owner permissions cannot be disabled" },
        { status: 400 }
      );
    }

    const { data, error } = await adminDb
      .from("ai_permissions")
      .upsert(
        {
          organization_id: actor.organizationId,
          role: input.role,
          tool_name: input.toolName,
          allowed: input.allowed,
          requires_owner_approval: input.requiresOwnerApproval,
          updated_by: actor.userId,
        },
        { onConflict: "organization_id,role,tool_name" }
      )
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Failed to update AI permission");
    }

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "settings.ai_permission_update",
      entityType: "ai_permission",
      entityId: data.id,
      status: "success",
      inputSummary: {
        role: input.role,
        toolName: input.toolName,
        allowed: input.allowed,
        requiresOwnerApproval: input.requiresOwnerApproval,
      },
    });

    return NextResponse.json({ permission: data });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
