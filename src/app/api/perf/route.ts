import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { apiErrorResponse } from "@/lib/http/responses";
import {
  buildServerTimingHeader,
  createCorrelationId,
  getPerfSummarySnapshot,
} from "@/lib/perf/metrics";

export async function GET() {
  const requestId = createCorrelationId("perf");
  const t0 = performance.now();
  try {
    await getProtectedRouteContext("settings:manage");
    const snapshot = getPerfSummarySnapshot();
    const totalMs = performance.now() - t0;

    return NextResponse.json(
      { snapshot },
      {
        headers: {
          "X-Request-Id": requestId,
          "Cache-Control": "no-store",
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
