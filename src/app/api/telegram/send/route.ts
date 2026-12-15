import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { sendTelegramRequestSchema } from "@/lib/domain/schemas";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { sendTelegramMessage } from "@/lib/telegram/client";

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("telegram:send");
    enforceRateLimit(`telegram:send:${actor.userId}`, 20, 60_000);
    const input = await parseJsonBody(request, sendTelegramRequestSchema);

    if (
      !input.recipientUserId &&
      !input.recipientChatId &&
      !input.recipientUsername
    ) {
      return NextResponse.json(
        {
          error:
            "Provide recipientUserId, recipientChatId, or recipientUsername",
        },
        { status: 400 }
      );
    }

    const result = await sendTelegramMessage(adminDb, {
      organizationId: actor.organizationId,
      recipientUserId: input.recipientUserId,
      recipientChatId: input.recipientChatId,
      recipientUsername: input.recipientUsername,
      body: input.body,
      parseMode: input.parseMode,
      actorUserId: actor.userId,
      actorChannel: "web",
      idempotencyKey: input.idempotencyKey,
    });

    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
