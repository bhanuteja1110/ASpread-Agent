import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { leadStatusSchema } from "@/lib/domain/schemas";
import { paginateRows, parsePaginationParams } from "@/lib/http/pagination";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse } from "@/lib/http/responses";
import { createLead, listLeads } from "@/lib/services/leads";

export async function GET(request: Request) {
  try {
    const { actor, db } = await getProtectedRouteContext("clients:read");
    const { searchParams } = new URL(request.url);
    const rawStatus = searchParams.get("status");
    const leads = await listLeads(db, actor, {
      status: rawStatus ? leadStatusSchema.parse(rawStatus) : undefined,
      search: searchParams.get("search") ?? undefined,
    });
    const { page, pageSize } = parsePaginationParams(searchParams, 50);
    const paged = paginateRows(leads, page, pageSize);

    return NextResponse.json({
      leads: paged.items,
      pagination: paged.pagination,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("clients:write");
    enforceRateLimit(`clients:create:${actor.userId}`, 30, 60_000);
    const body: unknown = await request.json();
    const result = await createLead(adminDb, actor, body, "web");
    return NextResponse.json(result, {
      status: result.deduplicated ? 200 : 201,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
