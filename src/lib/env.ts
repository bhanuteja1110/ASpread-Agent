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
  whatsappApiVersion: string;
  whatsappPhoneNumberId: string;
  whatsappBusinessAccountId: string;
  whatsappAccessToken: string;
  whatsappVerifyToken: string;
  whatsappAppSecret: string;
  whatsappDevMock: boolean;
  whatsappOutboundConfigured: boolean;
  whatsappLiveConfigured: boolean;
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
  whatsappOutboundConfigured: boolean;
  whatsappLiveConfigured: boolean;
  whatsappMockMode: boolean;
  whatsappWebhookVerifyConfigured: boolean;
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

export function getPublicEnv(): PublicEnvConfig {
  const supabaseUrl = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const publishable =
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const appUrl =
    cleanEnv(process.env.NEXT_PUBLIC_APP_URL) || "http://localhost:3000";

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
  const nvidiaModel =
    cleanEnv(process.env.NVIDIA_MODEL) ||
    "nvidia/nemotron-3-ultra-550b-a55b";

  const aiProviderConfigured =
    (aiProvider === "openai" && !isPlaceholder(openaiApiKey)) ||
    (aiProvider === "anthropic" && !isPlaceholder(anthropicApiKey)) ||
    (aiProvider === "gemini" && !isPlaceholder(geminiApiKey)) ||
    (aiProvider === "nvidia" && !isPlaceholder(nvidiaApiKey));

  const whatsappApiVersion =
    cleanEnv(process.env.WHATSAPP_API_VERSION) || "v22.0";
  const whatsappPhoneNumberId = cleanEnv(process.env.WHATSAPP_PHONE_NUMBER_ID);
  const whatsappBusinessAccountId = cleanEnv(
    process.env.WHATSAPP_BUSINESS_ACCOUNT_ID
  );
  const whatsappAccessToken = cleanEnv(process.env.WHATSAPP_ACCESS_TOKEN);
  const whatsappVerifyToken = cleanEnv(process.env.WHATSAPP_VERIFY_TOKEN);
  const whatsappAppSecret = cleanEnv(process.env.WHATSAPP_APP_SECRET);
  const whatsappDevMock =
    cleanEnv(process.env.WHATSAPP_DEV_MOCK).toLowerCase() !== "false";

  const whatsappOutboundConfigured =
    !isPlaceholder(whatsappPhoneNumberId) &&
    !isPlaceholder(whatsappAccessToken);

  const whatsappLiveConfigured =
    whatsappOutboundConfigured && !isPlaceholder(whatsappAppSecret);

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
    whatsappApiVersion,
    whatsappPhoneNumberId,
    whatsappBusinessAccountId,
    whatsappAccessToken,
    whatsappVerifyToken,
    whatsappAppSecret,
    whatsappDevMock,
    whatsappOutboundConfigured,
    whatsappLiveConfigured,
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
    whatsappOutboundConfigured: env.whatsappOutboundConfigured,
    whatsappLiveConfigured: env.whatsappLiveConfigured,
    whatsappMockMode: !env.whatsappOutboundConfigured && env.whatsappDevMock,
    whatsappWebhookVerifyConfigured: !isPlaceholder(env.whatsappVerifyToken),
    n8nConfigured: env.n8nConfigured,
    timezone: env.appTimezone,
  };
}
