import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { getServerEnv } from "@/lib/env";

export type ConfigHealthState =
  | "CONFIGURED"
  | "MISSING"
  | "INVALID"
  | "UNVERIFIED"
  | "HEALTHY"
  | "DEGRADED"
  | "FAILED";

export interface MissingEnvDoc {
  envVar: string;
  purpose: string;
  obtainUrl: string;
  requiredFor: string;
}

export interface IntegrationCheckItem {
  id:
    | "supabase_public"
    | "supabase_admin"
    | "ai_provider"
    | "telegram_bot"
    | "telegram_webhook"
    | "telegram_mtproto"
    | "n8n"
    | "internal_secrets";
  name: string;
  configState: ConfigHealthState;
  runtimeState: ConfigHealthState;
  summary: string;
  details: string;
  missingVars: MissingEnvDoc[];
  checkedAtUtc: string;
}

export interface IntegrationHealthReport {
  overallState: ConfigHealthState;
  items: IntegrationCheckItem[];
  checkedAtUtc: string;
}

const ENV_DOCS: Record<string, MissingEnvDoc> = {
  NEXT_PUBLIC_SUPABASE_URL: {
    envVar: "NEXT_PUBLIC_SUPABASE_URL",
    purpose: "Supabase project API endpoint for Auth and Postgres access",
    obtainUrl: "https://supabase.com/dashboard/project/_/settings/api",
    requiredFor: "Authentication and database connectivity",
  },
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: {
    envVar: "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    purpose: "Client-safe Supabase publishable/anon API key",
    obtainUrl: "https://supabase.com/dashboard/project/_/settings/api-keys",
    requiredFor: "Browser SSR auth sessions",
  },
  SUPABASE_SECRET_KEY: {
    envVar: "SUPABASE_SECRET_KEY",
    purpose: "Server-only Supabase secret key (sb_secret_... or service_role)",
    obtainUrl: "https://supabase.com/dashboard/project/_/settings/api-keys",
    requiredFor:
      "Owner workspace bootstrap, invite onboarding, Telegram webhooks, n8n callbacks, and audit logs",
  },
  NVIDIA_API_KEY: {
    envVar: "NVIDIA_API_KEY",
    purpose: "NVIDIA NIM OpenAI-compatible inference API key",
    obtainUrl: "https://build.nvidia.com/",
    requiredFor: "AI Assistant using NVIDIA Nemotron models",
  },
  OPENAI_API_KEY: {
    envVar: "OPENAI_API_KEY",
    purpose: "OpenAI API authentication key",
    obtainUrl: "https://platform.openai.com/api-keys",
    requiredFor: "AI Assistant when AI_PROVIDER=openai",
  },
  ANTHROPIC_API_KEY: {
    envVar: "ANTHROPIC_API_KEY",
    purpose: "Anthropic Claude API key",
    obtainUrl: "https://console.anthropic.com/settings/keys",
    requiredFor: "AI Assistant when AI_PROVIDER=anthropic",
  },
  GEMINI_API_KEY: {
    envVar: "GEMINI_API_KEY",
    purpose: "Google AI Studio Gemini API key",
    obtainUrl: "https://aistudio.google.com/apikey",
    requiredFor: "AI Assistant when AI_PROVIDER=gemini",
  },
  TELEGRAM_BOT_TOKEN: {
    envVar: "TELEGRAM_BOT_TOKEN",
    purpose: "Official Telegram Bot API token issued by @BotFather",
    obtainUrl: "https://t.me/BotFather",
    requiredFor: "Sending Telegram messages and verifying the live bot identity",
  },
  TELEGRAM_WEBHOOK_SECRET: {
    envVar: "TELEGRAM_WEBHOOK_SECRET",
    purpose: "Secret token verified via X-Telegram-Bot-Api-Secret-Token header",
    obtainUrl: "https://core.telegram.org/bots/api#setwebhook",
    requiredFor: "Authenticating incoming POST /api/webhooks/telegram updates",
  },
  TELEGRAM_API_ID: {
    envVar: "TELEGRAM_API_ID",
    purpose: "Telegram app api_id from my.telegram.org for optional MTProto / Local Bot API setups",
    obtainUrl: "https://my.telegram.org/apps",
    requiredFor: "Optional Telegram MTProto or self-hosted Bot API server",
  },
  TELEGRAM_API_HASH: {
    envVar: "TELEGRAM_API_HASH",
    purpose: "Telegram app api_hash paired with TELEGRAM_API_ID",
    obtainUrl: "https://my.telegram.org/apps",
    requiredFor: "Optional Telegram MTProto or self-hosted Bot API server",
  },
  N8N_INTERNAL_WEBHOOK_SECRET: {
    envVar: "N8N_INTERNAL_WEBHOOK_SECRET",
    purpose: "Shared 32-byte HMAC secret authenticating n8n requests",
    obtainUrl: "https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/",
    requiredFor: "Securing /api/internal/n8n/* endpoints",
  },
  INVITE_TOKEN_SECRET: {
    envVar: "INVITE_TOKEN_SECRET",
    purpose: "Server pepper for SHA-256 invitation token hashing",
    obtainUrl: "https://nodejs.org/api/crypto.html#cryptorandombytessize-callback",
    requiredFor: "Invitation-only employee onboarding",
  },
};

function missingDocsFor(keys: string[]): MissingEnvDoc[] {
  return keys.map((k) => ENV_DOCS[k]).filter((d): d is MissingEnvDoc => Boolean(d));
}

function isUrlValid(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function evaluateStaticIntegrationHealth(): IntegrationHealthReport {
  const env = getServerEnv();
  const checkedAtUtc = new Date().toISOString();
  const items: IntegrationCheckItem[] = [];

  // 1. Supabase public
  const missingSupaPublic: string[] = [];
  if (!env.supabaseUrl || env.supabaseUrl.includes("your-project-ref")) {
    missingSupaPublic.push("NEXT_PUBLIC_SUPABASE_URL");
  }
  if (!env.supabasePublishableKey || env.supabasePublishableKey.includes("replace")) {
    missingSupaPublic.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  }
  const supaUrlInvalid =
    missingSupaPublic.length === 0 && !isUrlValid(env.supabaseUrl);

  items.push({
    id: "supabase_public",
    name: "Supabase Public Auth and Client",
    configState: supaUrlInvalid
      ? "INVALID"
      : missingSupaPublic.length > 0
        ? "MISSING"
        : "CONFIGURED",
    runtimeState: supaUrlInvalid
      ? "FAILED"
      : missingSupaPublic.length > 0
        ? "MISSING"
        : "UNVERIFIED",
    summary:
      missingSupaPublic.length === 0
        ? supaUrlInvalid
          ? "Supabase URL format is invalid"
          : "Public Supabase URL and publishable key configured"
        : `Missing: ${missingSupaPublic.join(", ")}`,
    details: env.supabaseUrl || "No URL set",
    missingVars: missingDocsFor(missingSupaPublic),
    checkedAtUtc,
  });

  // 2. Supabase admin secret
  const missingSupaAdmin = env.supabaseAdminConfigured
    ? []
    : ["SUPABASE_SECRET_KEY"];
  const secretLooksPublishable =
    env.supabaseSecretKey.startsWith("sb_publishable_");

  items.push({
    id: "supabase_admin",
    name: "Supabase Server Secret Key",
    configState: secretLooksPublishable
      ? "INVALID"
      : env.supabaseAdminConfigured
        ? "CONFIGURED"
        : "MISSING",
    runtimeState: secretLooksPublishable
      ? "FAILED"
      : env.supabaseAdminConfigured
        ? "UNVERIFIED"
        : "MISSING",
    summary: secretLooksPublishable
      ? "SUPABASE_SECRET_KEY contains a publishable key instead of a secret key"
      : env.supabaseAdminConfigured
        ? "Server secret key present"
        : "SUPABASE_SECRET_KEY is not configured",
    details:
      "Required for owner bootstrap, invite acceptance, webhook writes, and audit logging.",
    missingVars: missingDocsFor(missingSupaAdmin),
    checkedAtUtc,
  });

  // 3. AI Provider
  const aiMissing: string[] = [];
  if (env.aiProvider === "nvidia" && !env.nvidiaApiKey) {
    aiMissing.push("NVIDIA_API_KEY");
  } else if (env.aiProvider === "openai" && !env.openaiApiKey) {
    aiMissing.push("OPENAI_API_KEY");
  } else if (env.aiProvider === "anthropic" && !env.anthropicApiKey) {
    aiMissing.push("ANTHROPIC_API_KEY");
  } else if (env.aiProvider === "gemini" && !env.geminiApiKey) {
    aiMissing.push("GEMINI_API_KEY");
  }

  const activeModel =
    env.aiProvider === "nvidia"
      ? env.nvidiaModel
      : env.aiProvider === "openai"
        ? env.openaiModel
        : env.aiProvider === "anthropic"
          ? env.anthropicModel
          : env.aiProvider === "gemini"
            ? env.geminiModel
            : "deterministic-mock-v1";

  items.push({
    id: "ai_provider",
    name: `AI Provider (${env.aiProvider.toUpperCase()})`,
    configState:
      env.aiProvider === "mock"
        ? "CONFIGURED"
        : aiMissing.length > 0
          ? "MISSING"
          : "CONFIGURED",
    runtimeState:
      env.aiProvider === "mock"
        ? "DEGRADED"
        : aiMissing.length > 0
          ? "MISSING"
          : "UNVERIFIED",
    summary:
      env.aiProvider === "mock"
        ? "Running deterministic mock tool planner (no external LLM key)"
        : aiMissing.length > 0
          ? `Missing ${aiMissing.join(", ")} for ${env.aiProvider}`
          : `Model ${activeModel} configured`,
    details: `Provider=${env.aiProvider} · Model=${activeModel}`,
    missingVars: missingDocsFor(aiMissing),
    checkedAtUtc,
  });

  // 4. Telegram Bot API Outbound
  const tgBotMissing = env.telegramOutboundConfigured
    ? []
    : ["TELEGRAM_BOT_TOKEN"];

  items.push({
    id: "telegram_bot",
    name: "Telegram Bot API Outbound",
    configState: tgBotMissing.length === 0 ? "CONFIGURED" : "MISSING",
    runtimeState:
      tgBotMissing.length === 0
        ? "UNVERIFIED"
        : env.telegramDevMock
          ? "DEGRADED"
          : "MISSING",
    summary:
      tgBotMissing.length === 0
        ? `Bot token configured${env.telegramBotUsername ? ` (@${env.telegramBotUsername})` : ""}`
        : env.telegramDevMock
          ? "TELEGRAM_BOT_TOKEN missing; development mock mode enabled"
          : "Missing TELEGRAM_BOT_TOKEN from @BotFather",
    details: `Bot API endpoint: https://api.telegram.org/bot***${env.telegramBotUsername ? ` · @${env.telegramBotUsername}` : ""}`,
    missingVars: missingDocsFor(tgBotMissing),
    checkedAtUtc,
  });

  // 5. Telegram Webhook Security
  const tgHookMissing: string[] = [];
  if (!env.telegramBotToken) tgHookMissing.push("TELEGRAM_BOT_TOKEN");
  if (!env.telegramWebhookSecret || env.telegramWebhookSecret.includes("replace")) {
    tgHookMissing.push("TELEGRAM_WEBHOOK_SECRET");
  }

  items.push({
    id: "telegram_webhook",
    name: "Telegram Webhook Verification",
    configState: tgHookMissing.length === 0 ? "CONFIGURED" : "MISSING",
    runtimeState: tgHookMissing.length === 0 ? "UNVERIFIED" : "MISSING",
    summary:
      tgHookMissing.length === 0
        ? "Webhook secret token configured for X-Telegram-Bot-Api-Secret-Token"
        : `Missing: ${tgHookMissing.join(", ")}`,
    details: `${env.appUrl}/api/webhooks/telegram`,
    missingVars: missingDocsFor(tgHookMissing),
    checkedAtUtc,
  });

  // 6. Telegram App API (my.telegram.org MTProto / Local Bot API reference)
  const tgAppMissing: string[] = [];
  if (!env.telegramApiId) tgAppMissing.push("TELEGRAM_API_ID");
  if (!env.telegramApiHash) tgAppMissing.push("TELEGRAM_API_HASH");

  items.push({
    id: "telegram_mtproto",
    name: "Telegram App Credentials (my.telegram.org)",
    configState: tgAppMissing.length === 0 ? "CONFIGURED" : "MISSING",
    runtimeState: tgAppMissing.length === 0 ? "HEALTHY" : "UNVERIFIED",
    summary:
      tgAppMissing.length === 0
        ? `App API ID ${env.telegramApiId} and server hash stored securely`
        : `Optional MTProto / Local Bot API keys missing: ${tgAppMissing.join(", ")}`,
    details: env.telegramApiId
      ? `API ID: ${env.telegramApiId} · Hash stored server-side`
      : "Optional for self-hosted Bot API / MTProto worker",
    missingVars: missingDocsFor(tgAppMissing),
    checkedAtUtc,
  });

  // 6. n8n Automation
  const n8nMissing = env.n8nConfigured ? [] : ["N8N_INTERNAL_WEBHOOK_SECRET"];
  items.push({
    id: "n8n",
    name: "n8n Automation Bridge",
    configState: n8nMissing.length === 0 ? "CONFIGURED" : "MISSING",
    runtimeState: n8nMissing.length === 0 ? "UNVERIFIED" : "MISSING",
    summary:
      n8nMissing.length === 0
        ? "HMAC webhook secret configured (live n8n host unverified)"
        : "Missing N8N_INTERNAL_WEBHOOK_SECRET",
    details: `Target n8n URL: ${env.n8nBaseUrl}`,
    missingVars: missingDocsFor(n8nMissing),
    checkedAtUtc,
  });

  // 7. Internal Secrets
  const internalMissing: string[] = [];
  if (!env.inviteTokenSecret || env.inviteTokenSecret.includes("replace")) {
    internalMissing.push("INVITE_TOKEN_SECRET");
  }
  items.push({
    id: "internal_secrets",
    name: "Internal Auth and Invite Secrets",
    configState: internalMissing.length === 0 ? "CONFIGURED" : "MISSING",
    runtimeState: internalMissing.length === 0 ? "HEALTHY" : "DEGRADED",
    summary:
      internalMissing.length === 0
        ? "Invite token pepper configured"
        : "Using fallback unpeppered hash; set INVITE_TOKEN_SECRET",
    details: "Server-side cryptographic helpers active",
    missingVars: missingDocsFor(internalMissing),
    checkedAtUtc,
  });

  const hasFailure = items.some(
    (i) => i.runtimeState === "FAILED" || i.configState === "INVALID"
  );
  const hasMissing = items.some((i) => i.configState === "MISSING");
  const overallState: ConfigHealthState = hasFailure
    ? "DEGRADED"
    : hasMissing
      ? "DEGRADED"
      : "UNVERIFIED";

  return { overallState, items, checkedAtUtc };
}

/**
 * Executes safe, read-only live checks against configured providers.
 * Never leaks secret keys or tokens in responses.
 */
export async function runLiveIntegrationProbes(): Promise<IntegrationHealthReport> {
  const base = evaluateStaticIntegrationHealth();
  const env = getServerEnv();
  const checkedAtUtc = new Date().toISOString();

  const updatedItems = await Promise.all(
    base.items.map(async (item): Promise<IntegrationCheckItem> => {
      if (item.configState === "MISSING" || item.configState === "INVALID") {
        return { ...item, checkedAtUtc };
      }

      if (item.id === "supabase_public") {
        try {
          const res = await fetch(`${env.supabaseUrl}/auth/v1/health`, {
            headers: { apikey: env.supabasePublishableKey },
            signal: AbortSignal.timeout(8000),
          });
          const restRes = await fetch(
            `${env.supabaseUrl}/rest/v1/organizations?select=id&limit=1`,
            {
              headers: {
                apikey: env.supabasePublishableKey,
                Authorization: `Bearer ${env.supabasePublishableKey}`,
              },
              signal: AbortSignal.timeout(8000),
            }
          );

          if (!res.ok) {
            return {
              ...item,
              runtimeState: "FAILED",
              summary: `Supabase Auth health returned HTTP ${res.status}`,
              checkedAtUtc,
            };
          }

          if (restRes.status === 404 || restRes.status >= 500) {
            return {
              ...item,
              runtimeState: "DEGRADED",
              summary: `Auth healthy (200), but REST organizations check returned ${restRes.status}`,
              checkedAtUtc,
            };
          }

          return {
            ...item,
            runtimeState: env.supabaseAdminConfigured ? "HEALTHY" : "DEGRADED",
            summary: env.supabaseAdminConfigured
              ? "Supabase Auth and REST reachable"
              : "Auth reachable (200); awaiting SUPABASE_SECRET_KEY & schema check",
            checkedAtUtc,
          };
        } catch (err) {
          return {
            ...item,
            runtimeState: "FAILED",
            summary: `Supabase unreachable: ${err instanceof Error ? err.message : "network error"}`,
            checkedAtUtc,
          };
        }
      }

      if (item.id === "supabase_admin") {
        const admin = createSupabaseAdminClient();
        if (!admin) return { ...item, checkedAtUtc };
        try {
          const { error } = await admin
            .from("organizations")
            .select("id", { count: "exact", head: true });
          if (error) {
            return {
              ...item,
              runtimeState: "DEGRADED",
              summary: `Admin key connected, but schema query returned: ${error.message}`,
              checkedAtUtc,
            };
          }
          return {
            ...item,
            runtimeState: "HEALTHY",
            summary: "Admin client verified and organizations table accessible",
            checkedAtUtc,
          };
        } catch (err) {
          return {
            ...item,
            runtimeState: "FAILED",
            summary: `Admin query error: ${err instanceof Error ? err.message : "unknown"}`,
            checkedAtUtc,
          };
        }
      }

      if (item.id === "ai_provider" && env.aiProvider !== "mock") {
        try {
          if (env.aiProvider === "nvidia" || env.aiProvider === "openai") {
            const baseUrl =
              env.aiProvider === "nvidia"
                ? env.nvidiaBaseUrl
                : env.openaiBaseUrl || "https://api.openai.com/v1";
            const apiKey =
              env.aiProvider === "nvidia" ? env.nvidiaApiKey : env.openaiApiKey;
            const res = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, {
              headers: { Authorization: `Bearer ${apiKey}` },
              signal: AbortSignal.timeout(8000),
            });
            return {
              ...item,
              runtimeState: res.ok
                ? "HEALTHY"
                : res.status === 401 || res.status === 403
                  ? "INVALID"
                  : "DEGRADED",
              summary: res.ok
                ? `${env.aiProvider.toUpperCase()} endpoint authenticated (HTTP ${res.status})`
                : `${env.aiProvider.toUpperCase()} check returned HTTP ${res.status}`,
              checkedAtUtc,
            };
          }
          if (env.aiProvider === "anthropic") {
            const res = await fetch("https://api.anthropic.com/v1/models", {
              headers: {
                "x-api-key": env.anthropicApiKey,
                "anthropic-version": "2023-06-01",
              },
              signal: AbortSignal.timeout(8000),
            });
            return {
              ...item,
              runtimeState: res.ok ? "HEALTHY" : "INVALID",
              summary: `Anthropic endpoint returned HTTP ${res.status}`,
              checkedAtUtc,
            };
          }
          if (env.aiProvider === "gemini") {
            const res = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(env.geminiApiKey)}`,
              { signal: AbortSignal.timeout(8000) }
            );
            return {
              ...item,
              runtimeState: res.ok ? "HEALTHY" : "INVALID",
              summary: `Gemini endpoint returned HTTP ${res.status}`,
              checkedAtUtc,
            };
          }
        } catch (err) {
          return {
            ...item,
            runtimeState: "FAILED",
            summary: `Provider probe failed: ${err instanceof Error ? err.message : "timeout"}`,
            checkedAtUtc,
          };
        }
      }

      if (item.id === "telegram_bot") {
        try {
          const url = `https://api.telegram.org/bot${env.telegramBotToken}/getMe`;
          const res = await fetch(url, {
            signal: AbortSignal.timeout(8000),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            description?: string;
            result?: {
              id?: number;
              username?: string;
              first_name?: string;
            };
          };
          if (!res.ok || !data.ok) {
            return {
              ...item,
              runtimeState:
                res.status === 401 || res.status === 404 ? "INVALID" : "FAILED",
              summary:
                data.description ?? `Telegram Bot API returned HTTP ${res.status}`,
              checkedAtUtc,
            };
          }
          return {
            ...item,
            runtimeState: "HEALTHY",
            summary: `Connected: @${data.result?.username ?? "bot"} (${data.result?.first_name ?? "Telegram Bot"})`,
            checkedAtUtc,
          };
        } catch (err) {
          return {
            ...item,
            runtimeState: "FAILED",
            summary: `Telegram Bot API unreachable: ${err instanceof Error ? err.message : "error"}`,
            checkedAtUtc,
          };
        }
      }

      if (item.id === "telegram_webhook") {
        try {
          const url = `https://api.telegram.org/bot${env.telegramBotToken}/getWebhookInfo`;
          const res = await fetch(url, {
            signal: AbortSignal.timeout(8000),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            description?: string;
            result?: {
              url?: string;
              pending_update_count?: number;
              last_error_message?: string;
            };
          };
          if (!res.ok || !data.ok) {
            return {
              ...item,
              runtimeState: "FAILED",
              summary:
                data.description ?? `getWebhookInfo returned HTTP ${res.status}`,
              checkedAtUtc,
            };
          }
          const expectedUrl = `${env.appUrl}/api/webhooks/telegram`;
          const currentUrl = data.result?.url ?? "";
          if (!currentUrl) {
            return {
              ...item,
              runtimeState: "DEGRADED",
              summary: `Bot token valid, but Telegram webhook URL is not set yet (expected ${expectedUrl})`,
              checkedAtUtc,
            };
          }
          const matchesExpected = currentUrl === expectedUrl;
          return {
            ...item,
            runtimeState: matchesExpected ? "HEALTHY" : "DEGRADED",
            summary: matchesExpected
              ? `Webhook active at ${currentUrl} (pending: ${data.result?.pending_update_count ?? 0})`
              : `Webhook points to ${currentUrl} (expected ${expectedUrl})`,
            checkedAtUtc,
          };
        } catch (err) {
          return {
            ...item,
            runtimeState: "FAILED",
            summary: `Telegram webhook probe failed: ${err instanceof Error ? err.message : "error"}`,
            checkedAtUtc,
          };
        }
      }

      if (item.id === "n8n") {
        try {
          const res = await fetch(
            `${env.n8nBaseUrl.replace(/\/$/, "")}/healthz`,
            { signal: AbortSignal.timeout(4000) }
          );
          return {
            ...item,
            runtimeState: res.ok ? "HEALTHY" : "DEGRADED",
            summary: res.ok
              ? `n8n host reachable (${env.n8nBaseUrl})`
              : `n8n host responded HTTP ${res.status}`,
            checkedAtUtc,
          };
        } catch {
          return {
            ...item,
            runtimeState: "UNVERIFIED",
            summary: `HMAC secret set; n8n server not reachable at ${env.n8nBaseUrl}`,
            checkedAtUtc,
          };
        }
      }

      return { ...item, checkedAtUtc };
    })
  );

  const anyFailed = updatedItems.some(
    (i) => i.runtimeState === "FAILED" || i.runtimeState === "INVALID"
  );
  const anyDegradedOrMissing = updatedItems.some(
    (i) => i.runtimeState === "DEGRADED" || i.runtimeState === "MISSING"
  );
  const overallState: ConfigHealthState = anyFailed
    ? "DEGRADED"
    : anyDegradedOrMissing
      ? "DEGRADED"
      : "HEALTHY";

  return { overallState, items: updatedItems, checkedAtUtc };
}
