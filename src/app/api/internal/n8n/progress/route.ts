import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/http/responses";
import { n8nOrgTriggerSchema, runProgressCheckBatch } from "@/lib/n8n/engine";
import { authenticateN8nWebhookRequest } from "@/lib/n8n/http-guard";

export async function POST(request: Request) {
  try {
    const auth = await authenticateN8nWebhookRequest(request);
    if (!auth.ok) return auth.response;

    const input = n8nOrgTriggerSchema.parse(auth.parsedBody);
    const result = await runProgressCheckBatch(
      auth.adminDb,
      input.organizationId,
      input.triggerSource,
      auth.idempotencyKey
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
