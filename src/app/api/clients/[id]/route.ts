import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";
import { updateLead } from "@/lib/services/leads";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("clients:write");
    const { id } = await context.params;
    const leadId = uuidSchema.parse(id);
    const body: unknown = await request.json();
    const lead = await updateLead(adminDb, actor, leadId, body);
    return NextResponse.json({ lead });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
