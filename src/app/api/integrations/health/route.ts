import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse } from "@/lib/http/responses";
import {
  evaluateStaticIntegrationHealth,
  runLiveIntegrationProbes,
} from "@/lib/integrations/health";

export async function GET() {
  try {
    await getProtectedRouteContext("projects:read");
    const report = evaluateStaticIntegrationHealth();
    return NextResponse.json(report);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST() {
  try {
    const { actor } = await getProtectedRouteContext("settings:manage");
    enforceRateLimit(`integrations:probe:${actor.userId}`, 10, 60_000);
    const report = await runLiveIntegrationProbes();
    return NextResponse.json(report);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
