import { NextResponse } from "next/server";
import { z } from "zod";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { generateOperationalReport } from "@/lib/services/reports";

const createReportSchema = z.object({
  reportType: z.enum(["daily", "weekly", "custom"]).default("daily"),
});

export async function GET() {
  try {
    const { actor, db } = await getProtectedRouteContext("reports:generate");
    const { data, error } = await db
      .from("operational_reports")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) throw new Error(error.message);
    return NextResponse.json({ reports: data ?? [] });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("reports:generate");
    const input = await parseJsonBody(request, createReportSchema);
    const report = await generateOperationalReport(
      adminDb,
      actor,
      input.reportType,
      "web"
    );
    return NextResponse.json({ report }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
