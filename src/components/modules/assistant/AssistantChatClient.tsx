"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowClockwise,
  BookOpenText,
  ChatText,
  CheckCircle,
  Clock,
  Eraser,
  PaperPlaneRight,
  Plus,
  ShieldWarning,
  StopCircle,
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
  "What services and packages does ASpread offer?",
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

function renderInlineFormatted(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[#181818] px-1.5 py-0.5 font-mono text-xs text-blue-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedMessageBody({ body }: { body: string }) {
  const lines = body.split(/\r?\n/);
  return (
    <div className="body-6 space-y-1.5">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
              <span>{renderInlineFormatted(trimmed.slice(2))}</span>
            </div>
          );
        }
        if (trimmed.startsWith("### ") || trimmed.startsWith("## ")) {
          const clean = trimmed.replace(/^#{2,3}\s+/, "");
          return (
            <p key={idx} className="title-4 pt-1 text-white">
              {clean}
            </p>
          );
        }
        return <p key={idx}>{renderInlineFormatted(line)}</p>;
      })}
    </div>
  );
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
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>(
    {}
  );
  const [lastCitations, setLastCitations] = useState<string[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);

  async function selectConversation(conversationId: string) {
    setError(null);
    setFailedPrompt(null);
    setConfirmClear(false);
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
    abortControllerRef.current?.abort();
    setActiveConversationId(null);
    setMessages([]);
    setError(null);
    setFailedPrompt(null);
    setConfirmClear(false);
    setLastCitations([]);
  }

  function stopGeneration() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setSending(false);
    setError("Response generation was stopped before completion.");
  }

  async function clearActiveConversation() {
    if (!activeConversationId) {
      startNewChat();
      return;
    }
    setClearing(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/assistant/conversations?conversationId=${activeConversationId}`,
        { method: "DELETE" }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not clear conversation.");
        return;
      }
      setMessages([]);
      setConfirmClear(false);
      setLastCitations([]);
      const convRes = await fetch("/api/assistant/conversations");
      if (convRes.ok) {
        const convJson = (await convRes.json()) as {
          conversations?: Conversation[];
        };
        if (convJson.conversations) setConversations(convJson.conversations);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear thread.");
    } finally {
      setClearing(false);
    }
  }

  async function sendMessage(text: string, isRetry = false) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setError(null);
    setFailedPrompt(null);
    setSending(true);

    if (!isRetry) {
      const optimisticUserMsg = createOptimisticMessage({
        conversationId: activeConversationId ?? "",
        senderType: "user",
        body: trimmed,
      });
      setMessages((prev) => [...prev, optimisticUserMsg]);
      setInputText("");
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: activeConversationId ?? undefined,
          message: trimmed,
        }),
      });
      const data = (await res.json()) as {
        conversationId?: string;
        replyText?: string;
        toolResults?: ChatToolResultView[];
        knowledgeCitations?: string[];
        error?: string;
      };

      if (!res.ok || !data.replyText) {
        setFailedPrompt(trimmed);
        setError(data.error ?? "Assistant request failed.");
        return;
      }

      if (!activeConversationId && data.conversationId) {
        setActiveConversationId(data.conversationId);
      }

      setLastCitations(data.knowledgeCitations ?? []);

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
      if (err instanceof Error && err.name === "AbortError") {
        setFailedPrompt(trimmed);
        return;
      }
      setFailedPrompt(trimmed);
      setError(
        err instanceof Error ? err.message : "Failed to reach assistant API."
      );
    } finally {
      abortControllerRef.current = null;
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
            Execute permitted studio operations, query tasks or team workload,
            retrieve ASpread knowledge, dispatch WhatsApp alerts, and queue
            approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeConversationId && messages.length > 0 ? (
            confirmClear ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  disabled={clearing}
                  onClick={() => void clearActiveConversation()}
                >
                  {clearing ? "Clearing..." : "Confirm Clear"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClear(false)}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirmClear(true)}
              >
                <Eraser size={15} />
                Clear Thread
              </Button>
            )
          ) : null}

          <Button variant="primary" size="sm" onClick={startNewChat}>
            <Plus size={15} />
            New Chat
          </Button>
        </div>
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
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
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
                      <Badge
                        tone={conv.channel === "whatsapp" ? "green" : "neutral"}
                      >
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
                  approval gates, and ASpread knowledge base independently on
                  the server.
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
                      className={`max-w-[85%] rounded-2xl border p-3.5 ${
                        isUser
                          ? "border-blue-500/40 bg-blue-600/15 text-white"
                          : "border-[#313131] bg-[#272727] text-neutral-100"
                      }`}
                    >
                      <div className="mb-1.5 flex items-center gap-2">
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

                      <FormattedMessageBody body={msg.body} />

                      {results.length > 0 ? (
                        <div className="mt-3 space-y-2 border-t border-[#313131] pt-2">
                          {results.map((tool, idx) => {
                            const toolKey = `${msg.id}-${tool.toolName}-${idx}`;
                            const isExpanded = Boolean(expandedTools[toolKey]);
                            return (
                              <SurfaceTile
                                key={toolKey}
                                className="space-y-1.5 bg-[#1F1F1F] px-2.5 py-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedTools((prev) => ({
                                        ...prev,
                                        [toolKey]: !prev[toolKey],
                                      }))
                                    }
                                    className="flex items-center gap-2 text-left cursor-pointer"
                                  >
                                    <Wrench
                                      size={14}
                                      className="text-blue-400"
                                    />
                                    <span className="font-mono text-xs text-white">
                                      {tool.toolName}
                                    </span>
                                  </button>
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
                                </div>
                                {isExpanded ? (
                                  <p className="caption-5 text-neutral-400">
                                    {tool.message}
                                  </p>
                                ) : null}
                              </SurfaceTile>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}

            {sending ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#313131] bg-[#272727] p-3">
                <div className="flex items-center gap-2">
                  <Clock size={16} className="text-blue-400 animate-pulse" />
                  <span className="body-6 text-neutral-300">
                    Verifying permissions and executing studio tools...
                  </span>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={stopGeneration}
                >
                  <StopCircle size={15} />
                  Stop
                </Button>
              </div>
            ) : null}
          </div>

          {lastCitations.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#313131] pt-2">
              <span className="caption-5 inline-flex items-center gap-1 text-neutral-400">
                <BookOpenText size={13} className="text-blue-400" />
                Knowledge Sources:
              </span>
              {lastCitations.map((doc) => (
                <Badge key={doc} tone="blue">
                  {doc}
                </Badge>
              ))}
            </div>
          ) : null}

          {error ? (
            <div className="space-y-2">
              <InlineAlert tone="error" message={error} />
              {failedPrompt ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void sendMessage(failedPrompt, true)}
                >
                  <ArrowClockwise size={14} />
                  Retry Failed Message
                </Button>
              ) : null}
            </div>
          ) : null}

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
