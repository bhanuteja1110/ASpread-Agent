"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChartBar, FileText, Plus } from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type { GeneratedReportRecord } from "@/lib/services/reports";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InlineAlert,
  SurfaceTile,
} from "@/components/ui/primitives";

export function ReportsClient({
  initialReports,
  canGenerate,
}: {
  initialReports: GeneratedReportRecord[];
  canGenerate: boolean;
}) {
  const router = useRouter();
  const [reports, setReports] = useState(initialReports);
  const [busyType, setBusyType] = useState<"daily" | "weekly" | null>(null);
  const [error, setError] = useState<string | null>(null);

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
        return;
      }
      setReports((prev) => [data.report!, ...prev]);
      router.refresh();
    } finally {
      setBusyType(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="heading-4 text-white">Operational Reports</h1>
          <p className="body-6 text-neutral-400">
            Daily and weekly summaries covering active projects, overdue tasks,
            blockers, leads, and team workload in IST.
          </p>
        </div>
        {canGenerate ? (
          <div className="flex flex-wrap gap-2">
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
          </div>
        ) : null}
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}

      {reports.length === 0 ? (
        <EmptyState
          icon={<FileText size={20} />}
          title="No operational reports generated yet"
          description="Generate a daily or weekly report above, or ask the AI Assistant to prepare today's business report."
        />
      ) : (
        <div className="space-y-4">
          {reports.map((report) => {
            const metrics = (report.metrics ?? {}) as Record<string, number>;
            return (
              <Card key={report.id} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone="blue">{formatLabel(report.report_type)}</Badge>
                    <span className="caption-4 text-neutral-400">
                      Generated {formatISTDateTime(report.created_at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="neutral">
                      Active Projects: {metrics.activeProjects ?? 0}
                    </Badge>
                    <Badge tone="amber">
                      Open Tasks: {metrics.openTasks ?? 0}
                    </Badge>
                    <Badge tone={(metrics.overdueTasks ?? 0) > 0 ? "red" : "green"}>
                      Overdue: {metrics.overdueTasks ?? 0}
                    </Badge>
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
