import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/http/responses";
import { processN8nEvent } from "@/lib/n8n/engine";
import { authenticateN8nWebhookRequest } from "@/lib/n8n/http-guard";

export async function POST(request: Request) {
  try {
    const auth = await authenticateN8nWebhookRequest(request);
    if (!auth.ok) return auth.response;

    const result = await processN8nEvent(
      auth.adminDb,
      auth.parsedBody,
      auth.idempotencyKey
    );
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
