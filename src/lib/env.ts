export const DEFAULT_NVIDIA_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";

export type AIProviderName =
  | "mock"
  | "openai"
  | "anthropic"
  | "gemini"
  | "nvidia";

export interface PublicEnvConfig {
  appUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  supabaseConfigured: boolean;
}

export interface ServerEnvConfig extends PublicEnvConfig {
  supabaseSecretKey: string;
  supabaseAdminConfigured: boolean;
  aiProvider: AIProviderName;
  aiProviderConfigured: boolean;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  anthropicApiKey: string;
  anthropicModel: string;
  geminiApiKey: string;
  geminiModel: string;
  nvidiaApiKey: string;
  nvidiaBaseUrl: string;
  nvidiaModel: string;
  telegramApiId: string;
  telegramApiHash: string;
  telegramBotToken: string;
  telegramBotUsername: string;
  telegramWebhookSecret: string;
  telegramDevMock: boolean;
  telegramOutboundConfigured: boolean;
  telegramWebhookConfigured: boolean;
  telegramMtprotoConfigured: boolean;
  n8nInternalWebhookSecret: string;
  n8nBaseUrl: string;
  n8nTriggerWebhookUrl: string;
  n8nConfigured: boolean;
  inviteTokenSecret: string;
  cronSecret: string;
  appTimezone: string;
}

export interface IntegrationHealthSnapshot {
  supabaseConfigured: boolean;
  supabaseAdminConfigured: boolean;
  aiProvider: AIProviderName;
  aiProviderConfigured: boolean;
  aiModel: string;
  telegramOutboundConfigured: boolean;
  telegramWebhookConfigured: boolean;
  telegramMtprotoConfigured: boolean;
  telegramMockMode: boolean;
  telegramApiIdConfigured: boolean;
  n8nConfigured: boolean;
  timezone: string;
}

function cleanEnv(value: string | undefined): string {
  return (value ?? "").trim();
}

function isPlaceholder(value: string): boolean {
  if (!value) return true;
  return (
    value.includes("your-project-ref") ||
    value.includes("replace-with-") ||
    value.includes("sb_publishable_replace") ||
    value.includes("sb_secret_replace")
  );
}

const HOST_HEADER_PATTERN = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

function normalizeOriginUrl(raw: string): string {
  const trimmed = cleanEnv(raw);
  if (!trimmed) return "";

  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i.test(
          trimmed
        )
      ? `http://${trimmed}`
      : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

function isLocalOrigin(origin: string): boolean {
  if (!origin) return true;
  try {
    const { hostname } = new URL(origin);
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]" ||
      hostname === "0.0.0.0"
    );
  } catch {
    return true;
  }
}

function getVercelOrigin(): string {
  if (cleanEnv(process.env.VERCEL_ENV).toLowerCase() === "preview") {
    return (
      normalizeOriginUrl(process.env.VERCEL_URL ?? "") ||
      normalizeOriginUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "")
    );
  }

  return (
    normalizeOriginUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "") ||
    normalizeOriginUrl(process.env.VERCEL_URL ?? "")
  );
}

function getRequestOrigin(request?: Request): string {
  if (!request) return "";

  const rawHost =
    cleanEnv(request.headers.get("x-forwarded-host")?.split(",")[0]) ||
    cleanEnv(request.headers.get("host")?.split(",")[0]);

  if (rawHost && HOST_HEADER_PATTERN.test(rawHost)) {
    const rawProto = cleanEnv(
      request.headers.get("x-forwarded-proto")?.split(",")[0]
    ).toLowerCase();
    const proto =
      rawProto === "http" || rawProto === "https"
        ? rawProto
        : isLocalOrigin(`http://${rawHost}`)
          ? "http"
          : "https";
    const headerOrigin = normalizeOriginUrl(`${proto}://${rawHost}`);
    if (headerOrigin) return headerOrigin;
  }

  return normalizeOriginUrl(request.url);
}

/**
 * Resolves the canonical public base URL (without trailing slash) for links
 * such as one-time employee onboarding URLs and webhook callback URLs.
 */
export function resolveAppBaseUrl(request?: Request): string {
  const configured = normalizeOriginUrl(process.env.NEXT_PUBLIC_APP_URL ?? "");
  if (configured && !isLocalOrigin(configured)) {
    return configured;
  }

  const vercelOrigin = getVercelOrigin();
  if (vercelOrigin) {
    return vercelOrigin;
  }

  const requestOrigin = getRequestOrigin(request);
  if (requestOrigin && !isLocalOrigin(requestOrigin)) {
    return requestOrigin;
  }

  if (typeof window !== "undefined") {
    const browserOrigin = normalizeOriginUrl(window.location.origin);
    if (browserOrigin && !isLocalOrigin(browserOrigin)) {
      return browserOrigin;
    }
  }

  return configured || requestOrigin || "http://localhost:3000";
}

export function getPublicEnv(): PublicEnvConfig {
  const supabaseUrl = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const publishable =
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const appUrl = resolveAppBaseUrl();

  const supabaseConfigured =
    !isPlaceholder(supabaseUrl) &&
    !isPlaceholder(publishable) &&
    supabaseUrl.startsWith("https://");

  return {
    appUrl,
    supabaseUrl,
    supabasePublishableKey: publishable,
    supabaseConfigured,
  };
}

export function getServerEnv(): ServerEnvConfig {
  const pub = getPublicEnv();
  const supabaseSecretKey =
    cleanEnv(process.env.SUPABASE_SECRET_KEY) ||
    cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const supabaseAdminConfigured =
    pub.supabaseConfigured && !isPlaceholder(supabaseSecretKey);

  const rawProvider = cleanEnv(process.env.AI_PROVIDER).toLowerCase();
  const aiProvider: AIProviderName =
    rawProvider === "openai" ||
    rawProvider === "anthropic" ||
    rawProvider === "gemini" ||
    rawProvider === "nvidia"
      ? rawProvider
      : "mock";

  const openaiApiKey = cleanEnv(process.env.OPENAI_API_KEY);
  const openaiBaseUrl = cleanEnv(process.env.OPENAI_BASE_URL);
  const openaiModel = cleanEnv(process.env.OPENAI_MODEL) || "gpt-4o-mini";
  const anthropicApiKey = cleanEnv(process.env.ANTHROPIC_API_KEY);
  const anthropicModel =
    cleanEnv(process.env.ANTHROPIC_MODEL) || "claude-3-7-sonnet-latest";
  const geminiApiKey = cleanEnv(process.env.GEMINI_API_KEY);
  const geminiModel = cleanEnv(process.env.GEMINI_MODEL) || "gemini-2.5-flash";
  const nvidiaApiKey = cleanEnv(process.env.NVIDIA_API_KEY);
  const nvidiaBaseUrl =
    cleanEnv(process.env.NVIDIA_BASE_URL) ||
    "https://integrate.api.nvidia.com/v1";
  const nvidiaModel = cleanEnv(process.env.NVIDIA_MODEL) || DEFAULT_NVIDIA_MODEL;

  const aiProviderConfigured =
    (aiProvider === "openai" && !isPlaceholder(openaiApiKey)) ||
    (aiProvider === "anthropic" && !isPlaceholder(anthropicApiKey)) ||
    (aiProvider === "gemini" && !isPlaceholder(geminiApiKey)) ||
    (aiProvider === "nvidia" && !isPlaceholder(nvidiaApiKey));

  const telegramApiId = cleanEnv(process.env.TELEGRAM_API_ID);
  const telegramApiHash = cleanEnv(process.env.TELEGRAM_API_HASH);
  const telegramBotToken = cleanEnv(process.env.TELEGRAM_BOT_TOKEN);
  const telegramBotUsername = cleanEnv(process.env.TELEGRAM_BOT_USERNAME).replace(
    /^@/,
    ""
  );
  const telegramWebhookSecret = cleanEnv(process.env.TELEGRAM_WEBHOOK_SECRET);
  const telegramDevMock =
    cleanEnv(process.env.TELEGRAM_DEV_MOCK).toLowerCase() !== "false";

  const telegramOutboundConfigured = !isPlaceholder(telegramBotToken);
  const telegramWebhookConfigured =
    telegramOutboundConfigured && !isPlaceholder(telegramWebhookSecret);
  const telegramMtprotoConfigured =
    !isPlaceholder(telegramApiId) && !isPlaceholder(telegramApiHash);

  const n8nInternalWebhookSecret = cleanEnv(
    process.env.N8N_INTERNAL_WEBHOOK_SECRET
  );
  const n8nBaseUrl = cleanEnv(process.env.N8N_BASE_URL) || "http://localhost:5678";
  const n8nTriggerWebhookUrl = cleanEnv(process.env.N8N_TRIGGER_WEBHOOK_URL);
  const n8nConfigured = !isPlaceholder(n8nInternalWebhookSecret);

  const inviteTokenSecret = cleanEnv(process.env.INVITE_TOKEN_SECRET);
  const cronSecret = cleanEnv(process.env.CRON_SECRET);
  const appTimezone = cleanEnv(process.env.APP_TIMEZONE) || "Asia/Kolkata";

  return {
    ...pub,
    supabaseSecretKey,
    supabaseAdminConfigured,
    aiProvider,
    aiProviderConfigured,
    openaiApiKey,
    openaiBaseUrl,
    openaiModel,
    anthropicApiKey,
    anthropicModel,
    geminiApiKey,
    geminiModel,
    nvidiaApiKey,
    nvidiaBaseUrl,
    nvidiaModel,
    telegramApiId,
    telegramApiHash,
    telegramBotToken,
    telegramBotUsername,
    telegramWebhookSecret,
    telegramDevMock,
    telegramOutboundConfigured,
    telegramWebhookConfigured,
    telegramMtprotoConfigured,
    n8nInternalWebhookSecret,
    n8nBaseUrl,
    n8nTriggerWebhookUrl,
    n8nConfigured,
    inviteTokenSecret,
    cronSecret,
    appTimezone,
  };
}

export function getIntegrationHealth(): IntegrationHealthSnapshot {
  const env = getServerEnv();
  const aiModel =
    env.aiProvider === "openai"
      ? env.openaiModel
      : env.aiProvider === "anthropic"
        ? env.anthropicModel
        : env.aiProvider === "gemini"
          ? env.geminiModel
          : env.aiProvider === "nvidia"
            ? env.nvidiaModel
            : "deterministic-mock-v1";

  return {
    supabaseConfigured: env.supabaseConfigured,
    supabaseAdminConfigured: env.supabaseAdminConfigured,
    aiProvider: env.aiProvider,
    aiProviderConfigured: env.aiProviderConfigured,
    aiModel,
    telegramOutboundConfigured: env.telegramOutboundConfigured,
    telegramWebhookConfigured: env.telegramWebhookConfigured,
    telegramMtprotoConfigured: env.telegramMtprotoConfigured,
    telegramMockMode: !env.telegramOutboundConfigured && env.telegramDevMock,
    telegramApiIdConfigured: Boolean(env.telegramApiId),
    n8nConfigured: env.n8nConfigured,
    timezone: env.appTimezone,
  };
}
