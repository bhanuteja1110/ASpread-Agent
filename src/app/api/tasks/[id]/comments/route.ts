import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";
import { addTaskComment } from "@/lib/services/tasks";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("tasks:read");
    const { id } = await context.params;
    const taskId = uuidSchema.parse(id);
    const body: unknown = await request.json();
    const comment = await addTaskComment(adminDb, actor, taskId, body);
    return NextResponse.json({ comment }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
