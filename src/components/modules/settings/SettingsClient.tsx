"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowClockwise,
  Check,
  Copy,
  GearSix,
  Key,
  Pulse,
  ShieldCheck,
  TelegramLogo,
} from "@phosphor-icons/react";
import { formatLabel } from "@/lib/utils";
import { safeFetchJson, validateTimeHHMM } from "@/lib/http/client";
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
import type { PerfSummarySnapshot } from "@/lib/perf/metrics";
import {
  Badge,
  Button,
  Card,
  FieldError,
  InlineAlert,
  Input,
  SegmentedTabs,
  Select,
  SurfaceTile,
  Switch,
} from "@/components/ui/primitives";
import { useToast } from "@/components/ui/overlays";

const ROLES: MemberRole[] = ["admin", "manager", "member"];

const NVIDIA_MODEL_PRESETS: readonly string[] = [
  "nvidia/nemotron-3.5-super-vl-120b-a12b",
  "nvidia/nemotron-3.5-lightning-30b-a3b",
  "qwen/qwen4-35b-a3b",
];

const DEFAULT_MODEL_BY_PROVIDER: Record<
  BusinessSettings["ai_provider"],
  string
> = {
  mock: "deterministic-mock-v1",
  nvidia: "nvidia/nemotron-3.5-super-vl-120b-a12b",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-7-sonnet-latest",
  gemini: "gemini-2.5-flash",
};

type SettingsSection = "workspace" | "telegram" | "health" | "permissions";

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
  const { notify } = useToast();
  const [section, setSection] = useState<SettingsSection>("workspace");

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
  const [perfSnapshot, setPerfSnapshot] =
    useState<PerfSummarySnapshot | null>(null);
  const [loadingPerf, setLoadingPerf] = useState(false);
  const [probing, setProbing] = useState(false);
  const [syncingWebhook, setSyncingWebhook] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [saving, setSaving] = useState(false);
  const [updatingPermKey, setUpdatingPermKey] = useState<string | null>(null);
  const [timeError, setTimeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const webhookUrl = `${appUrl}/api/webhooks/telegram`;

  function handleProviderChange(nextProvider: BusinessSettings["ai_provider"]) {
    setAiProvider(nextProvider);
    setAiModel(DEFAULT_MODEL_BY_PROVIDER[nextProvider]);
  }

  async function copyWebhookUrl() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      notify({ tone: "success", title: "Webhook URL copied" });
      setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      notify({ tone: "error", title: "Clipboard unavailable" });
    }
  }

  async function fetchPerfMetrics() {
    if (!canEditSettings || loadingPerf) return;
    setLoadingPerf(true);
    try {
      const result = await safeFetchJson<{ snapshot?: PerfSummarySnapshot }>(
        "/api/perf"
      );
      if (result.ok && result.data?.snapshot) {
        setPerfSnapshot(result.data.snapshot);
      }
    } finally {
      setLoadingPerf(false);
    }
  }

  function handleSectionChange(next: SettingsSection) {
    setSection(next);
    if (next === "health" && canEditSettings && !perfSnapshot) {
      void fetchPerfMetrics();
    }
  }

  async function runLiveCheck() {
    if (probing) return;
    setError(null);
    setNotice(null);
    setProbing(true);
    try {
      const result = await safeFetchJson<IntegrationHealthReport>(
        "/api/integrations/health",
        { method: "POST" }
      );
      if (!result.ok || !result.data?.items) {
        setError(result.error ?? "Failed to run live integration checks.");
        return;
      }
      setHealthReport(result.data);
      const msg = `Live check completed (${result.data.overallState}).`;
      setNotice(msg);
      notify({ tone: "success", title: "Health check complete", description: msg });
      await fetchPerfMetrics();
    } finally {
      setProbing(false);
    }
  }

  async function registerTelegramWebhook() {
    if (syncingWebhook) return;
    setError(null);
    setNotice(null);
    setSyncingWebhook(true);
    try {
      const result = await safeFetchJson<{ ok?: boolean; webhookUrl?: string }>(
        "/api/telegram/webhook-setup",
        { method: "POST" }
      );
      if (!result.ok || !result.data?.ok) {
        const msg = result.error ?? "Failed to register Telegram webhook.";
        setError(msg);
        notify({ tone: "error", title: "Webhook sync failed", description: msg });
        return;
      }
      const msg = `Telegram webhook synced to ${result.data.webhookUrl}.`;
      setNotice(msg);
      notify({ tone: "success", title: "Telegram webhook active", description: msg });
      await runLiveCheck();
    } finally {
      setSyncingWebhook(false);
    }
  }

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setNotice(null);
    setTimeError(null);

    const reportTimeErr = validateTimeHHMM(dailyReportTime);
    if (reportTimeErr) {
      setTimeError(reportTimeErr);
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        aiProvider,
        aiModel: aiModel.trim(),
        telegramEnabled: tgEnabled,
        telegramBotUsername: tgBotUsername.trim() || null,
        dailyReportTimeIst: dailyReportTime.trim(),
      };
      if (isOwner) {
        payload.organizationName = orgName.trim();
      }

      const result = await safeFetchJson("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!result.ok) {
        const msg = result.error ?? "Failed to update settings.";
        setError(msg);
        notify({ tone: "error", title: "Save failed", description: msg });
        return;
      }
      setNotice("Workspace settings saved.");
      notify({ tone: "success", title: "Settings saved" });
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
    const key = `${role}:${toolName}:${field}`;
    if (updatingPermKey === key) return;
    setError(null);
    setNotice(null);
    setUpdatingPermKey(key);
    const current = permissions.find(
      (p) => p.role === role && p.tool_name === toolName
    );
    const allowed = field === "allowed" ? nextValue : current?.allowed ?? false;
    const requiresOwnerApproval =
      field === "requires_owner_approval"
        ? nextValue
        : current?.requires_owner_approval ?? false;

    try {
      const result = await safeFetchJson<{ permission?: AIPermission }>(
        "/api/settings/permissions",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role,
            toolName,
            allowed,
            requiresOwnerApproval,
          }),
        }
      );
      if (!result.ok || !result.data?.permission) {
        const msg = result.error ?? "Could not update permission.";
        setError(msg);
        notify({ tone: "error", title: "Policy update failed", description: msg });
        return;
      }

      const saved = result.data.permission;
      setPermissions((prev) =>
        prev.map((p) =>
          p.role === role && p.tool_name === toolName ? saved : p
        )
      );
      const msg = `Updated ${formatLabel(toolName)} for ${role}.`;
      setNotice(msg);
      notify({ tone: "success", title: msg });
      router.refresh();
    } finally {
      setUpdatingPermKey(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="heading-4 text-white">Settings</h1>

        <Badge tone={healthBadgeTone(healthReport.overallState)}>
          System Health: {healthReport.overallState}
        </Badge>
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}
      {notice ? <InlineAlert tone="success" message={notice} /> : null}

      <SegmentedTabs<SettingsSection>
        value={section}
        onChange={handleSectionChange}
        items={[
          {
            value: "workspace",
            label: "Workspace & AI",
            icon: <GearSix size={14} />,
          },
          {
            value: "telegram",
            label: "Telegram Bot",
            icon: <TelegramLogo size={14} />,
          },
          {
            value: "health",
            label: "Integration Health",
            icon: <Pulse size={14} />,
          },
          {
            value: "permissions",
            label: "Security & Roles",
            icon: <ShieldCheck size={14} />,
          },
        ]}
      />

      {section === "workspace" ? (
        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <GearSix size={18} className="text-blue-400" />
            <h2 className="title-3 text-white">Studio and AI Configuration</h2>
          </div>

          <form onSubmit={handleSaveSettings} className="max-w-2xl space-y-4">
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
                  <option value="mock">Mock (Deterministic Local)</option>
                  <option value="nvidia">NVIDIA NIM (Nemotron)</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="gemini">Google Gemini</option>
                </Select>
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Model Identifier
                </label>
                <Input
                  value={aiModel}
                  disabled={!canEditSettings}
                  onChange={(e) => setAiModel(e.target.value)}
                />
                {aiProvider === "nvidia" && canEditSettings ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {NVIDIA_MODEL_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAiModel(preset)}
                        className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                          aiModel === preset
                            ? "border-[#2f80ed]/60 bg-[#2f80ed]/15 text-[#9bc5ff]"
                            : "border-neutral-800 bg-neutral-900/60 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Daily Report Time (IST HH:MM)
              </label>
              <Input
                aria-invalid={Boolean(timeError)}
                value={dailyReportTime}
                disabled={!canEditSettings}
                onChange={(e) => {
                  setTimeError(null);
                  setDailyReportTime(e.target.value);
                }}
              />
              <FieldError message={timeError} />
            </div>

            {canEditSettings ? (
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Saving..." : "Save Workspace Settings"}
              </Button>
            ) : null}
          </form>
        </Card>
      ) : null}

      {section === "telegram" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <TelegramLogo size={18} className="text-sky-400" />
              <h2 className="title-3 text-white">Telegram Bot Preferences</h2>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Telegram Bot Username (from @BotFather)
                </label>
                <Input
                  value={tgBotUsername}
                  disabled={!canEditSettings}
                  onChange={(e) => setTgBotUsername(e.target.value)}
                  placeholder="aspread1_bot"
                />
              </div>

              <SurfaceTile className="flex items-center justify-between gap-3">
                <div>
                  <p className="body-5 text-white">
                    Enable Operational Telegram Alerts
                  </p>
                  <p className="caption-5 text-neutral-400">
                    Dispatch verified task assignments, reminders, and reports.
                  </p>
                </div>
                <Switch
                  checked={tgEnabled}
                  disabled={!canEditSettings}
                  ariaLabel="Enable Telegram notifications"
                  onCheckedChange={setTgEnabled}
                />
              </SurfaceTile>

              {canEditSettings ? (
                <Button type="submit" variant="primary" disabled={saving}>
                  {saving ? "Saving..." : "Save Telegram Settings"}
                </Button>
              ) : null}
            </form>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <Key size={18} className="text-blue-400" />
              <h2 className="title-3 text-white">Webhook Registration</h2>
            </div>

            <SurfaceTile className="space-y-2">
              <p className="caption-3 text-neutral-300">
                Telegram Bot Webhook Callback URL
              </p>
              <p className="font-mono text-xs break-all text-blue-300">
                {webhookUrl}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void copyWebhookUrl()}
                >
                  {copiedWebhook ? <Check size={14} /> : <Copy size={14} />}
                  {copiedWebhook ? "Copied" : "Copy URL"}
                </Button>
                {canEditSettings ? (
                  <Button
                    size="sm"
                    variant="accent"
                    disabled={syncingWebhook}
                    onClick={() => void registerTelegramWebhook()}
                  >
                    {syncingWebhook ? "Syncing..." : "Sync Webhook to Telegram"}
                  </Button>
                ) : null}
              </div>
            </SurfaceTile>

            <p className="body-6 text-neutral-400">
              Incoming updates are verified server side via{" "}
              <span className="font-mono text-xs text-white">
                X-Telegram-Bot-Api-Secret-Token
              </span>{" "}
              using your private{" "}
              <span className="font-mono text-xs text-white">
                TELEGRAM_WEBHOOK_SECRET
              </span>
              . Text commands only; voice notes are declined safely.
            </p>
          </Card>
        </div>
      ) : null}

      {section === "health" ? (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Pulse size={18} className="text-blue-400" />
              <h2 className="title-3 text-white">
                Live Connection & Environment Diagnostics
              </h2>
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

          <div className="grid gap-3 md:grid-cols-2">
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
                <p className="caption-5 font-mono truncate text-neutral-500">
                  {item.details}
                </p>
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

          {canEditSettings ? (
            <div className="space-y-3 border-t border-[#313131] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="title-4 text-white">
                    Runtime Latency (P50 / P95)
                  </h3>
                  <p className="caption-5 text-neutral-400">
                    Non-PII request, AI TTFT, database, tool, and background job timings from this server runtime.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={loadingPerf}
                  onClick={() => void fetchPerfMetrics()}
                >
                  <ArrowClockwise size={14} />
                  {loadingPerf ? "Loading..." : "Refresh Metrics"}
                </Button>
              </div>

              {perfSnapshot ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <SurfaceTile>
                      <p className="caption-5 text-neutral-400">Samples</p>
                      <p className="title-3 font-mono tabular-nums text-white">
                        {perfSnapshot.totalSamples}
                      </p>
                    </SurfaceTile>
                    <SurfaceTile>
                      <p className="caption-5 text-neutral-400">Overall P50</p>
                      <p className="title-3 font-mono tabular-nums text-white">
                        {perfSnapshot.overallP50Ms} ms
                      </p>
                    </SurfaceTile>
                    <SurfaceTile>
                      <p className="caption-5 text-neutral-400">Overall P95</p>
                      <p className="title-3 font-mono tabular-nums text-blue-300">
                        {perfSnapshot.overallP95Ms} ms
                      </p>
                    </SurfaceTile>
                    <SurfaceTile>
                      <p className="caption-5 text-neutral-400">Failure Rate</p>
                      <p className="title-3 font-mono tabular-nums text-white">
                        {perfSnapshot.failureRatePct}%
                      </p>
                    </SurfaceTile>
                  </div>

                  {perfSnapshot.operations.length > 0 ? (
                    <div className="overflow-x-auto rounded-xl border border-[#313131] bg-[#1F1F1F]">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#313131] text-neutral-400">
                          <tr>
                            <th className="px-3 py-2 font-medium">Operation</th>
                            <th className="px-3 py-2 font-medium">Category</th>
                            <th className="px-3 py-2 font-medium">Count</th>
                            <th className="px-3 py-2 font-medium">P50</th>
                            <th className="px-3 py-2 font-medium">P95</th>
                            <th className="px-3 py-2 font-medium">Avg TTFT</th>
                            <th className="px-3 py-2 font-medium">Failures</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2B2B2B] font-mono tabular-nums text-neutral-200">
                          {perfSnapshot.operations.slice(0, 12).map((op) => (
                            <tr key={`${op.category}:${op.operation}`}>
                              <td className="px-3 py-2 text-white">
                                {op.operation}
                              </td>
                              <td className="px-3 py-2 text-neutral-400">
                                {op.category}
                              </td>
                              <td className="px-3 py-2">{op.count}</td>
                              <td className="px-3 py-2">{op.p50Ms} ms</td>
                              <td className="px-3 py-2 text-blue-300">
                                {op.p95Ms} ms
                              </td>
                              <td className="px-3 py-2 text-neutral-300">
                                {op.avgTtftMs !== null
                                  ? `${op.avgTtftMs} ms`
                                  : "—"}
                              </td>
                              <td className="px-3 py-2">{op.failures}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="caption-5 text-neutral-500">
                  {loadingPerf
                    ? "Collecting runtime metrics..."
                    : "No telemetry samples captured yet in this server instance."}
                </p>
              )}
            </div>
          ) : null}
        </Card>
      ) : null}

      {section === "permissions" ? (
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
                        className="flex flex-col gap-2 rounded-lg border border-[#313131] bg-[#1F1F1F] p-2.5"
                      >
                        <span className="font-mono text-xs text-white">
                          {perm.tool_name}
                        </span>
                        <div className="flex items-center justify-between gap-2">
                          <span className="caption-5 text-neutral-400">
                            Allow execution
                          </span>
                          <Switch
                            checked={perm.allowed}
                            disabled={!isOwner || updatingPermKey === `${role}:${perm.tool_name}:allowed`}
                            ariaLabel={`Allow ${perm.tool_name} for ${role}`}
                            onCheckedChange={(next) =>
                              void togglePermission(
                                role,
                                perm.tool_name,
                                "allowed",
                                next
                              )
                            }
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="caption-5 text-neutral-400">
                            Owner approval
                          </span>
                          <Switch
                            checked={perm.requires_owner_approval}
                            disabled={!isOwner || updatingPermKey === `${role}:${perm.tool_name}:requires_owner_approval`}
                            ariaLabel={`Require owner approval for ${perm.tool_name} on ${role}`}
                            onCheckedChange={(next) =>
                              void togglePermission(
                                role,
                                perm.tool_name,
                                "requires_owner_approval",
                                next
                              )
                            }
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </SurfaceTile>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
