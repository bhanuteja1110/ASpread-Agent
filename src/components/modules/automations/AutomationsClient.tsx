"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CaretDown,
  CaretRight,
  CheckCircle,
  Clock,
  Lightning,
  Play,
  Warning,
} from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import { safeFetchJson } from "@/lib/http/client";
import { formatLabel } from "@/lib/utils";
import type { AutomationConfig, AutomationRun } from "@/lib/domain/types";
import type { BackgroundJobRecord } from "@/lib/jobs/runner";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InlineAlert,
  SegmentedTabs,
  SurfaceTile,
  Switch,
} from "@/components/ui/primitives";
import { useToast } from "@/components/ui/overlays";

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
  const { notify } = useToast();
  const [configs, setConfigs] = useState(initialConfigs);
  const [runFilter, setRunFilter] = useState<"all" | "success" | "failed">(
    "all"
  );
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [jobs, setJobs] = useState<BackgroundJobRecord[]>([]);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  function scheduleJobPoll(jobId: string) {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    pollTimerRef.current = setTimeout(async () => {
      const res = await safeFetchJson<{ job?: BackgroundJobRecord }>(
        `/api/jobs/${encodeURIComponent(jobId)}`
      );
      if (!res.ok || !res.data?.job) {
        const msg =
          res.error ?? "Background job status could not be refreshed.";
        setError(msg);
        return;
      }
      const updated = res.data.job;
      setJobs((prev) => {
        const rest = prev.filter((j) => j.id !== updated.id);
        return [updated, ...rest].slice(0, 6);
      });
      if (updated.status === "queued" || updated.status === "running") {
        scheduleJobPoll(jobId);
      } else {
        if (updated.status === "completed") {
          notify({
            tone: "success",
            title: "Background check completed",
            description: String(updated.payload.workflowCode ?? updated.job_type),
          });
          router.refresh();
        } else {
          notify({
            tone: "error",
            title: "Background check failed",
            description: updated.error_message ?? "Check job details.",
          });
        }
      }
    }, 900);
  }

  async function queueWorkflowBackground(workflowCode: string) {
    if (busyCode) return;
    setError(null);
    setNotice(null);
    setBusyCode(workflowCode);
    try {
      const result = await safeFetchJson<{
        job?: BackgroundJobRecord;
        deduplicated?: boolean;
      }>("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobType: "automation_batch",
          payload: { workflowCode },
          runAsync: true,
        }),
      });
      if (!result.ok || !result.data?.job) {
        const msg = result.error ?? "Failed to queue background job.";
        setError(msg);
        notify({ tone: "error", title: "Queue failed", description: msg });
        return;
      }
      const created = result.data.job;
      setJobs((prev) =>
        [created, ...prev.filter((j) => j.id !== created.id)].slice(0, 6)
      );
      if (created.status === "queued" || created.status === "running") {
        setNotice(`Queued background check (${created.id.slice(0, 8)}).`);
        scheduleJobPoll(created.id);
      } else if (created.status === "completed") {
        setNotice(`Completed ${workflowCode} cleanly.`);
        notify({
          tone: "success",
          title: "Background check completed",
          description: workflowCode,
        });
        router.refresh();
      } else {
        const msg = created.error_message ?? "Background check failed.";
        setError(msg);
        notify({
          tone: "error",
          title: "Background check failed",
          description: msg,
        });
        router.refresh();
      }
    } finally {
      setBusyCode(null);
    }
  }

  async function retryJob(jobId: string) {
    if (retryingJobId) return;
    setRetryingJobId(jobId);
    try {
      const res = await safeFetchJson<{ job?: BackgroundJobRecord }>(
        `/api/jobs/${encodeURIComponent(jobId)}`,
        { method: "POST" }
      );
      if (res.ok && res.data?.job) {
        const updated = res.data.job;
        setJobs((prev) =>
          [updated, ...prev.filter((j) => j.id !== updated.id)].slice(0, 6)
        );
        notify({
          tone: updated.status === "completed" ? "success" : "error",
          title:
            updated.status === "completed"
              ? "Job retry succeeded"
              : "Job retry failed",
          description: updated.error_message ?? undefined,
        });
        router.refresh();
      }
    } finally {
      setRetryingJobId(null);
    }
  }

  const failedRuns = useMemo(
    () => initialRuns.filter((r) => r.status === "failed"),
    [initialRuns]
  );

  const filteredRuns = useMemo(() => {
    if (runFilter === "all") return initialRuns;
    return initialRuns.filter((r) => r.status === runFilter);
  }, [initialRuns, runFilter]);

  async function toggleWorkflow(workflowCode: string, nextEnabled: boolean) {
    if (busyCode) return;
    setError(null);
    setNotice(null);
    setBusyCode(workflowCode);
    const snapshot = configs;
    setConfigs((prev) =>
      prev.map((c) =>
        c.workflow_code === workflowCode ? { ...c, is_enabled: nextEnabled } : c
      )
    );
    try {
      const result = await safeFetchJson<{ config?: AutomationConfig }>(
        "/api/automations",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workflowCode, isEnabled: nextEnabled }),
        }
      );
      if (!result.ok || !result.data?.config) {
        setConfigs(snapshot);
        const msg = result.error ?? "Could not update workflow setting.";
        setError(msg);
        notify({
          tone: "error",
          title: "Workflow update failed",
          description: msg,
        });
        return;
      }
      const updated = result.data.config;
      setConfigs((prev) =>
        prev.map((c) => (c.workflow_code === workflowCode ? updated : c))
      );
      const msg = `${updated.name || workflowCode} ${nextEnabled ? "enabled" : "paused"}.`;
      setNotice(msg);
      notify({ tone: "success", title: msg });
      router.refresh();
    } finally {
      setBusyCode(null);
    }
  }

  async function runWorkflowNow(workflowCode: string) {
    if (busyCode) return;
    setError(null);
    setNotice(null);
    setBusyCode(workflowCode);
    try {
      const result = await safeFetchJson<{ ok?: boolean }>("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workflowCode }),
      });
      if (!result.ok) {
        const msg = result.error ?? "Workflow check failed.";
        setError(msg);
        notify({ tone: "error", title: "Execution failed", description: msg });
        return;
      }
      const msg = `${workflowCode} executed cleanly.`;
      setNotice(msg);
      notify({ tone: "success", title: "Workflow completed", description: msg });
      router.refresh();
    } finally {
      setBusyCode(null);
    }
  }

  const enabledCount = configs.filter((c) => c.is_enabled).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="heading-4 text-white">Automations</h1>
          <Badge tone={n8nConfigured ? "green" : "amber"}>
            {n8nConfigured ? "Connected" : "Webhook Unset"}
          </Badge>
          <Badge tone="neutral">
            Active:{" "}
            <span className="font-mono">
              {enabledCount}/{configs.length}
            </span>
          </Badge>
        </div>
      </div>

      {!n8nConfigured ? (
        <InlineAlert
          tone="warning"
          title="Automation Webhook Not Connected"
          message="Configure the automation webhook secret in environment settings before enabling external workflow triggers."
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
          <Card
            key={wf.id}
            interactive
            className="flex flex-col justify-between gap-3"
          >
            <div className="space-y-2.5">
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

                {canManage ? (
                  <div className="flex items-center gap-2">
                    <span className="caption-5 text-neutral-400">
                      {wf.is_enabled ? "Enabled" : "Paused"}
                    </span>
                    <Switch
                      checked={wf.is_enabled}
                      disabled={busyCode === wf.workflow_code}
                      ariaLabel={`Toggle ${wf.workflow_code}`}
                      onCheckedChange={(next) =>
                        void toggleWorkflow(wf.workflow_code, next)
                      }
                    />
                  </div>
                ) : (
                  <Badge tone={wf.is_enabled ? "green" : "amber"}>
                    {wf.is_enabled ? "Enabled" : "Paused"}
                  </Badge>
                )}
              </div>

              <p className="body-6 text-neutral-400">{wf.description}</p>
            </div>

            <div className="space-y-2.5">
              <SurfaceTile className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="caption-4 text-neutral-300">
                    {wf.schedule_label}
                  </p>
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

              {canManage && RUNNABLE_WORKFLOWS.has(wf.workflow_code) ? (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyCode === wf.workflow_code || !wf.is_enabled}
                    onClick={() =>
                      void queueWorkflowBackground(wf.workflow_code)
                    }
                  >
                    Queue Background
                  </Button>
                  <Button
                    size="sm"
                    variant="accent"
                    disabled={busyCode === wf.workflow_code || !wf.is_enabled}
                    onClick={() => void runWorkflowNow(wf.workflow_code)}
                  >
                    <Play size={14} />
                    {busyCode === wf.workflow_code
                      ? "Running..."
                      : wf.last_status === "failed"
                        ? "Retry Check"
                        : "Run Check Now"}
                  </Button>
                </div>
              ) : null}
            </div>
          </Card>
        ))}
      </div>

      {jobs.length > 0 ? (
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="title-4 text-white">Queued Background Tasks</h2>
            <span className="font-mono text-xs tabular-nums text-neutral-400">
              {jobs.length} recent
            </span>
          </div>
          <div className="space-y-2">
            {jobs.map((job) => (
              <SurfaceTile
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-white">
                      {String(job.payload.workflowCode ?? job.job_type)}
                    </span>
                    <Badge
                      tone={
                        job.status === "completed"
                          ? "green"
                          : job.status === "failed"
                            ? "red"
                            : "blue"
                      }
                    >
                      {formatLabel(job.status)} · {job.progress}%
                    </Badge>
                  </div>
                  <p className="caption-5 text-neutral-400">
                    ID {job.id.slice(0, 8)} · Attempts {job.attempts}/
                    {job.max_attempts}
                    {job.error_message ? ` · ${job.error_message}` : ""}
                  </p>
                </div>
                {job.status === "failed" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={retryingJobId === job.id}
                    onClick={() => void retryJob(job.id)}
                  >
                    {retryingJobId === job.id ? "Retrying..." : "Retry"}
                  </Button>
                ) : null}
              </SurfaceTile>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Lightning size={18} className="text-blue-400" />
            <h2 className="title-3 text-white">Recent Execution History</h2>
          </div>
          <SegmentedTabs<"all" | "success" | "failed">
            value={runFilter}
            onChange={setRunFilter}
            items={[
              { value: "all", label: "All", count: initialRuns.length },
              {
                value: "success",
                label: "Success",
                count: initialRuns.filter((r) => r.status === "success").length,
              },
              {
                value: "failed",
                label: "Failed",
                count: failedRuns.length,
              },
            ]}
          />
        </div>

        {filteredRuns.length === 0 ? (
          <EmptyState
            icon={<Clock size={20} />}
            title="No matching automation runs"
            description="Import the SAI workflows into n8n or trigger a manual check above to see execution records here."
          />
        ) : (
          <div className="space-y-2">
            {filteredRuns.map((run) => {
              const expanded = expandedRunId === run.id;
              return (
                <SurfaceTile key={run.id} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedRunId(expanded ? null : run.id)
                      }
                      className="flex min-w-0 items-center gap-2 text-left cursor-pointer"
                    >
                      {expanded ? (
                        <CaretDown size={13} className="text-neutral-400" />
                      ) : (
                        <CaretRight size={13} className="text-neutral-400" />
                      )}
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-white">
                            {run.workflow_code}
                          </span>
                          <Badge tone="neutral">{run.trigger_source}</Badge>
                        </div>
                        <p className="caption-5 text-neutral-400">
                          {formatISTDateTime(run.created_at)}
                          {run.error_message
                            ? ` · Error: ${run.error_message}`
                            : ""}
                        </p>
                      </div>
                    </button>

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
                  </div>

                  {expanded ? (
                    <pre className="overflow-x-auto rounded-lg border border-[#313131] bg-[#181818] p-2.5 font-mono text-xs text-neutral-300">
                      {JSON.stringify(
                        {
                          idempotencyKey: run.idempotency_key,
                          summary: run.summary,
                          error: run.error_message,
                        },
                        null,
                        2
                      )}
                    </pre>
                  ) : null}
                </SurfaceTile>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
