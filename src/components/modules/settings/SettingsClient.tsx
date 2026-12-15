"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowClockwise,
  GearSix,
  Key,
  ShieldCheck,
  TelegramLogo,
} from "@phosphor-icons/react";
import { formatLabel } from "@/lib/utils";
import type {
  AIPermission,
  AIToolName,
  BusinessSettings,
  MemberRole,
  Organization,
} from "@/lib/domain/types";
import type {
  ConfigHealthState,
  IntegrationHealthReport,
} from "@/lib/integrations/health";
import {
  Badge,
  Button,
  Card,
  InlineAlert,
  Input,
  Select,
  SurfaceTile,
} from "@/components/ui/primitives";

const ROLES: MemberRole[] = ["admin", "manager", "member"];

const DEFAULT_MODEL_BY_PROVIDER: Record<
  BusinessSettings["ai_provider"],
  string
> = {
  mock: "deterministic-mock-v1",
  nvidia: "nvidia/nemotron-3-ultra-550b-a55b",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-7-sonnet-latest",
  gemini: "gemini-2.5-flash",
};

function healthBadgeTone(state: ConfigHealthState) {
  if (state === "HEALTHY" || state === "CONFIGURED") return "green";
  if (state === "DEGRADED" || state === "UNVERIFIED") return "amber";
  return "red";
}

export function SettingsClient({
  organization,
  initialSettings,
  initialPermissions,
  initialHealthReport,
  canEditSettings,
  isOwner,
  appUrl,
}: {
  organization: Organization;
  initialSettings: BusinessSettings;
  initialPermissions: AIPermission[];
  initialHealthReport: IntegrationHealthReport;
  canEditSettings: boolean;
  isOwner: boolean;
  appUrl: string;
}) {
  const router = useRouter();
  const [orgName, setOrgName] = useState(organization.name);
  const [aiProvider, setAiProvider] = useState(initialSettings.ai_provider);
  const [aiModel, setAiModel] = useState(initialSettings.ai_model);
  const [tgEnabled, setTgEnabled] = useState(initialSettings.telegram_enabled);
  const [tgBotUsername, setTgBotUsername] = useState(
    initialSettings.telegram_bot_username ?? ""
  );
  const [dailyReportTime, setDailyReportTime] = useState(
    initialSettings.daily_report_time_ist
  );
  const [permissions, setPermissions] = useState(initialPermissions);
  const [healthReport, setHealthReport] =
    useState<IntegrationHealthReport>(initialHealthReport);
  const [probing, setProbing] = useState(false);
  const [syncingWebhook, setSyncingWebhook] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function handleProviderChange(nextProvider: BusinessSettings["ai_provider"]) {
    setAiProvider(nextProvider);
    setAiModel(DEFAULT_MODEL_BY_PROVIDER[nextProvider]);
  }

  async function runLiveCheck() {
    setError(null);
    setNotice(null);
    setProbing(true);
    try {
      const res = await fetch("/api/integrations/health", { method: "POST" });
      const data = (await res.json()) as IntegrationHealthReport & {
        error?: string;
      };
      if (!res.ok || !data.items) {
        setError(data.error ?? "Failed to run live integration checks.");
        return;
      }
      setHealthReport(data);
      setNotice(`Live integration health check completed (${data.overallState}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Probe request failed.");
    } finally {
      setProbing(false);
    }
  }

  async function registerTelegramWebhook() {
    setError(null);
    setNotice(null);
    setSyncingWebhook(true);
    try {
      const res = await fetch("/api/telegram/webhook-setup", {
        method: "POST",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        webhookUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Failed to register Telegram webhook.");
        return;
      }
      setNotice(`Telegram webhook synced to ${data.webhookUrl}.`);
      await runLiveCheck();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Telegram webhook setup failed."
      );
    } finally {
      setSyncingWebhook(false);
    }
  }

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        aiProvider,
        aiModel,
        telegramEnabled: tgEnabled,
        telegramBotUsername: tgBotUsername || null,
        dailyReportTimeIst: dailyReportTime,
      };
      if (isOwner) {
        payload.organizationName = orgName;
      }

      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to update settings.");
        return;
      }
      setNotice("Workspace settings saved.");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function togglePermission(
    role: MemberRole,
    toolName: AIToolName,
    field: "allowed" | "requires_owner_approval",
    nextValue: boolean
  ) {
    setError(null);
    setNotice(null);
    const current = permissions.find(
      (p) => p.role === role && p.tool_name === toolName
    );
    const allowed = field === "allowed" ? nextValue : current?.allowed ?? false;
    const requiresOwnerApproval =
      field === "requires_owner_approval"
        ? nextValue
        : current?.requires_owner_approval ?? false;

    const res = await fetch("/api/settings/permissions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role,
        toolName,
        allowed,
        requiresOwnerApproval,
      }),
    });
    const data = (await res.json()) as {
      permission?: AIPermission;
      error?: string;
    };
    if (!res.ok || !data.permission) {
      setError(data.error ?? "Could not update permission.");
      return;
    }

    setPermissions((prev) =>
      prev.map((p) =>
        p.role === role && p.tool_name === toolName ? data.permission! : p
      )
    );
    setNotice(`Updated ${toolName} policy for ${role}.`);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="heading-4 text-white">Settings and Integrations</h1>
        <p className="body-6 text-neutral-400">
          Configure studio identity, AI models, live integration diagnostics,
          Telegram setup, and role level AI permissions.
        </p>
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}
      {notice ? <InlineAlert tone="success" message={notice} /> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <GearSix size={18} className="text-blue-400" />
            <h2 className="title-3 text-white">Studio and AI Configuration</h2>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-3">
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Organization Name
              </label>
              <Input
                value={orgName}
                disabled={!isOwner}
                onChange={(e) => setOrgName(e.target.value)}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  AI Provider
                </label>
                <Select
                  value={aiProvider}
                  disabled={!canEditSettings}
                  onChange={(e) =>
                    handleProviderChange(
                      e.target.value as BusinessSettings["ai_provider"]
                    )
                  }
                >
                  <option value="mock">Mock (Deterministic Planner)</option>
                  <option value="nvidia">NVIDIA NIM</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="gemini">Google Gemini</option>
                </Select>
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Model Name
                </label>
                <Input
                  value={aiModel}
                  disabled={!canEditSettings}
                  onChange={(e) => setAiModel(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Daily Report Time (IST HH:MM)
              </label>
              <Input
                value={dailyReportTime}
                disabled={!canEditSettings}
                onChange={(e) => setDailyReportTime(e.target.value)}
              />
            </div>

            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Telegram Bot Username (from @BotFather)
              </label>
              <Input
                value={tgBotUsername}
                disabled={!canEditSettings}
                onChange={(e) => setTgBotUsername(e.target.value)}
                placeholder="aspread_ops_bot"
              />
            </div>

            <label className="flex items-center gap-2 text-sm text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tgEnabled}
                disabled={!canEditSettings}
                onChange={(e) => setTgEnabled(e.target.checked)}
                className="accent-blue-500"
              />
              Enable Telegram Bot operational notifications
            </label>

            {canEditSettings ? (
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Saving..." : "Save Configuration"}
              </Button>
            ) : null}
          </form>
        </Card>

        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TelegramLogo size={18} className="text-sky-400" />
              <h2 className="title-3 text-white">Integration Health</h2>
              <Badge tone={healthBadgeTone(healthReport.overallState)}>
                {healthReport.overallState}
              </Badge>
            </div>

            {canEditSettings ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={probing}
                onClick={() => void runLiveCheck()}
              >
                <ArrowClockwise size={14} />
                {probing ? "Checking..." : "Run Live Check"}
              </Button>
            ) : null}
          </div>

          <p className="body-6 text-neutral-400">
            Secrets stay strictly server side in environment variables. Live
            checks run read only API verification without exposing keys.
          </p>

          <div className="space-y-2">
            {healthReport.items.map((item) => (
              <SurfaceTile key={item.id} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="body-5 text-white">{item.name}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={healthBadgeTone(item.configState)}>
                      {item.configState}
                    </Badge>
                    <Badge tone={healthBadgeTone(item.runtimeState)}>
                      {item.runtimeState}
                    </Badge>
                  </div>
                </div>
                <p className="caption-5 text-neutral-300">{item.summary}</p>
                {item.missingVars.length > 0 ? (
                  <div className="space-y-1 pt-1">
                    {item.missingVars.map((mv) => (
                      <p key={mv.envVar} className="caption-5 text-amber-300">
                        Missing <span className="font-mono">{mv.envVar}</span>:{" "}
                        {mv.purpose}
                      </p>
                    ))}
                  </div>
                ) : null}
              </SurfaceTile>
            ))}
          </div>

          <SurfaceTile className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Key size={14} className="text-blue-400" />
                <p className="caption-3 text-white">
                  Telegram Bot Webhook Callback URL
                </p>
              </div>
              {canEditSettings ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={syncingWebhook}
                  onClick={() => void registerTelegramWebhook()}
                >
                  {syncingWebhook ? "Syncing..." : "Sync Webhook to Telegram"}
                </Button>
              ) : null}
            </div>
            <p className="font-mono text-xs break-all text-blue-300">
              {appUrl}/api/webhooks/telegram
            </p>
            <p className="caption-5 text-neutral-400">
              Verified via X-Telegram-Bot-Api-Secret-Token using your server
              TELEGRAM_WEBHOOK_SECRET.
            </p>
          </SurfaceTile>
        </Card>
      </div>

      {/* Owner-only AI Permission Matrix */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-blue-400" />
            <h2 className="title-3 text-white">AI Tool Permission Matrix</h2>
          </div>
          <Badge tone={isOwner ? "blue" : "neutral"}>
            {isOwner ? "Owner Editable" : "Read Only (Owner Only)"}
          </Badge>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {ROLES.map((role) => {
            const rows = permissions.filter((p) => p.role === role);
            return (
              <SurfaceTile key={role} className="space-y-3">
                <p className="title-4 text-white">{formatLabel(role)} Role</p>
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {rows.map((perm) => (
                    <div
                      key={perm.id}
                      className="flex flex-col gap-1.5 rounded-lg border border-[#313131] bg-[#1F1F1F] p-2"
                    >
                      <span className="font-mono text-xs text-white">
                        {perm.tool_name}
                      </span>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={!isOwner}
                          onClick={() =>
                            void togglePermission(
                              role,
                              perm.tool_name,
                              "allowed",
                              !perm.allowed
                            )
                          }
                          className={`caption-5 rounded border px-2 py-0.5 cursor-pointer disabled:cursor-default ${
                            perm.allowed
                              ? "border-emerald-700 bg-emerald-950/60 text-emerald-300"
                              : "border-red-800 bg-red-950/60 text-red-300"
                          }`}
                        >
                          {perm.allowed ? "Allowed" : "Blocked"}
                        </button>
                        <button
                          type="button"
                          disabled={!isOwner}
                          onClick={() =>
                            void togglePermission(
                              role,
                              perm.tool_name,
                              "requires_owner_approval",
                              !perm.requires_owner_approval
                            )
                          }
                          className={`caption-5 rounded border px-2 py-0.5 cursor-pointer disabled:cursor-default ${
                            perm.requires_owner_approval
                              ? "border-amber-700 bg-amber-950/60 text-amber-300"
                              : "border-[#313131] bg-[#272727] text-neutral-400"
                          }`}
                        >
                          {perm.requires_owner_approval
                            ? "Needs Approval"
                            : "Auto Run"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </SurfaceTile>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
