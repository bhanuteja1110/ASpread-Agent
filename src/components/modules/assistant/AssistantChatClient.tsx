"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowClockwise,
  BookOpenText,
  CaretDown,
  CaretRight,
  ChatText,
  Check,
  CheckCircle,
  Clock,
  Copy,
  Eraser,
  MagnifyingGlass,
  PaperPlaneRight,
  Plus,
  Robot,
  ShieldWarning,
  StopCircle,
  WarningCircle,
  Wrench,
} from "@phosphor-icons/react";
import { formatISTDateTime, nowUtcIso } from "@/lib/domain/dates";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { cn, formatLabel } from "@/lib/utils";
import type { Conversation, Message } from "@/lib/domain/types";
import {
  Badge,
  Button,
  Card,
  InlineAlert,
  Input,
  SkeletonBlock,
  SurfaceTile,
  Textarea,
} from "@/components/ui/primitives";
import { SlideOverDrawer, useToast } from "@/components/ui/overlays";

const SUGGESTION_GROUPS: ReadonlyArray<{
  label: string;
  items: readonly string[];
}> = [
  {
    label: "Tasks & Team",
    items: [
      "Create a task for Rahul to finish the homepage by Friday",
      "What is Rahul currently working on?",
      "Send a task reminder to Kiran",
    ],
  },
  {
    label: "Projects & Reports",
    items: [
      "Show overdue projects",
      "Prepare today's business report",
      "What services and packages does ASpread offer?",
    ],
  },
];

const EXECUTION_STAGES: readonly string[] = [
  "Understanding request",
  "Checking role permissions",
  "Querying workspace and knowledge",
  "Executing permitted studio tools",
  "Saving audit activity",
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
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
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
  const { notify } = useToast();
  const [conversations, setConversations] =
    useState<Conversation[]>(initialConversations);
  const [historySearch, setHistorySearch] = useState("");
  const debouncedHistorySearch = useDebouncedValue(historySearch, 150);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(initialActiveConversationId);
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [loadingThread, setLoadingThread] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>(
    {}
  );
  const [lastCitations, setLastCitations] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Smooth client-side text stream reveal for newest assistant reply
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [streamedChars, setStreamedChars] = useState<number>(0);

  const abortControllerRef = useRef<AbortController | null>(null);
  const streamTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const filteredConversations = useMemo(() => {
    const q = debouncedHistorySearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, debouncedHistorySearch]);

  // Progress stage animation while request is executing
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => {
      setStageIndex((prev) =>
        prev < EXECUTION_STAGES.length - 1 ? prev + 1 : prev
      );
    }, 650);
    return () => clearInterval(timer);
  }, [sending]);

  // Smoothly auto-resize composer height up to 168px
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [inputText]);

  // Auto-scroll only inside the chat message feed so sidebars stay fixed
  useEffect(() => {
    const el = threadScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, sending]);

  useEffect(() => {
    const el = threadScrollRef.current;
    if (!el || streamedChars === 0) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140) {
      el.scrollTop = el.scrollHeight;
    }
  }, [streamedChars]);

  useEffect(() => {
    return () => {
      if (streamTimerRef.current) clearInterval(streamTimerRef.current);
    };
  }, []);

  function stopStreamingEffect() {
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    setStreamingMsgId(null);
  }

  function startStreamingReveal(msgId: string, fullText: string) {
    stopStreamingEffect();
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || fullText.length <= 40) {
      return;
    }

    setStreamingMsgId(msgId);
    setStreamedChars(24);
    const step = Math.max(8, Math.ceil(fullText.length / 45));
    streamTimerRef.current = setInterval(() => {
      setStreamedChars((prev) => {
        if (prev + step >= fullText.length) {
          stopStreamingEffect();
          return fullText.length;
        }
        return prev + step;
      });
    }, 24);
  }

  async function copyMessageBody(id: string, body: string) {
    try {
      await navigator.clipboard.writeText(body);
      setCopiedId(id);
      notify({ tone: "success", title: "Response copied" });
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      notify({ tone: "error", title: "Could not access clipboard" });
    }
  }

  async function selectConversation(conversationId: string) {
    stopStreamingEffect();
    setError(null);
    setFailedPrompt(null);
    setConfirmClear(false);
    setMobileHistoryOpen(false);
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
    stopStreamingEffect();
    setActiveConversationId(null);
    setMessages([]);
    setError(null);
    setFailedPrompt(null);
    setConfirmClear(false);
    setLastCitations([]);
    setMobileHistoryOpen(false);
    setTimeout(() => composerRef.current?.focus(), 20);
  }

  function stopGeneration() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    stopStreamingEffect();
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
      notify({ tone: "success", title: "Conversation cleared" });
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
    stopStreamingEffect();
    setError(null);
    setFailedPrompt(null);
    setStageIndex(0);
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
      startStreamingReveal(assistantMsg.id, data.replyText);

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

  // Last user prompt to support one-click retry on assistant replies
  const lastUserPrompt = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m && (m.sender_type === "user" || m.sender_type === "telegram_user")) {
        return m.body;
      }
    }
    return null;
  }, [messages]);

  function renderHistoryList(bounded: boolean) {
    return (
      <div
        className={cn(
          "flex flex-col gap-3",
          bounded && "min-h-0 flex-1 overflow-hidden"
        )}
      >
        <div className="relative shrink-0">
          <MagnifyingGlass
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500"
          />
          <Input
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Search threads..."
            className="py-1.5 pl-8 text-xs"
          />
        </div>

        {filteredConversations.length === 0 ? (
          <p className="body-6 py-2 text-neutral-400">
            {conversations.length === 0
              ? "No saved chats yet. Start with a command."
              : "No threads match that filter."}
          </p>
        ) : (
          <div
            className={cn(
              "space-y-1.5 overflow-y-auto pr-1",
              bounded ? "min-h-0 flex-1" : "max-h-[65vh]"
            )}
          >
            {filteredConversations.map((conv) => {
              const active = conv.id === activeConversationId;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => void selectConversation(conv.id)}
                  className={cn(
                    "w-full rounded-xl border p-2.5 text-left transition-colors duration-200 cursor-pointer",
                    active
                      ? "border-blue-500/50 bg-blue-600/15 text-white"
                      : "border-[#313131] bg-[#272727] text-neutral-300 hover:border-[#404040] hover:text-white"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="body-5 truncate">{conv.title}</span>
                    <Badge tone={conv.channel === "telegram" ? "green" : "neutral"}>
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
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="heading-4 text-white">AI Operations Assistant</h1>
            <Badge tone="blue">{providerLabel}</Badge>
            <Badge tone="neutral">Text Chat and Telegram Only</Badge>
          </div>
          <p className="body-6 text-neutral-400">
            Execute permitted studio operations, query tasks or team workload,
            retrieve ASpread knowledge, dispatch Telegram alerts, and queue
            approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            className="lg:hidden"
            onClick={() => setMobileHistoryOpen(true)}
          >
            <Clock size={15} />
            History ({conversations.length})
          </Button>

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

      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-4">
        {/* Desktop Conversation History Sidebar (Fixed independently of chat scroll) */}
        <Card className="hidden min-h-0 flex-col gap-3 overflow-hidden lg:col-span-1 lg:flex">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <p className="title-4 text-white">Conversations</p>
            <span className="font-mono text-xs tabular-nums text-neutral-400">
              {conversations.length}
            </span>
          </div>
          {renderHistoryList(true)}
        </Card>

        {/* Main Chat Surface (Only the message list scrolls) */}
        <Card className="flex min-h-0 flex-col justify-between gap-4 overflow-hidden lg:col-span-3">
          <div
            ref={threadScrollRef}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1"
          >
            {loadingThread ? (
              <div className="space-y-3 py-2">
                <SkeletonBlock className="h-14 w-3/4" />
                <SkeletonBlock className="h-24 w-4/5" />
                <SkeletonBlock className="h-12 w-2/3" />
              </div>
            ) : messages.length === 0 ? (
              <div className="mx-auto max-w-2xl space-y-6 py-8">
                <div className="space-y-2 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-blue-500/40 bg-blue-600/15 text-blue-400">
                    <Robot size={24} />
                  </div>
                  <h2 className="title-1 text-white">
                    What can ASpread AI handle right now?
                  </h2>
                  <p className="body-6 text-neutral-400">
                    Every command checks your organization, role permissions,
                    approval rules, and studio knowledge base server side before
                    acting.
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {SUGGESTION_GROUPS.map((group) => (
                    <SurfaceTile key={group.label} className="space-y-2">
                      <p className="caption-3 text-neutral-300">
                        {group.label}
                      </p>
                      <div className="space-y-1.5">
                        {group.items.map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => void sendMessage(cmd)}
                            className="body-6 flex w-full items-center justify-between gap-2 rounded-lg border border-[#313131] bg-[#1F1F1F] px-3 py-2 text-left text-neutral-200 transition-colors duration-200 hover:border-blue-500/50 hover:text-white cursor-pointer"
                          >
                            <span>{cmd}</span>
                            <CaretRight
                              size={13}
                              className="shrink-0 text-neutral-500"
                            />
                          </button>
                        ))}
                      </div>
                    </SurfaceTile>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, msgIdx) => {
                const isUser =
                  msg.sender_type === "user" ||
                  msg.sender_type === "telegram_user";
                const results = Array.isArray(msg.tool_results)
                  ? (msg.tool_results as unknown as ChatToolResultView[])
                  : [];
                const isLastAssistant =
                  !isUser && msgIdx === messages.length - 1;
                const displayBody =
                  streamingMsgId === msg.id
                    ? msg.body.slice(0, streamedChars)
                    : msg.body;

                return (
                  <div
                    key={msg.id}
                    className={cn(
                      "animate-aspread-enter flex flex-col gap-2",
                      isUser ? "items-end" : "items-start"
                    )}
                  >
                    <div
                      className={cn(
                        "max-w-[90%] rounded-2xl border p-4 sm:max-w-[82%]",
                        isUser
                          ? "border-blue-500/40 bg-blue-600/15 text-white"
                          : "border-[#313131] bg-[#252525] text-neutral-100"
                      )}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <span className="caption-3 text-neutral-300">
                            {isUser
                              ? msg.sender_type === "telegram_user"
                                ? "Telegram User"
                                : "You"
                              : "ASpread AI"}
                          </span>
                          <span className="caption-5 text-neutral-500">
                            {formatISTDateTime(msg.created_at)}
                          </span>
                        </div>

                        {!isUser ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label="Copy assistant response"
                              onClick={() =>
                                void copyMessageBody(msg.id, msg.body)
                              }
                              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 caption-5 text-neutral-400 transition-colors duration-200 hover:bg-[#313131] hover:text-white cursor-pointer"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check size={12} className="text-emerald-400" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={12} />
                                  Copy
                                </>
                              )}
                            </button>
                            {isLastAssistant && lastUserPrompt && !sending ? (
                              <button
                                type="button"
                                aria-label="Retry response"
                                onClick={() =>
                                  void sendMessage(lastUserPrompt, true)
                                }
                                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 caption-5 text-neutral-400 transition-colors duration-200 hover:bg-[#313131] hover:text-white cursor-pointer"
                              >
                                <ArrowClockwise size={12} />
                                Retry
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      {/* Structured Tool Action Pipeline Results */}
                      {results.length > 0 ? (
                        <div className="mb-3 space-y-2 rounded-xl border border-[#313131] bg-[#1A1A1A] p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="caption-4 inline-flex items-center gap-1.5 text-neutral-300">
                              <Wrench size={13} className="text-blue-400" />
                              Verified Action Sequence ({results.length})
                            </span>
                          </div>
                          {results.map((tool, idx) => {
                            const toolKey = `${msg.id}-${tool.toolName}-${idx}`;
                            const isExpanded = Boolean(expandedTools[toolKey]);
                            return (
                              <div
                                key={toolKey}
                                className="rounded-lg border border-[#313131] bg-[#232323] px-2.5 py-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    onClick={() =>
                                      setExpandedTools((prev) => ({
                                        ...prev,
                                        [toolKey]: !prev[toolKey],
                                      }))
                                    }
                                    className="flex items-center gap-1.5 text-left cursor-pointer"
                                  >
                                    {isExpanded ? (
                                      <CaretDown
                                        size={12}
                                        className="text-neutral-400"
                                      />
                                    ) : (
                                      <CaretRight
                                        size={12}
                                        className="text-neutral-400"
                                      />
                                    )}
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
                                  <p className="caption-5 mt-1.5 border-t border-[#313131] pt-1.5 text-neutral-300">
                                    {tool.message}
                                  </p>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}

                      <FormattedMessageBody body={displayBody} />
                    </div>
                  </div>
                );
              })
            )}

            {/* Structured Multi-Step In-Flight Progress Indicator */}
            {sending ? (
              <div className="animate-aspread-scale space-y-3 rounded-2xl border border-blue-500/30 bg-[#222222] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ChatText size={16} className="text-blue-400 animate-pulse" />
                    <span className="title-4 text-white">
                      Executing Studio Workflow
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

                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-5">
                  {EXECUTION_STAGES.map((stage, idx) => {
                    const done = idx < stageIndex;
                    const active = idx === stageIndex;
                    return (
                      <div
                        key={stage}
                        className={cn(
                          "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 caption-5 transition-colors duration-300",
                          done
                            ? "border-emerald-800/60 bg-emerald-950/30 text-emerald-300"
                            : active
                              ? "border-blue-500/50 bg-blue-600/15 text-white"
                              : "border-[#313131] bg-[#181818] text-neutral-500"
                        )}
                      >
                        {done ? (
                          <CheckCircle size={13} className="shrink-0" />
                        ) : (
                          <Clock size={13} className="shrink-0" />
                        )}
                        <span className="truncate">{stage}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

          </div>

          <div className="shrink-0 space-y-3">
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
              <InlineAlert
                tone="error"
                message={error}
                action={
                  failedPrompt ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void sendMessage(failedPrompt, true)}
                    >
                      <ArrowClockwise size={14} />
                      Retry
                    </Button>
                  ) : null
                }
              />
            ) : null}

            <form
              onSubmit={handleSubmit}
              className="space-y-2 border-t border-[#313131] pt-3"
            >
              <Textarea
                ref={composerRef}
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
                className="resize-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="caption-5 text-neutral-500">
                    Enter to send · Shift+Enter for new line
                  </span>
                  {inputText.length > 2500 ? (
                    <span
                      className={cn(
                        "caption-5 font-mono tabular-nums",
                        inputText.length > 3800
                          ? "text-amber-400"
                          : "text-neutral-400"
                      )}
                    >
                      {inputText.length}/4000
                    </span>
                  ) : null}
                </div>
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
          </div>
        </Card>
      </div>

      {/* Mobile Conversation History Drawer */}
      <SlideOverDrawer
        open={mobileHistoryOpen}
        onClose={() => setMobileHistoryOpen(false)}
        title="Conversation History"
        subtitle="Select a saved thread or start a new chat"
      >
        {renderHistoryList(false)}
      </SlideOverDrawer>
    </div>
  );
}
