"use client";

import { useState, type FormEvent } from "react";
import {
  ChatText,
  CheckCircle,
  Clock,
  PaperPlaneRight,
  Plus,
  ShieldWarning,
  WarningCircle,
  Wrench,
} from "@phosphor-icons/react";
import { formatISTDateTime, nowUtcIso } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type { Conversation, Message } from "@/lib/domain/types";
import {
  Badge,
  Button,
  Card,
  InlineAlert,
  SkeletonBlock,
  SurfaceTile,
  Textarea,
} from "@/components/ui/primitives";

const SAMPLE_COMMANDS = [
  "Create a task for Rahul to finish the homepage by Friday",
  "Show overdue projects",
  "What is Rahul currently working on?",
  "Send a task reminder to Kiran",
  "Prepare today's business report",
];

interface ChatToolResultView {
  toolName: string;
  ok: boolean;
  status: string;
  message: string;
}

let clientMessageSeq = 0;

function createOptimisticMessage(params: {
  conversationId: string;
  senderType: "user" | "assistant";
  body: string;
  toolResults?: Record<string, unknown>[] | null;
}): Message {
  clientMessageSeq += 1;
  return {
    id: `local-${params.senderType}-${clientMessageSeq}`,
    organization_id: "",
    conversation_id: params.conversationId,
    sender_type: params.senderType,
    sender_user_id: null,
    body: params.body,
    tool_calls: null,
    tool_results: params.toolResults ?? null,
    external_message_id: null,
    created_at: nowUtcIso(),
  };
}

export function AssistantChatClient({
  initialConversations,
  initialMessages,
  initialActiveConversationId,
  providerLabel,
}: {
  initialConversations: Conversation[];
  initialMessages: Message[];
  initialActiveConversationId: string | null;
  providerLabel: string;
}) {
  const [conversations, setConversations] =
    useState<Conversation[]>(initialConversations);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(initialActiveConversationId);
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function selectConversation(conversationId: string) {
    setError(null);
    setLoadingThread(true);
    setActiveConversationId(conversationId);
    try {
      const res = await fetch(
        `/api/assistant/conversations?conversationId=${conversationId}`
      );
      const data = (await res.json()) as {
        messages?: Message[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Failed to load conversation history.");
        return;
      }
      setMessages(data.messages ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setLoadingThread(false);
    }
  }

  function startNewChat() {
    setActiveConversationId(null);
    setMessages([]);
    setError(null);
  }

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setError(null);
    setSending(true);

    const optimisticUserMsg = createOptimisticMessage({
      conversationId: activeConversationId ?? "",
      senderType: "user",
      body: trimmed,
    });
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setInputText("");

    try {
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: activeConversationId ?? undefined,
          message: trimmed,
        }),
      });
      const data = (await res.json()) as {
        conversationId?: string;
        replyText?: string;
        toolResults?: ChatToolResultView[];
        error?: string;
      };

      if (!res.ok || !data.replyText) {
        setError(data.error ?? "Assistant request failed.");
        return;
      }

      if (!activeConversationId && data.conversationId) {
        setActiveConversationId(data.conversationId);
      }

      const assistantMsg = createOptimisticMessage({
        conversationId: data.conversationId ?? activeConversationId ?? "",
        senderType: "assistant",
        body: data.replyText,
        toolResults: (data.toolResults ?? []) as unknown as Record<
          string,
          unknown
        >[],
      });
      setMessages((prev) => [...prev, assistantMsg]);

      // Refresh conversation sidebar cleanly
      const convRes = await fetch("/api/assistant/conversations");
      if (convRes.ok) {
        const convJson = (await convRes.json()) as {
          conversations?: Conversation[];
        };
        if (convJson.conversations) {
          setConversations(convJson.conversations);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to reach assistant API."
      );
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void sendMessage(inputText);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="heading-4 text-white">AI Operations Assistant</h1>
            <Badge tone="blue">{providerLabel}</Badge>
            <Badge tone="neutral">Text Chat Only</Badge>
          </div>
          <p className="body-6 text-neutral-400">
            Execute permitted studio operations, query tasks or team status,
            dispatch WhatsApp reminders, and queue approvals.
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={startNewChat}>
          <Plus size={15} />
          New Chat
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-4">
        {/* Conversation History */}
        <Card className="space-y-3 lg:col-span-1">
          <p className="title-4 text-white">Conversation History</p>
          {conversations.length === 0 ? (
            <p className="body-6 text-neutral-400">
              No saved chats yet. Start with a command on the right.
            </p>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto">
              {conversations.map((conv) => {
                const active = conv.id === activeConversationId;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => void selectConversation(conv.id)}
                    className={`w-full rounded-xl border p-2.5 text-left transition-colors duration-300 cursor-pointer ${
                      active
                        ? "border-blue-500/50 bg-blue-600/15 text-white"
                        : "border-[#313131] bg-[#272727] text-neutral-300 hover:text-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="body-5 truncate">{conv.title}</span>
                      <Badge tone={conv.channel === "whatsapp" ? "green" : "neutral"}>
                        {formatLabel(conv.channel)}
                      </Badge>
                    </div>
                    <p className="caption-5 mt-1 text-neutral-400">
                      {formatISTDateTime(conv.last_message_at)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        {/* Chat Thread */}
        <Card className="flex min-h-[560px] flex-col justify-between space-y-4 lg:col-span-3">
          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            {loadingThread ? (
              <div className="space-y-3">
                <SkeletonBlock className="h-14 w-3/4" />
                <SkeletonBlock className="h-20 w-4/5" />
              </div>
            ) : messages.length === 0 ? (
              <div className="space-y-4 py-6">
                <div className="flex items-center gap-2 text-blue-400">
                  <ChatText size={20} />
                  <h2 className="title-3 text-white">
                    Operational Text Commands
                  </h2>
                </div>
                <p className="body-6 text-neutral-400">
                  Every command verifies your organization, role permissions,
                  and approval gates independently on the server.
                </p>
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_COMMANDS.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => void sendMessage(cmd)}
                      className="caption-4 rounded-lg border border-[#313131] bg-[#272727] px-3 py-1.5 text-neutral-200 transition-colors duration-300 hover:border-blue-500/50 hover:text-white cursor-pointer"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser =
                  msg.sender_type === "user" ||
                  msg.sender_type === "whatsapp_user";
                const results = Array.isArray(msg.tool_results)
                  ? (msg.tool_results as unknown as ChatToolResultView[])
                  : [];

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-2 ${
                      isUser ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl border p-3 ${
                        isUser
                          ? "border-blue-500/40 bg-blue-600/15 text-white"
                          : "border-[#313131] bg-[#272727] text-neutral-100"
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <span className="caption-3 text-neutral-300">
                          {isUser
                            ? msg.sender_type === "whatsapp_user"
                              ? "WhatsApp User"
                              : "You"
                            : "ASpread AI"}
                        </span>
                        <span className="caption-5 text-neutral-500">
                          {formatISTDateTime(msg.created_at)}
                        </span>
                      </div>
                      <p className="body-6 whitespace-pre-wrap">{msg.body}</p>

                      {results.length > 0 ? (
                        <div className="mt-3 space-y-2 border-t border-[#313131] pt-2">
                          {results.map((tool, idx) => (
                            <SurfaceTile
                              key={`${tool.toolName}-${idx}`}
                              className="flex flex-wrap items-center justify-between gap-2 bg-[#1F1F1F] px-2.5 py-1.5"
                            >
                              <div className="flex items-center gap-2">
                                <Wrench size={14} className="text-blue-400" />
                                <span className="font-mono text-xs text-white">
                                  {tool.toolName}
                                </span>
                              </div>
                              <Badge
                                tone={
                                  tool.status === "success"
                                    ? "green"
                                    : tool.status === "pending_approval"
                                      ? "amber"
                                      : tool.status === "clarification"
                                        ? "blue"
                                        : "red"
                                }
                              >
                                {tool.status === "success" ? (
                                  <CheckCircle size={12} />
                                ) : tool.status === "pending_approval" ? (
                                  <ShieldWarning size={12} />
                                ) : (
                                  <WarningCircle size={12} />
                                )}
                                {formatLabel(tool.status)}
                              </Badge>
                            </SurfaceTile>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}

            {sending ? (
              <div className="flex items-center gap-2 rounded-xl border border-[#313131] bg-[#272727] p-3">
                <Clock size={16} className="text-blue-400 animate-pulse" />
                <span className="body-6 text-neutral-300">
                  Verifying permissions and executing studio tools...
                </span>
              </div>
            ) : null}
          </div>

          {error ? <InlineAlert tone="error" message={error} /> : null}

          <form onSubmit={handleSubmit} className="space-y-2 pt-2">
            <Textarea
              rows={2}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(inputText);
                }
              }}
              placeholder="Type an operations command (text only)..."
              disabled={sending}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="caption-5 text-neutral-500">
                Press Enter to send · Shift+Enter for new line
              </span>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={sending || !inputText.trim()}
              >
                <PaperPlaneRight size={15} />
                {sending ? "Running..." : "Send Message"}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
