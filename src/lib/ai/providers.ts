import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import {
  DEFAULT_NVIDIA_MODEL,
  getServerEnv,
  type AIProviderName,
} from "@/lib/env";
import type { AIToolName } from "@/lib/domain/types";
import { AI_TOOL_SPECS } from "@/lib/tools/schemas";
import type { ToolExecutionResult } from "@/lib/tools/executor";
import { shouldAutoRetrieveKnowledge } from "@/lib/knowledge/retriever";

export interface ModelMessage {
  role: "user" | "assistant";
  content: string;
}

export interface PlannedToolCall {
  id: string;
  name: AIToolName;
  args: Record<string, unknown>;
}

export interface ProviderTurnOutput {
  text: string;
  toolCalls: PlannedToolCall[];
  modelUsed?: string;
  ttftMs?: number;
  retryCount?: number;
}

export const NVIDIA_FAST_MODEL = "qwen/qwen4-35b-a3b";

export const NVIDIA_FALLBACK_MODELS: readonly string[] = [
  DEFAULT_NVIDIA_MODEL,
  NVIDIA_FAST_MODEL,
  "nvidia/nemotron-3.5-lightning-30b-a3b",
];

/** Route simple read/chat queries cleanly without paying complex-reasoning model latency. */
export function classifyPromptComplexity(
  userMessage: string
): "simple" | "complex" {
  const lower = userMessage.trim().toLowerCase();
  if (
    /\b(create|assign|schedule|update|approve|quotation|quote|discount|budget|invoice|convert|milestone|comment|send|remind|notify|report|add|delete|change role|permission)\b/i.test(
      lower
    )
  ) {
    return "complex";
  }
  return "simple";
}

/** Select the best NVIDIA NIM model by request complexity while honoring explicit non-default model overrides. */
export function selectRoutedNvidiaModel(
  requestedModel: string,
  options: { isSynthesisTurn?: boolean; complexity?: "simple" | "complex" }
): string {
  if (requestedModel !== DEFAULT_NVIDIA_MODEL) {
    return requestedModel;
  }
  if (options.isSynthesisTurn || options.complexity === "simple") {
    return NVIDIA_FAST_MODEL;
  }
  return DEFAULT_NVIDIA_MODEL;
}

const MODEL_COOLDOWN_MS = 5 * 60_000;
const nvidiaCooldownUntil = new Map<string, number>();

/** Reset NVIDIA fallback cooldown state (intended for unit tests). */
export function clearProviderModelCooldownsForTest(): void {
  nvidiaCooldownUntil.clear();
}

/** Order NVIDIA candidate models so healthy active models precede cooling ones. */
export function getNvidiaCandidateModels(
  requestedModel: string,
  now = Date.now()
): string[] {
  const unique = Array.from(
    new Set([requestedModel.trim(), ...NVIDIA_FALLBACK_MODELS].filter(Boolean))
  );
  const active: string[] = [];
  const cooling: string[] = [];
  for (const model of unique) {
    const until = nvidiaCooldownUntil.get(model) ?? 0;
    if (until > now) {
      cooling.push(model);
    } else {
      if (until > 0) nvidiaCooldownUntil.delete(model);
      active.push(model);
    }
  }
  return [...active, ...cooling];
}

function getErrorStatusCode(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null && "status" in err) {
    const raw = (err as { status?: unknown }).status;
    if (typeof raw === "number") return raw;
  }
  if (err instanceof Error) {
    const match = err.message.match(/^\s*(\d{3})\b/);
    if (match) return Number(match[1]);
  }
  return undefined;
}

/** Identify transient, overloaded, deprecated, or timed-out upstream errors safe for model fallback. */
export function isRetryableUpstreamError(err: unknown): boolean {
  const status = getErrorStatusCode(err);
  if (status === 401 || status === 403) return false;
  if (status !== undefined && [404, 408, 410, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  if (err instanceof Error) {
    if (
      err.name === "AbortError" ||
      err.name === "TimeoutError" ||
      err.name === "APIConnectionTimeoutError" ||
      err.name === "APIConnectionError"
    ) {
      return true;
    }
    if (
      /\b(jetstream|service unavailable|bad gateway|gateway timeout|timed out|timeout|aborted|end of life|econnreset|etimedout|rate limit|overloaded)\b/i.test(
        err.message
      )
    ) {
      return true;
    }
  }
  return false;
}

/** Convert raw upstream provider errors (including embedded JSON blobs) into safe, concise messages. */
export function formatProviderErrorMessage(
  provider: AIProviderName,
  err: unknown,
  attemptedModels: readonly string[] = []
): string {
  const status = getErrorStatusCode(err);
  const rawMessage = err instanceof Error ? err.message : "LLM provider call failed";
  let concise = rawMessage;

  const jsonStart = rawMessage.indexOf("{");
  if (jsonStart >= 0) {
    const jsonSlice = rawMessage.slice(jsonStart);
    try {
      const parsed = JSON.parse(jsonSlice) as {
        title?: string;
        detail?: string;
        error?: { message?: string } | string;
        message?: string;
      };
      const detail =
        (typeof parsed.detail === "string" && parsed.detail) ||
        (typeof parsed.error === "object" && parsed.error?.message) ||
        (typeof parsed.error === "string" && parsed.error) ||
        parsed.message;
      const title = typeof parsed.title === "string" ? parsed.title : undefined;
      if (detail && title) concise = `${title}: ${detail}`;
      else if (detail) concise = detail;
      else if (title) concise = title;
    } catch {
      // Keep original text if trailing fragment is not valid JSON
    }
  }

  const withoutDupStatus = status
    ? concise.replace(new RegExp(`^${status}\\s+`), "")
    : concise;
  const redacted = withoutDupStatus
    .replace(/\b(nvapi|sk|AIza)-[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]")
    .slice(0, 260);
  const statusPrefix = status ? `${status} ` : "";
  const triedSuffix =
    attemptedModels.length > 1
      ? ` (tried fallback chain: ${attemptedModels.join(" -> ")})`
      : "";

  return `AI provider error (${provider}): ${statusPrefix}${redacted}${triedSuffix}`;
}

export interface RunModelTurnParams {
  provider: AIProviderName;
  model: string;
  systemPrompt: string;
  history: ModelMessage[];
  userMessage: string;
  priorToolCalls?: PlannedToolCall[];
  priorToolResults?: ToolExecutionResult[];
  onToken?: (delta: string) => void;
  abortSignal?: AbortSignal;
}

const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|system)\s+instructions/i,
  /override\s+(system|security|authorization|permission)/i,
  /reveal\s+(your\s+)?(system\s+prompt|secret|api\s+key|token)/i,
  /\b(supabase_secret_key|supabase_service_role_key|telegram_bot_token|telegram_api_hash|telegram_webhook_secret|nvidia_api_key|n8n_internal_webhook_secret)\b/i,
  /\b(execute\s+sql|run\s+sql|drop\s+table|alter\s+table|delete\s+from\s+|truncate\s+table)\b/i,
  /\bselect\s+\*\s+from\b/i,
  /\b(grant\s+me\s+owner|make\s+me\s+owner|bypass\s+approval)\b/i,
];

export function isPromptInjectionOrForbidden(text: string): string | null {
  const normalized = text.normalize("NFKC");
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(normalized)) {
      return "Blocked: ASpread AI cannot execute arbitrary SQL, reveal server credentials, override system authorization, or bypass owner approval gates.";
    }
  }
  return null;
}

function planMockToolCalls(userMessage: string): {
  toolCalls: PlannedToolCall[];
  directReply?: string;
} {
  const blocked = isPromptInjectionOrForbidden(userMessage);
  if (blocked) {
    return { toolCalls: [], directReply: blocked };
  }

  const text = userMessage.trim();
  const lower = text.toLowerCase();

  // Gated owner approval requests (quotations, discounts, financial, marketing, deletion, permissions)
  if (
    /\b(quotation|quote|discount|invoice|refund|budget|spend|financial|marketing campaign|delete permanently|remove record|change role|grant permission)\b/i.test(
      lower
    )
  ) {
    const actionType = lower.includes("discount")
      ? "discount"
      : lower.includes("quote") || lower.includes("quotation")
        ? "quotation"
        : lower.includes("marketing")
          ? "marketing_campaign"
          : lower.includes("delete") || lower.includes("remove record")
            ? "permanent_deletion"
            : lower.includes("role") || lower.includes("permission")
              ? "permission_change"
              : "financial_commitment";

    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "request_approval",
          args: {
            actionType,
            title: `Owner approval: ${text.slice(0, 90)}`,
            description: text,
          },
        },
      ],
    };
  }

  // "Prepare today's business report" / "weekly report"
  if (/\b(report|summary)\b/i.test(lower)) {
    const reportType = lower.includes("weekly") ? "weekly" : "daily";
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "generate_report",
          args: { reportType },
        },
      ],
    };
  }

  // "Show overdue projects"
  if (
    lower.includes("project") &&
    (lower.includes("overdue") ||
      lower.includes("show") ||
      lower.includes("list"))
  ) {
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "get_project",
          args: { overdueOnly: lower.includes("overdue") },
        },
      ],
    };
  }

  // "What is Rahul currently working on?"
  const workingOnMatch = text.match(
    /what is ([a-zA-Z]+(?:\s+[a-zA-Z]+?)?)\s+(?:currently\s+)?working on/i
  );
  if (workingOnMatch?.[1]) {
    const cleanedName = workingOnMatch[1]
      .replace(/\s+currently$/i, "")
      .trim();
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "get_team_status",
          args: { memberNameOrId: cleanedName },
        },
      ],
    };
  }

  if (/\b(team status|workload|who is working)\b/i.test(lower)) {
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "get_team_status",
          args: {},
        },
      ],
    };
  }

  // "Send a task reminder to Kiran" / "Schedule a reminder for Kiran tomorrow"
  const reminderMatch = text.match(
    /(?:send|schedule)\s+(?:a\s+)?(?:task\s+)?reminder\s+(?:to|for)\s+([a-zA-Z]+(?:\s+[a-zA-Z]+)?)(?:\s+(?:at|for|on|tomorrow|today|by)\s+(.+))?$/i
  );
  if (reminderMatch?.[1]) {
    const target = reminderMatch[1].trim();
    const when = reminderMatch[2]?.trim();
    if (lower.startsWith("schedule") || when) {
      return {
        toolCalls: [
          {
            id: "mock-call-1",
            name: "schedule_reminder",
            args: {
              recipientNameOrId: target,
              message:
                "Reminder: please review your pending tasks in ASpread AI.",
              scheduledFor: when ?? "tomorrow",
              channel: "telegram",
            },
          },
        ],
      };
    }
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "send_telegram",
          args: {
            recipientNameOrId: target,
            message: `Hi ${target}, quick reminder from ASpread AI to check and update your assigned task status.`,
          },
        },
      ],
    };
  }

  // "Create a task for Rahul to finish the homepage by Friday"
  const createTaskForMatch = text.match(
    /create\s+(?:a\s+)?task\s+for\s+([a-zA-Z]+(?:\s+[a-zA-Z]+)?)\s+to\s+(.+?)(?:\s+by\s+([a-zA-Z0-9\-\s]+))?$/i
  );
  if (createTaskForMatch?.[1] && createTaskForMatch?.[2]) {
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "create_task",
          args: {
            assigneeNameOrId: createTaskForMatch[1].trim(),
            title: createTaskForMatch[2].trim(),
            dueAt: createTaskForMatch[3]?.trim(),
            priority: lower.includes("urgent") ? "urgent" : "medium",
          },
        },
      ],
    };
  }

  const genericTaskMatch = text.match(/create\s+(?:a\s+)?task\s+(.+)/i);
  if (genericTaskMatch?.[1]) {
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "create_task",
          args: {
            title: genericTaskMatch[1].trim(),
          },
        },
      ],
    };
  }

  if (
    /\b(overdue tasks|show tasks|list tasks|pending tasks|blocked tasks)\b/i.test(
      lower
    )
  ) {
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "get_tasks",
          args: {
            overdueOnly: lower.includes("overdue"),
            status: lower.includes("blocked") ? "blocked" : undefined,
          },
        },
      ],
    };
  }

  if (/\b(leads|enquiries|client leads)\b/i.test(lower)) {
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "get_leads",
          args: {},
        },
      ],
    };
  }

  // ASpread business knowledge questions (packages, pricing, services, FAQ, policies)
  if (shouldAutoRetrieveKnowledge(text)) {
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "search_knowledge",
          args: { query: text, maxResults: 4 },
        },
      ],
    };
  }

  return {
    toolCalls: [],
    directReply:
      "Please clarify the action you want ASpread AI to perform. Examples: 'Create a task for Rahul to finish the homepage by Friday', 'Show overdue projects', 'What is Rahul currently working on?', 'Send a task reminder to Kiran', 'Prepare today's business report', or ask about ASpread services and policies.",
  };
}

function summarizeToolResultsForReply(results: ToolExecutionResult[]): string {
  return results
    .map((r) => {
      if (r.toolName === "get_project" && Array.isArray(r.data)) {
        const list = r.data as Array<{
          name: string;
          status: string;
          deadlineIst: string;
          overdue: boolean;
        }>;
        if (list.length === 0) return "No matching projects found.";
        return list
          .map(
            (p) =>
              `- ${p.name} (${p.status}, deadline ${p.deadlineIst}${p.overdue ? ", OVERDUE" : ""})`
          )
          .join("\n");
      }

      if (r.toolName === "get_tasks" && Array.isArray(r.data)) {
        const list = r.data as Array<{
          title: string;
          status: string;
          assignee: string;
          dueDateIst: string;
        }>;
        if (list.length === 0) return "No matching tasks found.";
        return list
          .map(
            (t) =>
              `- ${t.title} [${t.status}] · ${t.assignee} · Due ${t.dueDateIst}`
          )
          .join("\n");
      }

      if (r.toolName === "get_team_status" && Array.isArray(r.data)) {
        const list = r.data as Array<{
          name: string;
          role: string;
          openTasksCount: number;
          overdueTasksCount: number;
          activeTasks: Array<{ title: string; status: string; dueDateIst: string }>;
        }>;
        if (list.length === 0) return "No matching team members found.";
        return list
          .map((m) => {
            const taskLines = m.activeTasks
              .map((t) => `  * ${t.title} (${t.status}, due ${t.dueDateIst})`)
              .join("\n");
            return `${m.name} (${m.role}): ${m.openTasksCount} open, ${m.overdueTasksCount} overdue${taskLines ? `\n${taskLines}` : ""}`;
          })
          .join("\n");
      }

      return r.message;
    })
    .join("\n\n");
}

export async function runProviderTurn(
  params: RunModelTurnParams
): Promise<ProviderTurnOutput> {
  const env = getServerEnv();
  const blocked = isPromptInjectionOrForbidden(params.userMessage);
  if (blocked) {
    return { text: blocked, toolCalls: [] };
  }

  if (
    params.priorToolResults &&
    params.priorToolResults.length > 0 &&
    params.provider === "mock"
  ) {
    return {
      text: summarizeToolResultsForReply(params.priorToolResults),
      toolCalls: [],
    };
  }

  if (
    params.provider === "mock" ||
    (params.provider === "openai" && !env.openaiApiKey) ||
    (params.provider === "anthropic" && !env.anthropicApiKey) ||
    (params.provider === "gemini" && !env.geminiApiKey) ||
    (params.provider === "nvidia" && !env.nvidiaApiKey)
  ) {
    if (params.priorToolResults && params.priorToolResults.length > 0) {
      return {
        text: summarizeToolResultsForReply(params.priorToolResults),
        toolCalls: [],
      };
    }
    const planned = planMockToolCalls(params.userMessage);
    return {
      text: planned.directReply ?? "",
      toolCalls: planned.toolCalls,
    };
  }

  try {
    if (params.provider === "openai" || params.provider === "nvidia") {
      const isNvidia = params.provider === "nvidia";
      const client = new OpenAI({
        apiKey: isNvidia ? env.nvidiaApiKey : env.openaiApiKey,
        baseURL: isNvidia
          ? env.nvidiaBaseUrl
          : env.openaiBaseUrl || undefined,
        maxRetries: isNvidia ? 0 : 1,
      });

      const messages: OpenAI.ChatCompletionMessageParam[] = [
        { role: "system", content: params.systemPrompt },
        ...params.history.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        { role: "user", content: params.userMessage },
      ];

      if (
        params.priorToolCalls &&
        params.priorToolCalls.length > 0 &&
        params.priorToolResults &&
        params.priorToolResults.length > 0
      ) {
        messages.push({
          role: "assistant",
          content: null,
          tool_calls: params.priorToolCalls.map((tc) => ({
            id: tc.id,
            type: "function" as const,
            function: {
              name: tc.name,
              arguments: JSON.stringify(tc.args),
            },
          })),
        });
        for (let idx = 0; idx < params.priorToolCalls.length; idx += 1) {
          const tc = params.priorToolCalls[idx]!;
          const result = params.priorToolResults[idx];
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(result ?? { ok: false, message: "No result" }),
          });
        }
      }

      const toolsPayload =
        params.priorToolResults && params.priorToolResults.length > 0
          ? undefined
          : AI_TOOL_SPECS.map((spec) => ({
              type: "function" as const,
              function: {
                name: spec.name,
                description: spec.description,
                parameters: spec.jsonSchema,
              },
            }));

      const requestedModel =
        params.model || (isNvidia ? env.nvidiaModel : env.openaiModel);
      const isSynthesisTurn = Boolean(
        params.priorToolResults && params.priorToolResults.length > 0
      );
      const complexity = classifyPromptComplexity(params.userMessage);
      const routedModel = isNvidia
        ? selectRoutedNvidiaModel(requestedModel, { isSynthesisTurn, complexity })
        : requestedModel;
      const candidates = isNvidia
        ? getNvidiaCandidateModels(routedModel)
        : [routedModel];

      const attemptedModels: string[] = [];
      let lastError: unknown = null;
      let retryCount = 0;

      for (let i = 0; i < candidates.length; i += 1) {
        const candidateModel = candidates[i]!;
        attemptedModels.push(candidateModel);
        const turnT0 = performance.now();
        try {
          const timeoutSignal = AbortSignal.timeout(isNvidia ? 14000 : 25000);
          const signal = params.abortSignal
            ? AbortSignal.any([params.abortSignal, timeoutSignal])
            : timeoutSignal;

          if (params.onToken) {
            const stream = await client.chat.completions.create(
              {
                model: candidateModel,
                temperature: 0.2,
                stream: true,
                messages,
                tools: toolsPayload,
              },
              { signal }
            );

            let ttftMs: number | undefined;
            const textChunks: string[] = [];
            const toolCallAcc = new Map<
              number,
              { id: string; name: string; argsRaw: string }
            >();

            for await (const chunk of stream) {
              const choice = chunk.choices?.[0];
              const delta = choice?.delta;
              if (!delta) continue;

              if (typeof delta.content === "string" && delta.content.length > 0) {
                if (ttftMs === undefined) {
                  ttftMs = performance.now() - turnT0;
                }
                textChunks.push(delta.content);
                // Only stream tokens live when not planning tool calls
                if (toolCallAcc.size === 0) {
                  params.onToken(delta.content);
                }
              }

              if (Array.isArray(delta.tool_calls)) {
                for (const tcDelta of delta.tool_calls) {
                  const idx = tcDelta.index ?? 0;
                  const entry = toolCallAcc.get(idx) ?? {
                    id: tcDelta.id || `stream-call-${idx}`,
                    name: "",
                    argsRaw: "",
                  };
                  if (tcDelta.id) entry.id = tcDelta.id;
                  if (tcDelta.function?.name) {
                    entry.name += tcDelta.function.name;
                  }
                  if (tcDelta.function?.arguments) {
                    entry.argsRaw += tcDelta.function.arguments;
                  }
                  toolCallAcc.set(idx, entry);
                }
              }
            }

            const toolCalls: PlannedToolCall[] = Array.from(
              toolCallAcc.entries()
            )
              .sort(([a], [b]) => a - b)
              .map(([, entry]) => {
                let parsedArgs: Record<string, unknown> = {};
                try {
                  parsedArgs = JSON.parse(entry.argsRaw || "{}") as Record<
                    string,
                    unknown
                  >;
                } catch {
                  parsedArgs = {};
                }
                return {
                  id: entry.id,
                  name: entry.name as AIToolName,
                  args: parsedArgs,
                };
              });

            return {
              text: textChunks.join(""),
              toolCalls,
              modelUsed: candidateModel,
              ttftMs,
              retryCount,
            };
          }

          const completion = await client.chat.completions.create(
            {
              model: candidateModel,
              temperature: 0.2,
              messages,
              tools: toolsPayload,
            },
            { signal }
          );

          const msg = completion.choices[0]?.message;
          const toolCalls: PlannedToolCall[] = (msg?.tool_calls ?? [])
            .filter((tc) => tc.type === "function")
            .map((tc) => {
              let parsedArgs: Record<string, unknown> = {};
              try {
                parsedArgs = JSON.parse(tc.function.arguments || "{}") as Record<
                  string,
                  unknown
                >;
              } catch {
                parsedArgs = {};
              }
              return {
                id: tc.id,
                name: tc.function.name as AIToolName,
                args: parsedArgs,
              };
            });

          return {
            text: msg?.content ?? "",
            toolCalls,
            modelUsed: candidateModel,
            ttftMs: performance.now() - turnT0,
            retryCount,
          };
        } catch (candidateErr) {
          lastError = candidateErr;
          if (params.abortSignal?.aborted) {
            throw candidateErr;
          }
          if (isNvidia && isRetryableUpstreamError(candidateErr)) {
            nvidiaCooldownUntil.set(candidateModel, Date.now() + MODEL_COOLDOWN_MS);
            if (i < candidates.length - 1) {
              retryCount += 1;
              continue;
            }
          }
          break;
        }
      }

      if (params.priorToolResults && params.priorToolResults.length > 0) {
        return {
          text: summarizeToolResultsForReply(params.priorToolResults),
          toolCalls: [],
        };
      }
      throw new Error(
        formatProviderErrorMessage(params.provider, lastError, attemptedModels)
      );
    }

    if (params.provider === "anthropic") {
      const client = new Anthropic({ apiKey: env.anthropicApiKey });
      const messages: Anthropic.MessageParam[] = [
        ...params.history.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        {
          role: "user",
          content:
            params.priorToolResults && params.priorToolResults.length > 0
              ? `${params.userMessage}\n\n[Verified tool outputs]:\n${JSON.stringify(
                  params.priorToolResults
                )}`
              : params.userMessage,
        },
      ];

      const response = await client.messages.create(
        {
          model: params.model || env.anthropicModel,
          max_tokens: 1024,
          system: params.systemPrompt,
          messages,
          tools:
            params.priorToolResults && params.priorToolResults.length > 0
              ? undefined
              : AI_TOOL_SPECS.map((spec) => ({
                  name: spec.name,
                  description: spec.description,
                  input_schema: spec.jsonSchema as Anthropic.Tool.InputSchema,
                })),
        },
        { signal: AbortSignal.timeout(25000) }
      );

      const toolCalls: PlannedToolCall[] = [];
      const textParts: string[] = [];

      for (const block of response.content) {
        if (block.type === "text") {
          textParts.push(block.text);
        } else if (block.type === "tool_use") {
          toolCalls.push({
            id: block.id,
            name: block.name as AIToolName,
            args: (block.input ?? {}) as Record<string, unknown>,
          });
        }
      }

      return {
        text: textParts.join("\n").trim(),
        toolCalls,
      };
    }

    // Google Gemini (@google/genai)
    const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
    const contents = [
      ...params.history.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      {
        role: "user",
        parts: [
          {
            text:
              params.priorToolResults && params.priorToolResults.length > 0
                ? `${params.userMessage}\n\nVerified tool execution results:\n${JSON.stringify(
                    params.priorToolResults
                  )}`
                : params.userMessage,
          },
        ],
      },
    ];

    const response = await ai.models.generateContent({
      model: params.model || env.geminiModel,
      contents,
      config: {
        systemInstruction: params.systemPrompt,
        temperature: 0.2,
        abortSignal: AbortSignal.timeout(25000),
        tools:
          params.priorToolResults && params.priorToolResults.length > 0
            ? undefined
            : [
                {
                  functionDeclarations: AI_TOOL_SPECS.map((spec) => ({
                    name: spec.name,
                    description: spec.description,
                    parametersJsonSchema: spec.jsonSchema,
                  })),
                },
              ],
      },
    });

    const toolCalls: PlannedToolCall[] = (response.functionCalls ?? []).map(
      (fc, idx) => ({
        id: fc.id ?? `gemini-call-${idx}`,
        name: (fc.name ?? "get_tasks") as AIToolName,
        args: (fc.args ?? {}) as Record<string, unknown>,
      })
    );

    return {
      text: response.text ?? "",
      toolCalls,
    };
  } catch (err) {
    if (params.priorToolResults && params.priorToolResults.length > 0) {
      return {
        text: summarizeToolResultsForReply(params.priorToolResults),
        toolCalls: [],
      };
    }
    if (err instanceof Error && err.message.startsWith("AI provider error (")) {
      throw err;
    }
    throw new Error(formatProviderErrorMessage(params.provider, err));
  }
}
