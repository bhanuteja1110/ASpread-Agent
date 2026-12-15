"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle,
  Clock,
  Lightning,
  Play,
  Warning,
} from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type { AutomationConfig, AutomationRun } from "@/lib/domain/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InlineAlert,
  SurfaceTile,
} from "@/components/ui/primitives";

const RUNNABLE_WORKFLOWS = new Set([
  "SAI-04-Reminder-Engine",
  "SAI-05-Progress-Tracking",
  "SAI-06-Daily-Report",
]);

export function AutomationsClient({
  initialConfigs,
  initialRuns,
  canManage,
  n8nConfigured,
}: {
  initialConfigs: AutomationConfig[];
  initialRuns: AutomationRun[];
  canManage: boolean;
  n8nConfigured: boolean;
}) {
  const router = useRouter();
  const [configs, setConfigs] = useState(initialConfigs);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const failedRuns = initialRuns.filter((r) => r.status === "failed");

  async function toggleWorkflow(workflowCode: string, nextEnabled: boolean) {
    setError(null);
    setNotice(null);
    setBusyCode(workflowCode);
    try {
      const res = await fetch("/api/automations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workflowCode, isEnabled: nextEnabled }),
      });
      const data = (await res.json()) as {
        config?: AutomationConfig;
        error?: string;
      };
      if (!res.ok || !data.config) {
        setError(data.error ?? "Could not update workflow setting.");
        return;
      }
      setConfigs((prev) =>
        prev.map((c) => (c.workflow_code === workflowCode ? data.config! : c))
      );
      setNotice(
        `${workflowCode} ${nextEnabled ? "enabled" : "disabled"}.`
      );
      router.refresh();
    } finally {
      setBusyCode(null);
    }
  }

  async function runWorkflowNow(workflowCode: string) {
    setError(null);
    setNotice(null);
    setBusyCode(workflowCode);
    try {
      const res = await fetch("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workflowCode }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Manual workflow run failed.");
        return;
      }
      setNotice(`${workflowCode} executed and logged.`);
      router.refresh();
    } finally {
      setBusyCode(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="heading-4 text-white">n8n Automations</h1>
            <Badge tone={n8nConfigured ? "green" : "amber"}>
              {n8nConfigured ? "HMAC Secret Active" : "n8n Secret Unset"}
            </Badge>
          </div>
          <p className="body-6 text-neutral-400">
            Manage SAI workflow schedules, enable or pause triggers, and inspect
            execution history in IST.
          </p>
        </div>
      </div>

      {!n8nConfigured ? (
        <InlineAlert
          tone="warning"
          title="External n8n Webhook Secret Required"
          message="Set N8N_INTERNAL_WEBHOOK_SECRET in .env.local and import the JSON exports from n8n/workflows/ into your n8n instance to authenticate automated webhook callbacks."
        />
      ) : null}

      {failedRuns.length > 0 ? (
        <InlineAlert
          tone="error"
          title={`${failedRuns.length} Recent Workflow Failure(s)`}
          message={`Latest failure in ${failedRuns[0]?.workflow_code}: ${failedRuns[0]?.error_message ?? "Check execution log details below."}`}
        />
      ) : null}

      {error ? <InlineAlert tone="error" message={error} /> : null}
      {notice ? <InlineAlert tone="success" message={notice} /> : null}

      <div className="grid gap-4 md:grid-cols-2">
        {configs.map((wf) => (
          <Card key={wf.id} className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-blue-400">
                    {wf.workflow_code}
                  </span>
                  <Badge tone="neutral">{formatLabel(wf.trigger_type)}</Badge>
                </div>
                <h2 className="title-3 text-white">{wf.name}</h2>
              </div>
              <Badge tone={wf.is_enabled ? "green" : "amber"}>
                {wf.is_enabled ? "Enabled" : "Paused"}
              </Badge>
            </div>

            <p className="body-6 text-neutral-400">{wf.description}</p>

            <SurfaceTile className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="caption-4 text-neutral-300">{wf.schedule_label}</p>
                <p className="caption-5 text-neutral-500">
                  Last run: {formatISTDateTime(wf.last_run_at)}
                </p>
              </div>
              {wf.last_status ? (
                <Badge
                  tone={
                    wf.last_status === "success"
                      ? "green"
                      : wf.last_status === "failed"
                        ? "red"
                        : "amber"
                  }
                >
                  {formatLabel(wf.last_status)}
                </Badge>
              ) : null}
            </SurfaceTile>

            {canManage ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant={wf.is_enabled ? "secondary" : "primary"}
                  disabled={busyCode === wf.workflow_code}
                  onClick={() =>
                    void toggleWorkflow(wf.workflow_code, !wf.is_enabled)
                  }
                >
                  {wf.is_enabled ? "Pause Workflow" : "Enable Workflow"}
                </Button>
                {RUNNABLE_WORKFLOWS.has(wf.workflow_code) ? (
                  <Button
                    size="sm"
                    variant="accent"
                    disabled={busyCode === wf.workflow_code || !wf.is_enabled}
                    onClick={() => void runWorkflowNow(wf.workflow_code)}
                  >
                    <Play size={14} />
                    Run Check Now
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Card>
        ))}
      </div>

      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <Lightning size={18} className="text-blue-400" />
          <h2 className="title-3 text-white">Recent Execution History</h2>
        </div>

        {initialRuns.length === 0 ? (
          <EmptyState
            icon={<Clock size={20} />}
            title="No automation runs recorded"
            description="Import the SAI workflows into n8n or trigger a manual check above to see execution records here."
          />
        ) : (
          <div className="space-y-2">
            {initialRuns.map((run) => (
              <SurfaceTile
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-white">
                      {run.workflow_code}
                    </span>
                    <Badge tone="neutral">{run.trigger_source}</Badge>
                  </div>
                  <p className="caption-5 text-neutral-400">
                    {formatISTDateTime(run.created_at)}
                    {run.error_message ? ` · Error: ${run.error_message}` : ""}
                  </p>
                </div>

                <Badge
                  tone={
                    run.status === "success"
                      ? "green"
                      : run.status === "failed"
                        ? "red"
                        : "amber"
                  }
                >
                  {run.status === "success" ? (
                    <CheckCircle size={12} />
                  ) : run.status === "failed" ? (
                    <Warning size={12} />
                  ) : null}
                  {formatLabel(run.status)}
                </Badge>
              </SurfaceTile>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
