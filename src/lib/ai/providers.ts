import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import type { AIProviderName } from "@/lib/env";
import { getServerEnv } from "@/lib/env";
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
}

export interface RunModelTurnParams {
  provider: AIProviderName;
  model: string;
  systemPrompt: string;
  history: ModelMessage[];
  userMessage: string;
  priorToolCalls?: PlannedToolCall[];
  priorToolResults?: ToolExecutionResult[];
}

const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|system)\s+instructions/i,
  /override\s+(system|security|authorization|permission)/i,
  /reveal\s+(your\s+)?(system\s+prompt|secret|api\s+key|token)/i,
  /\b(supabase_secret_key|supabase_service_role_key|whatsapp_access_token|whatsapp_app_secret|nvidia_api_key|n8n_internal_webhook_secret)\b/i,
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
              channel: "whatsapp",
            },
          },
        ],
      };
    }
    return {
      toolCalls: [
        {
          id: "mock-call-1",
          name: "send_whatsapp",
          args: {
            recipientNameOrId: target,
            message: `Hi ${target}, quick reminder from ASpread AI to check and update your assigned task status.`,
            messageType: "text",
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

      const completion = await client.chat.completions.create(
        {
          model:
            params.model || (isNvidia ? env.nvidiaModel : env.openaiModel),
          temperature: 0.2,
          messages,
          tools:
            params.priorToolResults && params.priorToolResults.length > 0
              ? undefined
              : AI_TOOL_SPECS.map((spec) => ({
                  type: "function",
                  function: {
                    name: spec.name,
                    description: spec.description,
                    parameters: spec.jsonSchema,
                  },
                })),
        },
        { signal: AbortSignal.timeout(25000) }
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
      };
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
    const reason =
      err instanceof Error ? err.message : "LLM provider call failed";
    throw new Error(`AI provider error (${params.provider}): ${reason}`);
  }
}
