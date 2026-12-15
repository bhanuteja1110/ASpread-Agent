import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AuthError } from "@/lib/auth/session";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { uuidSchema } from "@/lib/domain/schemas";
import type { AuthenticatedActor } from "@/lib/domain/types";
import { apiErrorResponse } from "@/lib/http/responses";
import { recordActionLog } from "@/lib/services/audit";

async function assertAuthorizedConversation(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  conversationId: string
): Promise<void> {
  const { data: conv, error } = await db
    .from("conversations")
    .select("id, user_id, organization_id")
    .eq("id", conversationId)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();

  if (
    error ||
    !conv ||
    (actor.role !== "owner" &&
      actor.role !== "admin" &&
      conv.user_id !== actor.userId)
  ) {
    throw new AuthError("Conversation not found or unauthorized", 404);
  }
}

export async function loadAuthorizedConversationMessages(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  conversationId: string,
  limit = 80
) {
  await assertAuthorizedConversation(db, actor, conversationId);
  const { data: msgRows, error } = await db
    .from("messages")
    .select(
      "id, organization_id, conversation_id, sender_type, sender_user_id, body, tool_calls, tool_results, external_message_id, created_at"
    )
    .eq("conversation_id", conversationId)
    .eq("organization_id", actor.organizationId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  return [...(msgRows ?? [])].reverse();
}

export async function GET(request: Request) {
  try {
    const { actor, db } = await getProtectedRouteContext("ai:chat");
    const { searchParams } = new URL(request.url);
    const rawConversationId = searchParams.get("conversationId");

    let convQuery = db
      .from("conversations")
      .select(
        "id, organization_id, channel, user_id, telegram_contact_id, title, last_message_at, created_at, updated_at"
      )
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
      messages = await loadAuthorizedConversationMessages(
        db,
        actor,
        conversationId
      );
    }

    return NextResponse.json({
      conversations: conversations ?? [],
      messages,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("ai:chat");
    const { searchParams } = new URL(request.url);
    const rawConversationId = searchParams.get("conversationId");
    if (!rawConversationId) {
      return NextResponse.json(
        { error: "conversationId query parameter is required" },
        { status: 400 }
      );
    }

    const conversationId = uuidSchema.parse(rawConversationId);
    await assertAuthorizedConversation(adminDb, actor, conversationId);

    const { error: msgDelErr } = await adminDb
      .from("messages")
      .delete()
      .eq("conversation_id", conversationId)
      .eq("organization_id", actor.organizationId);

    if (msgDelErr) {
      throw new Error(msgDelErr.message);
    }

    await adminDb
      .from("conversations")
      .update({
        title: "Cleared conversation",
        last_message_at: new Date().toISOString(),
      })
      .eq("id", conversationId)
      .eq("organization_id", actor.organizationId);

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "assistant.conversation_cleared",
      entityType: "conversation",
      entityId: conversationId,
      status: "success",
    });

    return NextResponse.json({ ok: true, conversationId });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
