import { after, NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import {
  createBackgroundJobSchema,
  enqueueBackgroundJob,
  listBackgroundJobs,
} from "@/lib/jobs/runner";
import {
  buildServerTimingHeader,
  createCorrelationId,
  recordPerfSample,
} from "@/lib/perf/metrics";

export async function GET() {
  const requestId = createCorrelationId("jobs");
  const t0 = performance.now();
  try {
    const { actor, db } = await getProtectedRouteContext("tasks:read");
    const jobs = await listBackgroundJobs(db, actor, 20);
    const totalMs = performance.now() - t0;
    recordPerfSample({
      requestId,
      category: "api",
      operation: "GET /api/jobs",
      durationMs: totalMs,
      ok: true,
    });
    return NextResponse.json(
      { jobs },
      {
        headers: {
          "X-Request-Id": requestId,
          "Server-Timing": buildServerTimingHeader([
            { name: "total", durMs: totalMs },
          ]),
        },
      }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const requestId = createCorrelationId("jobs");
  const t0 = performance.now();
  try {
    const { actor, adminDb } = await getProtectedRouteContext("tasks:read");
    enforceRateLimit(`jobs:create:${actor.userId}`, 20, 60_000);
    const input = await parseJsonBody(request, createBackgroundJobSchema);

    const { job, deduplicated } = await enqueueBackgroundJob({
      db: adminDb,
      actor,
      input,
      scheduleBackgroundWork: (task) => after(task),
    });

    const totalMs = performance.now() - t0;
    recordPerfSample({
      requestId,
      category: "api",
      operation: "POST /api/jobs",
      durationMs: totalMs,
      ok: job.status !== "failed",
    });

    return NextResponse.json(
      { job, deduplicated },
      {
        status:
          job.status === "queued" || job.status === "running" ? 202 : 200,
        headers: {
          "X-Request-Id": requestId,
          "Server-Timing": buildServerTimingHeader([
            { name: "total", durMs: totalMs },
          ]),
        },
      }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
