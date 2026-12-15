"use client";

import {
  memo,
  useCallback,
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
} from "@phosphor-icons/react";
import { formatISTDateTime, nowUtcIso } from "@/lib/domain/dates";
import { safeFetchJson } from "@/lib/http/client";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { cn, formatActionName, formatLabel } from "@/lib/utils";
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
    label: "Tasks and Team",
    items: [
      "Create a task for Rahul to finish the homepage by Friday",
      "What is Rahul currently working on?",
      "Send a task reminder to Kiran",
    ],
  },
  {
    label: "Projects and Reports",
    items: [
      "Show overdue projects",
      "Prepare today's business report",
      "What services and packages does ASpread offer?",
    ],
  },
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

function formatCitationName(docId: string): string {
  const stem = docId.replace(/^knowledge\//, "").replace(/\.md$/i, "");
  return stem
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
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
    <div className="body-6 space-y-1.5 text-pretty">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (
          trimmed.startsWith("- ") ||
          trimmed.startsWith("* ") ||
          trimmed.startsWith("• ")
        ) {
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

interface ChatMessageItemProps {
  msg: Message;
  displayBody: string;
  isCopied: boolean;
  canRetry: boolean;
  onCopy: (id: string, body: string) => void;
  onRetry: () => void;
}

const ChatMessageItem = memo(function ChatMessageItem({
  msg,
  displayBody,
  isCopied,
  canRetry,
  onCopy,
  onRetry,
}: ChatMessageItemProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const isUser =
    msg.sender_type === "user" || msg.sender_type === "telegram_user";
  const results = Array.isArray(msg.tool_results)
    ? (msg.tool_results as unknown as ChatToolResultView[])
    : [];

  const hasPendingApproval = results.some(
    (r) => r.status === "pending_approval"
  );
  const hasIssue = results.some(
    (r) => !r.ok && r.status !== "clarification" && r.status !== "pending_approval"
  );

  return (
    <div
      className={cn(
        "animate-aspread-enter flex flex-col gap-1.5",
        isUser ? "items-end" : "items-start"
      )}
    >
      <div
        className={cn(
          "max-w-[92%] rounded-2xl border p-4 sm:max-w-[82%]",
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
                  ? "Telegram"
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
                aria-label="Copy response"
                onClick={() => onCopy(msg.id, msg.body)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 caption-5 text-neutral-400 transition-colors duration-200 hover:bg-[#313131] hover:text-white cursor-pointer"
              >
                {isCopied ? (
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
              {canRetry ? (
                <button
                  type="button"
                  aria-label="Retry response"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 caption-5 text-neutral-400 transition-colors duration-200 hover:bg-[#313131] hover:text-white cursor-pointer"
                >
                  <ArrowClockwise size={12} />
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <FormattedMessageBody body={displayBody} />

        {/* Technical action details stay collapsed unless explicitly expanded */}
        {!isUser && results.length > 0 ? (
          <div className="mt-3 border-t border-[#313131]/80 pt-2">
            <button
              type="button"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="caption-5 inline-flex items-center gap-1.5 text-neutral-400 transition-colors duration-200 hover:text-neutral-200 cursor-pointer"
            >
              {detailsOpen ? (
                <CaretDown size={12} />
              ) : (
                <CaretRight size={12} />
              )}
              {hasPendingApproval ? (
                <span className="text-amber-300">
                  Approval requested ({results.length})
                </span>
              ) : hasIssue ? (
                <span className="text-red-300">
                  Action issue ({results.length})
                </span>
              ) : (
                <span>
                  {results.length === 1
                    ? "1 action completed"
                    : `${results.length} actions completed`}
                </span>
              )}
            </button>

            {detailsOpen ? (
              <div className="mt-2 space-y-1.5">
                {results.map((tool, idx) => (
                  <div
                    key={`${msg.id}-${tool.toolName}-${idx}`}
                    className="flex flex-col gap-1 rounded-lg border border-[#313131] bg-[#1A1A1A] px-2.5 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="caption-4 text-white">
                        {formatActionName(`tool.${tool.toolName}`)}
                      </span>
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
                    <p className="caption-5 text-neutral-400">{tool.message}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
});

export function AssistantChatClient({
  initialConversations,
  initialMessages,
  initialActiveConversationId,
}: {
  initialConversations: Conversation[];
  initialMessages: Message[];
  initialActiveConversationId: string | null;
}) {
  const { notify } = useToast();
  const [conversations, setConversations] = useState(initialConversations);
  const [historySearch, setHistorySearch] = useState("");
  const debouncedHistorySearch = useDebouncedValue(historySearch, 160);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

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
  const [failedLoadId, setFailedLoadId] = useState<string | null>(null);
  const [lastCitations, setLastCitations] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Live SSE streaming status and fallback character reveal
  const [streamStage, setStreamStage] = useState<string>("Thinking...");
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

  // Smoothly auto-resize composer height up to 168px
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [inputText]);

  // Scroll only the message feed when messages are appended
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
      abortControllerRef.current?.abort();
    };
  }, []);

  const stopStreamingEffect = useCallback(() => {
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    setStreamingMsgId(null);
  }, []);

  const startStreamingReveal = useCallback(
    (msgId: string, fullText: string) => {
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
    },
    [stopStreamingEffect]
  );

  const copyMessageBody = useCallback(
    async (id: string, body: string) => {
      try {
        await navigator.clipboard.writeText(body);
        setCopiedId(id);
        notify({ tone: "success", title: "Copied to clipboard" });
        setTimeout(() => setCopiedId(null), 1800);
      } catch {
        notify({ tone: "error", title: "Could not copy text" });
      }
    },
    [notify]
  );

  async function selectConversation(conversationId: string) {
    if (loadingThread) return;
    stopStreamingEffect();
    setError(null);
    setFailedPrompt(null);
    setFailedLoadId(null);
    setConfirmClear(false);
    setMobileHistoryOpen(false);
    setLoadingThread(true);

    const prevId = activeConversationId;
    setActiveConversationId(conversationId);

    const result = await safeFetchJson<{ messages?: Message[] }>(
      `/api/assistant/conversations?conversationId=${encodeURIComponent(conversationId)}`
    );

    setLoadingThread(false);
    if (!result.ok) {
      setActiveConversationId(prevId);
      setFailedLoadId(conversationId);
      setError(result.error ?? "Unable to load conversation.");
      return;
    }

    setMessages(result.data?.messages ?? []);
  }

  function startNewChat() {
    abortControllerRef.current?.abort();
    stopStreamingEffect();
    setSending(false);
    setActiveConversationId(null);
    setMessages([]);
    setError(null);
    setFailedPrompt(null);
    setFailedLoadId(null);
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
    setError("Response stopped.");
  }

  async function clearActiveConversation() {
    if (!activeConversationId) {
      startNewChat();
      return;
    }
    setClearing(true);
    setError(null);

    const result = await safeFetchJson(
      `/api/assistant/conversations?conversationId=${encodeURIComponent(activeConversationId)}`,
      { method: "DELETE" }
    );

    setClearing(false);
    if (!result.ok) {
      setError(result.error ?? "Could not clear conversation.");
      return;
    }

    setMessages([]);
    setConfirmClear(false);
    setLastCitations([]);
    notify({ tone: "success", title: "Conversation cleared" });

    const convResult = await safeFetchJson<{ conversations?: Conversation[] }>(
      "/api/assistant/conversations"
    );
    if (convResult.ok && convResult.data?.conversations) {
      setConversations(convResult.data.conversations);
    }
  }

  const sendMessage = useCallback(
    async (text: string, isRetry = false) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;
      stopStreamingEffect();
      setError(null);
      setFailedPrompt(null);
      setFailedLoadId(null);
      setConfirmClear(false);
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
      setStreamStage("Understanding request...");

      const upsertConversationSummary = (
        convMeta: Conversation | undefined,
        convId: string
      ) => {
        const entry: Conversation = convMeta ?? {
          id: convId,
          organization_id: "",
          channel: "web",
          user_id: null,
          telegram_contact_id: null,
          title: trimmed.slice(0, 64),
          last_message_at: nowUtcIso(),
          created_at: nowUtcIso(),
          updated_at: nowUtcIso(),
        };
        setConversations((prev) => {
          const rest = prev.filter((c) => c.id !== entry.id);
          return [entry, ...rest];
        });
      };

      const draftId = `stream-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      let draftInserted = false;
      let accumulatedText = "";
      let streamedTools: Record<string, unknown>[] = [];
      const activeConvIdForDraft = activeConversationId ?? "";

      const updateDraftBubble = (
        nextText: string,
        nextTools: Record<string, unknown>[],
        convId: string
      ) => {
        setMessages((prev) => {
          const existingIdx = prev.findIndex((m) => m.id === draftId);
          if (existingIdx === -1) {
            draftInserted = true;
            return [
              ...prev,
              {
                id: draftId,
                organization_id: "",
                conversation_id: convId,
                sender_type: "assistant",
                sender_user_id: null,
                body: nextText,
                tool_calls: [],
                tool_results: nextTools,
                external_message_id: null,
                created_at: nowUtcIso(),
              },
            ];
          }
          const copy = [...prev];
          const existing = copy[existingIdx]!;
          copy[existingIdx] = {
            ...existing,
            conversation_id: convId || existing.conversation_id,
            body: nextText,
            tool_results: nextTools,
          };
          return copy;
        });
      };

      try {
        const response = await fetch("/api/assistant/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          signal: controller.signal,
          body: JSON.stringify({
            conversationId: activeConversationId ?? undefined,
            message: trimmed,
            stream: true,
          }),
        });

        const contentType = response.headers.get("content-type") ?? "";
        if (!response.ok) {
          let errMsg = `Request failed (${response.status})`;
          try {
            const errJson = (await response.json()) as { error?: string };
            if (errJson?.error) errMsg = errJson.error;
          } catch {
            // keep status fallback
          }
          setFailedPrompt(trimmed);
          setError(errMsg);
          return;
        }

        if (contentType.includes("text/event-stream") && response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let finished = false;

          const applyDonePayload = (data: {
            conversationId?: string;
            conversation?: Conversation;
            replyText?: string;
            toolResults?: ChatToolResultView[];
            knowledgeCitations?: string[];
          }) => {
            finished = true;
            const resolvedConvId =
              data.conversationId ?? activeConversationId ?? "";
            if (!activeConversationId && resolvedConvId) {
              setActiveConversationId(resolvedConvId);
            }
            if (resolvedConvId) {
              upsertConversationSummary(data.conversation, resolvedConvId);
            }
            setLastCitations(data.knowledgeCitations ?? []);

            const finalText = data.replyText ?? accumulatedText;
            const finalTools = (data.toolResults ??
              streamedTools) as unknown as Record<string, unknown>[];

            if (draftInserted) {
              updateDraftBubble(finalText, finalTools, resolvedConvId);
            } else {
              const assistantMsg = createOptimisticMessage({
                conversationId: resolvedConvId,
                senderType: "assistant",
                body: finalText,
                toolResults: finalTools,
              });
              setMessages((prev) => [...prev, assistantMsg]);
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";

            for (const frame of frames) {
              const lines = frame
                .split("\n")
                .filter((line) => line.startsWith("data:"))
                .map((line) => line.slice(5).trim());
              if (lines.length === 0) continue;

              let evt: Record<string, unknown>;
              try {
                evt = JSON.parse(lines.join("\n")) as Record<string, unknown>;
              } catch {
                continue;
              }

              const evtType = evt.type as string | undefined;
              if (evtType === "status" && typeof evt.stage === "string") {
                setStreamStage(`${evt.stage}...`);
              } else if (evtType === "reset") {
                accumulatedText = "";
                if (draftInserted) {
                  updateDraftBubble("", streamedTools, activeConvIdForDraft);
                }
              } else if (evtType === "tools" && Array.isArray(evt.toolResults)) {
                streamedTools = evt.toolResults as Record<string, unknown>[];
                if (draftInserted) {
                  updateDraftBubble(
                    accumulatedText,
                    streamedTools,
                    activeConvIdForDraft
                  );
                }
              } else if (evtType === "token" && typeof evt.delta === "string") {
                accumulatedText += evt.delta;
                updateDraftBubble(
                  accumulatedText,
                  streamedTools,
                  activeConvIdForDraft
                );
              } else if (evtType === "done") {
                applyDonePayload(
                  evt as {
                    conversationId?: string;
                    conversation?: Conversation;
                    replyText?: string;
                    toolResults?: ChatToolResultView[];
                    knowledgeCitations?: string[];
                  }
                );
              } else if (evtType === "error") {
                finished = true;
                if (draftInserted && !accumulatedText) {
                  setMessages((prev) => prev.filter((m) => m.id !== draftId));
                }
                setFailedPrompt(trimmed);
                setError(
                  typeof evt.error === "string"
                    ? evt.error
                    : "Assistant request failed. Please try again."
                );
              }
            }
          }

          if (!finished && !accumulatedText) {
            setFailedPrompt(trimmed);
            setError("Assistant stream closed unexpectedly. Please retry.");
          }
          return;
        }

        // Standard JSON response fallback
        const data = (await response.json()) as {
          conversationId?: string;
          conversation?: Conversation;
          replyText?: string;
          toolResults?: ChatToolResultView[];
          knowledgeCitations?: string[];
          error?: string;
        };

        if (!data?.replyText) {
          setFailedPrompt(trimmed);
          setError(data?.error ?? "Assistant request failed. Please try again.");
          return;
        }

        const resolvedConvId =
          data.conversationId ?? activeConversationId ?? "";
        if (!activeConversationId && resolvedConvId) {
          setActiveConversationId(resolvedConvId);
        }
        if (resolvedConvId) {
          upsertConversationSummary(data.conversation, resolvedConvId);
        }

        setLastCitations(data.knowledgeCitations ?? []);

        const assistantMsg = createOptimisticMessage({
          conversationId: resolvedConvId,
          senderType: "assistant",
          body: data.replyText,
          toolResults: (data.toolResults ?? []) as unknown as Record<
            string,
            unknown
          >[],
        });
        setMessages((prev) => [...prev, assistantMsg]);
        startStreamingReveal(assistantMsg.id, data.replyText);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          if (draftInserted && !accumulatedText) {
            setMessages((prev) => prev.filter((m) => m.id !== draftId));
          }
          setFailedPrompt(trimmed);
          return;
        }
        setFailedPrompt(trimmed);
        setError("Network connection interrupted. Please retry.");
      } finally {
        abortControllerRef.current = null;
        setSending(false);
      }
    },
    [activeConversationId, sending, startStreamingReveal, stopStreamingEffect]
  );

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void sendMessage(inputText);
  }

  const lastUserPrompt = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (
        m &&
        (m.sender_type === "user" || m.sender_type === "telegram_user")
      ) {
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
            placeholder="Search conversations..."
            className="py-1.5 pl-8 text-xs"
          />
        </div>

        {filteredConversations.length === 0 ? (
          <p className="body-6 py-2 text-neutral-400">
            {conversations.length === 0
              ? "No saved conversations yet."
              : "No conversations match your filter."}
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
                    {conv.channel === "telegram" ? (
                      <Badge tone="green">Telegram</Badge>
                    ) : null}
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
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <h1 className="heading-4 text-white">Assistant</h1>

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
                  disabled={clearing}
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
                Clear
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
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-blue-500/40 bg-blue-600/15 text-blue-400">
                    <Robot size={22} />
                  </div>
                  <h2 className="title-1 text-white">What can I help with?</h2>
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
                const isLastAssistant =
                  !isUser && msgIdx === messages.length - 1;
                const displayBody =
                  streamingMsgId === msg.id
                    ? msg.body.slice(0, streamedChars)
                    : msg.body;

                return (
                  <ChatMessageItem
                    key={msg.id}
                    msg={msg}
                    displayBody={displayBody}
                    isCopied={copiedId === msg.id}
                    canRetry={Boolean(isLastAssistant && lastUserPrompt && !sending)}
                    onCopy={(id, body) => void copyMessageBody(id, body)}
                    onRetry={() => {
                      if (lastUserPrompt) void sendMessage(lastUserPrompt, true);
                    }}
                  />
                );
              })
            )}

            {sending ? (
              <div className="animate-aspread-scale flex items-center justify-between gap-3 rounded-2xl border border-[#313131] bg-[#222222] px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <span className="h-2 w-2 rounded-full bg-blue-400 animate-pulse" />
                  <span className="body-5 text-neutral-200">{streamStage}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={stopGeneration}
                >
                  <StopCircle size={15} />
                  Stop
                </Button>
              </div>
            ) : null}
          </div>

          <div className="shrink-0 space-y-3">
            {lastCitations.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-[#313131] pt-2">
                <span className="caption-5 inline-flex items-center gap-1 text-neutral-400">
                  <BookOpenText size={13} className="text-blue-400" />
                  References:
                </span>
                {lastCitations.map((doc) => (
                  <Badge key={doc} tone="blue">
                    {formatCitationName(doc)}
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
                  ) : failedLoadId ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void selectConversation(failedLoadId)}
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
                placeholder="Message ASpread AI..."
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
                  {sending ? "Sending..." : "Send"}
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
        title="Conversations"
        subtitle="Select a thread or start a new chat"
      >
        {renderHistoryList(false)}
      </SlideOverDrawer>
    </div>
  );
}
