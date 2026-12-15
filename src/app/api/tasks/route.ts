import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import {
  taskPrioritySchema,
  taskStatusSchema,
  uuidSchema,
} from "@/lib/domain/schemas";
import { paginateRows, parsePaginationParams } from "@/lib/http/pagination";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse } from "@/lib/http/responses";
import { createTask, listTasks } from "@/lib/services/tasks";

export async function GET(request: Request) {
  try {
    const { actor, db } = await getProtectedRouteContext("tasks:read");
    const { searchParams } = new URL(request.url);
    const rawStatus = searchParams.get("status");
    const rawPriority = searchParams.get("priority");
    const rawAssignee = searchParams.get("assigneeId");
    const rawProject = searchParams.get("projectId");

    const tasks = await listTasks(db, actor, {
      status: rawStatus ? taskStatusSchema.parse(rawStatus) : undefined,
      priority: rawPriority ? taskPrioritySchema.parse(rawPriority) : undefined,
      assigneeId: rawAssignee ? uuidSchema.parse(rawAssignee) : undefined,
      projectId: rawProject ? uuidSchema.parse(rawProject) : undefined,
      overdueOnly: searchParams.get("overdue") === "true",
      search: searchParams.get("search") ?? undefined,
    });
    const { page, pageSize } = parsePaginationParams(searchParams, 50);
    const paged = paginateRows(tasks, page, pageSize);

    return NextResponse.json({
      tasks: paged.items,
      pagination: paged.pagination,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("tasks:assign");
    enforceRateLimit(`tasks:create:${actor.userId}`, 40, 60_000);
    const body: unknown = await request.json();
    const result = await createTask(adminDb, actor, body, "web");
    return NextResponse.json(result, {
      status: result.deduplicated ? 200 : 201,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
