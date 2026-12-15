import { NextResponse } from "next/server";
import { z } from "zod";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";
import { createMilestone, updateMilestone } from "@/lib/services/projects";

const patchMilestonePayloadSchema = z.object({
  milestoneId: uuidSchema,
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(["pending", "in_progress", "completed"]).optional(),
  dueAt: z.string().trim().optional().nullable(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("projects:write");
    const { id } = await context.params;
    const projectId = uuidSchema.parse(id);
    const body: unknown = await request.json();
    const milestone = await createMilestone(adminDb, actor, projectId, body);
    return NextResponse.json({ milestone }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("projects:write");
    const { id } = await context.params;
    const projectId = uuidSchema.parse(id);
    const raw: unknown = await request.json();
    const parsed = patchMilestonePayloadSchema.parse(raw);
    const milestone = await updateMilestone(
      adminDb,
      actor,
      projectId,
      parsed.milestoneId,
      parsed
    );
    return NextResponse.json({ milestone });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
