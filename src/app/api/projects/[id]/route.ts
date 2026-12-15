import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";
import { getProjectWithDetails, updateProject } from "@/lib/services/projects";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, db } = await getProtectedRouteContext("projects:read");
    const { id } = await context.params;
    const projectId = uuidSchema.parse(id);
    const details = await getProjectWithDetails(db, actor, projectId);
    return NextResponse.json(details);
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
    const body: unknown = await request.json();
    const project = await updateProject(adminDb, actor, projectId, body, "web");
    return NextResponse.json({ project });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
