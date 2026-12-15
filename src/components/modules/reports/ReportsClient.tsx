"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChartBar,
  Copy,
  DownloadSimple,
  FileText,
  Plus,
} from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type { GeneratedReportRecord } from "@/lib/services/reports";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InlineAlert,
  SegmentedTabs,
  SurfaceTile,
} from "@/components/ui/primitives";
import { HorizontalDistributionChart } from "@/components/ui/charts";
import { useToast } from "@/components/ui/overlays";

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ReportsClient({
  initialReports,
  canGenerate,
}: {
  initialReports: GeneratedReportRecord[];
  canGenerate: boolean;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [reports, setReports] = useState(initialReports);
  const [typeFilter, setTypeFilter] = useState<"all" | "daily" | "weekly">(
    "all"
  );
  const [busyType, setBusyType] = useState<"daily" | "weekly" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (typeFilter === "all") return reports;
    return reports.filter((r) => r.report_type === typeFilter);
  }, [reports, typeFilter]);

  const latestReport = filtered[0] ?? reports[0] ?? null;
  const latestMetrics = (latestReport?.metrics ?? {}) as Record<string, number>;

  async function generateReport(reportType: "daily" | "weekly") {
    setError(null);
    setBusyType(reportType);
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportType }),
      });
      const data = (await res.json()) as {
        report?: GeneratedReportRecord;
        error?: string;
      };
      if (!res.ok || !data.report) {
        setError(data.error ?? "Failed to generate operational report.");
        notify({
          tone: "error",
          title: "Report failed",
          description: data.error,
        });
        return;
      }
      setReports((prev) => [data.report!, ...prev]);
      notify({
        tone: "success",
        title: `${formatLabel(reportType)} report generated`,
      });
      router.refresh();
    } finally {
      setBusyType(null);
    }
  }

  function exportCsv() {
    if (filtered.length === 0) return;
    const headers = [
      "report_id",
      "report_type",
      "created_at_ist",
      "active_projects",
      "open_tasks",
      "overdue_tasks",
      "blocked_tasks",
      "completed_tasks",
    ];
    const rows = filtered.map((r) => {
      const m = (r.metrics ?? {}) as Record<string, number>;
      return [
        r.id,
        r.report_type,
        formatISTDateTime(r.created_at),
        m.activeProjects ?? 0,
        m.openTasks ?? 0,
        m.overdueTasks ?? 0,
        m.blockedTasks ?? 0,
        m.completedTasks ?? 0,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",");
    });
    triggerDownload(
      `aspread-reports-${new Date().toISOString().slice(0, 10)}.csv`,
      [headers.join(","), ...rows].join("\n"),
      "text/csv;charset=utf-8"
    );
    notify({ tone: "success", title: "Exported CSV report summary" });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="heading-4 text-white">Operational Reports</h1>
          <p className="body-6 text-neutral-400">
            Daily and weekly summaries covering active projects, overdue tasks,
            blockers, leads, and team workload in IST.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filtered.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={exportCsv}>
              <DownloadSimple size={15} />
              Export CSV
            </Button>
          ) : null}
          {canGenerate ? (
            <>
              <Button
                variant="primary"
                size="sm"
                disabled={busyType !== null}
                onClick={() => void generateReport("daily")}
              >
                <Plus size={15} />
                {busyType === "daily" ? "Generating..." : "Daily Report"}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busyType !== null}
                onClick={() => void generateReport("weekly")}
              >
                <ChartBar size={15} />
                {busyType === "weekly" ? "Generating..." : "Weekly Report"}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs<"all" | "daily" | "weekly">
          value={typeFilter}
          onChange={setTypeFilter}
          items={[
            { value: "all", label: "All Reports", count: reports.length },
            {
              value: "daily",
              label: "Daily",
              count: reports.filter((r) => r.report_type === "daily").length,
            },
            {
              value: "weekly",
              label: "Weekly",
              count: reports.filter((r) => r.report_type === "weekly").length,
            },
          ]}
        />
      </div>

      {latestReport ? (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="title-3 text-white">
                Latest Report Snapshot Comparison
              </h2>
              <p className="caption-5 text-neutral-400">
                {formatLabel(latestReport.report_type)} metrics captured at{" "}
                {formatISTDateTime(latestReport.created_at)}
              </p>
            </div>
            <Badge tone="blue">{formatLabel(latestReport.report_type)}</Badge>
          </div>

          <HorizontalDistributionChart
            data={[
              {
                label: "Active Projects",
                value: latestMetrics.activeProjects ?? 0,
                tone: "blue",
              },
              {
                label: "Open Tasks",
                value: latestMetrics.openTasks ?? 0,
                tone: "amber",
              },
              {
                label: "Overdue Tasks",
                value: latestMetrics.overdueTasks ?? 0,
                tone: "red",
              },
              {
                label: "Completed Tasks",
                value: latestMetrics.completedTasks ?? 0,
                tone: "green",
              },
            ]}
          />
        </Card>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon={<FileText size={20} />}
          title="No operational reports match"
          description="Generate a daily or weekly report above, or ask the AI Assistant to prepare today's business report."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((report) => {
            const metrics = (report.metrics ?? {}) as Record<string, number>;
            return (
              <Card key={report.id} interactive className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="blue">{formatLabel(report.report_type)}</Badge>
                    <span className="caption-4 text-neutral-400">
                      Generated {formatISTDateTime(report.created_at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="neutral">
                      Active Projects: {metrics.activeProjects ?? 0}
                    </Badge>
                    <Badge tone="amber">
                      Open Tasks: {metrics.openTasks ?? 0}
                    </Badge>
                    <Badge
                      tone={(metrics.overdueTasks ?? 0) > 0 ? "red" : "green"}
                    >
                      Overdue: {metrics.overdueTasks ?? 0}
                    </Badge>
                    <Button
                      size="xsm"
                      variant="ghost"
                      onClick={() => {
                        triggerDownload(
                          `aspread-${report.report_type}-report-${report.created_at.slice(0, 10)}.md`,
                          report.summary_markdown,
                          "text/markdown;charset=utf-8"
                        );
                        notify({
                          tone: "success",
                          title: "Downloaded Markdown report",
                        });
                      }}
                    >
                      <DownloadSimple size={13} />
                      MD
                    </Button>
                    <Button
                      size="xsm"
                      variant="ghost"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          report.summary_markdown
                        );
                        notify({
                          tone: "success",
                          title: "Copied report summary",
                        });
                      }}
                    >
                      <Copy size={13} />
                      Copy
                    </Button>
                  </div>
                </div>

                <SurfaceTile>
                  <pre className="whitespace-pre-wrap font-mono text-xs leading-5 text-neutral-200">
                    {report.summary_markdown}
                  </pre>
                </SurfaceTile>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
