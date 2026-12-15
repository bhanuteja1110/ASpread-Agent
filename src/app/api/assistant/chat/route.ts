import { NextResponse } from "next/server";
import { runAssistantTurn } from "@/lib/ai/orchestrator";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { assistantChatRequestSchema } from "@/lib/domain/schemas";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("ai:chat");
    const input = await parseJsonBody(request, assistantChatRequestSchema);

    const turn = await runAssistantTurn({
      db: adminDb,
      actor,
      conversationId: input.conversationId,
      userMessage: input.message,
    });

    return NextResponse.json(turn);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
