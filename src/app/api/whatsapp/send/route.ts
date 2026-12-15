import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { sendWhatsAppRequestSchema } from "@/lib/domain/schemas";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { sendWhatsAppMessage } from "@/lib/whatsapp/client";

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("whatsapp:send");
    const input = await parseJsonBody(request, sendWhatsAppRequestSchema);

    if (!input.recipientUserId && !input.recipientPhone) {
      return NextResponse.json(
        { error: "Provide recipientUserId or recipientPhone" },
        { status: 400 }
      );
    }

    const result = await sendWhatsAppMessage(adminDb, {
      organizationId: actor.organizationId,
      recipientUserId: input.recipientUserId,
      recipientPhone: input.recipientPhone,
      messageType: input.messageType,
      body: input.body,
      templateName: input.templateName,
      templateParams: input.templateParams,
      actorUserId: actor.userId,
      actorChannel: "web",
      idempotencyKey: input.idempotencyKey,
    });

    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
