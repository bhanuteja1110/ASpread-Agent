import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth/session";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";
import {
  getBackgroundJob,
  retryFailedBackgroundJob,
} from "@/lib/jobs/runner";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, db } = await getProtectedRouteContext("tasks:read");
    const { id } = await context.params;
    const jobId = uuidSchema.parse(id);
    const job = await getBackgroundJob(db, actor, jobId);
    if (!job) {
      throw new AuthError("Background job not found", 404);
    }
    return NextResponse.json({ job });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("tasks:read");
    const { id } = await context.params;
    const jobId = uuidSchema.parse(id);
    const job = await retryFailedBackgroundJob({
      db: adminDb,
      actor,
      jobId,
    });
    return NextResponse.json({ job });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
