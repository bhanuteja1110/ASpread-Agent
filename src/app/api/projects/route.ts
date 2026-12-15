import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { projectStatusSchema } from "@/lib/domain/schemas";
import type { ProjectStatus } from "@/lib/domain/types";
import { paginateRows, parsePaginationParams } from "@/lib/http/pagination";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse } from "@/lib/http/responses";
import { createProject, listProjects } from "@/lib/services/projects";

export async function GET(request: Request) {
  try {
    const { actor, db } = await getProtectedRouteContext("projects:read");
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") ?? undefined;
    const rawStatus = searchParams.get("status");
    const status: ProjectStatus | undefined = rawStatus
      ? projectStatusSchema.parse(rawStatus)
      : undefined;
    const overdueOnly = searchParams.get("overdue") === "true";

    const projects = await listProjects(db, actor, {
      search,
      status,
      overdueOnly,
    });
    const { page, pageSize } = parsePaginationParams(searchParams, 50);
    const paged = paginateRows(projects, page, pageSize);

    return NextResponse.json({
      projects: paged.items,
      pagination: paged.pagination,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("projects:write");
    enforceRateLimit(`projects:create:${actor.userId}`, 30, 60_000);
    const body: unknown = await request.json();
    const project = await createProject(adminDb, actor, body, "web");
    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
