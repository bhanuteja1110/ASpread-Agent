import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";

export async function GET(request: Request) {
  try {
    const { actor, db } = await getProtectedRouteContext("ai:chat");
    const { searchParams } = new URL(request.url);
    const rawConversationId = searchParams.get("conversationId");

    let convQuery = db
      .from("conversations")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .order("last_message_at", { ascending: false })
      .limit(25);

    if (actor.role !== "owner" && actor.role !== "admin") {
      convQuery = convQuery.eq("user_id", actor.userId);
    }

    const { data: conversations, error } = await convQuery;
    if (error) {
      throw new Error(error.message);
    }

    let messages: unknown[] = [];
    if (rawConversationId) {
      const conversationId = uuidSchema.parse(rawConversationId);
      const { data: msgRows } = await db
        .from("messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .eq("organization_id", actor.organizationId)
        .order("created_at", { ascending: true });
      messages = msgRows ?? [];
    }

    return NextResponse.json({
      conversations: conversations ?? [],
      messages,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
