import { requireAuthenticatedActor } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { getIntegrationHealth } from "@/lib/env";
import type { Conversation, Message } from "@/lib/domain/types";
import { AssistantChatClient } from "@/components/modules/assistant/AssistantChatClient";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const actor = await requireAuthenticatedActor("ai:chat");
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  let convQuery = db
    .from("conversations")
    .select("*")
    .eq("organization_id", actor.organizationId)
    .order("last_message_at", { ascending: false })
    .limit(20);

  if (actor.role !== "owner" && actor.role !== "admin") {
    convQuery = convQuery.eq("user_id", actor.userId);
  }

  const { data: convData } = await convQuery;
  const conversations = (convData ?? []) as Conversation[];
  const activeId = conversations[0]?.id ?? null;

  let messages: Message[] = [];
  if (activeId) {
    const { data: msgData } = await db
      .from("messages")
      .select("*")
      .eq("conversation_id", activeId)
      .eq("organization_id", actor.organizationId)
      .order("created_at", { ascending: true });
    messages = (msgData ?? []) as Message[];
  }

  const health = getIntegrationHealth();
  const providerLabel = health.aiProviderConfigured
    ? `${health.aiProvider} (${health.aiModel})`
    : "Deterministic Tool Planner (Mock LLM)";

  return (
    <AssistantChatClient
      initialConversations={conversations}
      initialMessages={messages}
      initialActiveConversationId={activeId}
      providerLabel={providerLabel}
    />
  );
}
