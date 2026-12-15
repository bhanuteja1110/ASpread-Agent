import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";
import { getTaskWithDetails, updateTask } from "@/lib/services/tasks";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, db } = await getProtectedRouteContext("tasks:read");
    const { id } = await context.params;
    const taskId = uuidSchema.parse(id);
    const details = await getTaskWithDetails(db, actor, taskId);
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
    const { actor, adminDb } = await getProtectedRouteContext("tasks:write");
    const { id } = await context.params;
    const taskId = uuidSchema.parse(id);
    const body: unknown = await request.json();
    const task = await updateTask(adminDb, actor, taskId, body, "web");
    return NextResponse.json({ task });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
