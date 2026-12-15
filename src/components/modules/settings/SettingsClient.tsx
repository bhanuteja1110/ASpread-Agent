"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  GearSix,
  Key,
  ShieldCheck,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { formatLabel } from "@/lib/utils";
import type {
  AIPermission,
  AIToolName,
  BusinessSettings,
  MemberRole,
  Organization,
} from "@/lib/domain/types";
import type { IntegrationHealthSnapshot } from "@/lib/env";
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

export function SettingsClient({
  organization,
  initialSettings,
  initialPermissions,
  health,
  canEditSettings,
  isOwner,
  appUrl,
}: {
  organization: Organization;
  initialSettings: BusinessSettings;
  initialPermissions: AIPermission[];
  health: IntegrationHealthSnapshot;
  canEditSettings: boolean;
  isOwner: boolean;
  appUrl: string;
}) {
  const router = useRouter();
  const [orgName, setOrgName] = useState(organization.name);
  const [aiProvider, setAiProvider] = useState(initialSettings.ai_provider);
  const [aiModel, setAiModel] = useState(initialSettings.ai_model);
  const [waPhoneId, setWaPhoneId] = useState(
    initialSettings.whatsapp_phone_number_id ?? ""
  );
  const [waWabaId, setWaWabaId] = useState(
    initialSettings.whatsapp_business_account_id ?? ""
  );
  const [waTemplate, setWaTemplate] = useState(
    initialSettings.whatsapp_default_template
  );
  const [dailyReportTime, setDailyReportTime] = useState(
    initialSettings.daily_report_time_ist
  );
  const [permissions, setPermissions] = useState(initialPermissions);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        aiProvider,
        aiModel,
        whatsappPhoneNumberId: waPhoneId || null,
        whatsappBusinessAccountId: waWabaId || null,
        whatsappDefaultTemplate: waTemplate,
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
        <h1 className="heading-4 text-white">Settings and Security</h1>
        <p className="body-6 text-neutral-400">
          Configure studio identity, LLM provider, WhatsApp Cloud API details,
          and role level AI tool permissions.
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
                    setAiProvider(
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
                WhatsApp Phone Number ID
              </label>
              <Input
                value={waPhoneId}
                disabled={!canEditSettings}
                onChange={(e) => setWaPhoneId(e.target.value)}
                placeholder="Meta Cloud API Phone Number ID"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  WhatsApp Business Account ID
                </label>
                <Input
                  value={waWabaId}
                  disabled={!canEditSettings}
                  onChange={(e) => setWaWabaId(e.target.value)}
                  placeholder="WABA ID"
                />
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Default Template Name
                </label>
                <Input
                  value={waTemplate}
                  disabled={!canEditSettings}
                  onChange={(e) => setWaTemplate(e.target.value)}
                />
              </div>
            </div>

            {canEditSettings ? (
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Saving..." : "Save Configuration"}
              </Button>
            ) : null}
          </form>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <WhatsappLogo size={18} className="text-emerald-400" />
            <h2 className="title-3 text-white">
              Integration Status and Secrets
            </h2>
          </div>

          <p className="body-6 text-neutral-400">
            API keys, Meta access tokens, and webhook secrets remain strictly
            server side in environment variables and are never sent to the
            browser.
          </p>

          <div className="space-y-2">
            <SurfaceTile className="flex items-center justify-between gap-2">
              <span className="caption-4 text-neutral-300">
                WhatsApp Cloud API
              </span>
              <Badge tone={health.whatsappLiveConfigured ? "green" : "amber"}>
                {health.whatsappLiveConfigured
                  ? "Live Credentials Present"
                  : health.whatsappMockMode
                    ? "Dev Mock Mode Active"
                    : "Not Configured"}
              </Badge>
            </SurfaceTile>

            <SurfaceTile className="flex items-center justify-between gap-2">
              <span className="caption-4 text-neutral-300">
                Meta Webhook Signature
              </span>
              <Badge tone={health.whatsappLiveConfigured ? "green" : "amber"}>
                {health.whatsappLiveConfigured
                  ? "X-Hub-Signature-256 Active"
                  : "Awaiting App Secret"}
              </Badge>
            </SurfaceTile>

            <SurfaceTile className="flex items-center justify-between gap-2">
              <span className="caption-4 text-neutral-300">LLM Server Key</span>
              <Badge tone={health.aiProviderConfigured ? "green" : "amber"}>
                {health.aiProviderConfigured
                  ? `${health.aiProvider} Configured`
                  : "Mock Fallback Active"}
              </Badge>
            </SurfaceTile>

            <SurfaceTile className="flex items-center justify-between gap-2">
              <span className="caption-4 text-neutral-300">
                n8n Internal Secret
              </span>
              <Badge tone={health.n8nConfigured ? "green" : "amber"}>
                {health.n8nConfigured ? "HMAC Ready" : "Unconfigured"}
              </Badge>
            </SurfaceTile>
          </div>

          <SurfaceTile className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Key size={14} className="text-blue-400" />
              <p className="caption-3 text-white">
                Meta Webhook Callback URL
              </p>
            </div>
            <p className="font-mono text-xs break-all text-blue-300">
              {appUrl}/api/webhooks/whatsapp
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
