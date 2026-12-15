"use client";

import { useMemo, useState } from "react";
import {
  CalendarBlank,
  CheckCircle,
  Clock,
  FolderSimple,
  ListChecks,
  Warning,
} from "@phosphor-icons/react";
import type {
  OverviewProjectSummary,
  OverviewTaskSummary,
} from "@/lib/db/queries";
import { isOverdue } from "@/lib/domain/dates";
import { Card, SegmentedTabs, SurfaceTile } from "@/components/ui/primitives";
import {
  CompletionRingChart,
  HorizontalDistributionChart,
} from "@/components/ui/charts";

type DateWindow = "all" | "7d" | "30d";

export function OverviewAnalyticsClient({
  taskSummaries,
  projectSummaries,
}: {
  taskSummaries: OverviewTaskSummary[];
  projectSummaries: OverviewProjectSummary[];
}) {
  const [windowFilter, setWindowFilter] = useState<DateWindow>("all");

  const stats = useMemo(() => {
    const now = new Date();
    const cutoffMs =
      windowFilter === "7d"
        ? now.getTime() - 7 * 24 * 60 * 60 * 1000
        : windowFilter === "30d"
          ? now.getTime() - 30 * 24 * 60 * 60 * 1000
          : 0;

    const tasks =
      cutoffMs > 0
        ? taskSummaries.filter(
            (t) => new Date(t.created_at).getTime() >= cutoffMs
          )
        : taskSummaries;

    const projects =
      cutoffMs > 0
        ? projectSummaries.filter(
            (p) => new Date(p.created_at).getTime() >= cutoffMs
          )
        : projectSummaries;

    const activeProjects = projects.filter((p) => p.status === "active").length;
    const totalProjects = projects.length;
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === "done").length;
    const pendingTasks = tasks.filter((t) => t.status !== "done").length;
    const blockedTasks = tasks.filter((t) => t.status === "blocked").length;
    const urgentTasks = tasks.filter(
      (t) => t.status !== "done" && t.priority === "urgent"
    ).length;
    const overdueTasks = tasks.filter((t) =>
      isOverdue(t.due_at, t.status, now)
    ).length;

    const todoCount = tasks.filter((t) => t.status === "todo").length;
    const inProgressCount = tasks.filter(
      (t) => t.status === "in_progress"
    ).length;
    const inReviewCount = tasks.filter((t) => t.status === "in_review").length;

    return {
      activeProjects,
      totalProjects,
      totalTasks,
      completedTasks,
      pendingTasks,
      blockedTasks,
      urgentTasks,
      overdueTasks,
      todoCount,
      inProgressCount,
      inReviewCount,
    };
  }, [taskSummaries, projectSummaries, windowFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarBlank size={16} className="text-blue-400" />
          <span className="title-4 text-white">Operational Pulse</span>
        </div>
        <SegmentedTabs<DateWindow>
          value={windowFilter}
          onChange={setWindowFilter}
          items={[
            { value: "all", label: "All Time" },
            { value: "30d", label: "Last 30 Days" },
            { value: "7d", label: "Last 7 Days" },
          ]}
        />
      </div>

      {/* KPI Metrics Row */}
      <section
        aria-label="Operational Metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
      >
        <KpiTile
          label="Active Projects"
          value={stats.activeProjects}
          hint={`${stats.totalProjects} total in scope`}
          icon={<FolderSimple size={18} className="text-blue-400" />}
        />
        <KpiTile
          label="Total Tasks"
          value={stats.totalTasks}
          hint={`${stats.blockedTasks} blocked right now`}
          icon={<ListChecks size={18} className="text-neutral-300" />}
        />
        <KpiTile
          label="Pending Tasks"
          value={stats.pendingTasks}
          hint={`${stats.urgentTasks} urgent priority`}
          icon={<Clock size={18} className="text-amber-400" />}
        />
        <KpiTile
          label="Overdue Tasks"
          value={stats.overdueTasks}
          hint="Past UTC deadline"
          tone={stats.overdueTasks > 0 ? "red" : "neutral"}
          icon={<Warning size={18} className="text-red-400" />}
        />
        <KpiTile
          label="Completed Tasks"
          value={stats.completedTasks}
          hint="Marked done"
          icon={<CheckCircle size={18} className="text-emerald-400" />}
        />
      </section>

      {/* Real-Data Visual Analytics Row */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card interactive className="flex flex-col justify-between gap-4 lg:col-span-2">
          <div className="space-y-1">
            <h2 className="title-3 text-white">Completion Health</h2>
            <p className="caption-5 text-neutral-400">
              Live task throughput derived from Supabase records.
            </p>
          </div>
          <CompletionRingChart
            completed={stats.completedTasks}
            total={stats.totalTasks}
            label={`${stats.completedTasks} of ${stats.totalTasks} tasks finished`}
            sublabel={`${stats.pendingTasks} open · ${stats.overdueTasks} overdue · ${stats.blockedTasks} blocked`}
          />
          <div className="grid grid-cols-3 gap-2">
            <SurfaceTile className="py-2">
              <p className="caption-5 text-neutral-400">On Track</p>
              <p className="title-4 font-mono tabular-nums text-emerald-400">
                {Math.max(0, stats.pendingTasks - stats.overdueTasks - stats.blockedTasks)}
              </p>
            </SurfaceTile>
            <SurfaceTile className="py-2">
              <p className="caption-5 text-neutral-400">Urgent</p>
              <p className="title-4 font-mono tabular-nums text-amber-400">
                {stats.urgentTasks}
              </p>
            </SurfaceTile>
            <SurfaceTile className="py-2">
              <p className="caption-5 text-neutral-400">Blocked</p>
              <p className="title-4 font-mono tabular-nums text-red-400">
                {stats.blockedTasks}
              </p>
            </SurfaceTile>
          </div>
        </Card>

        <Card interactive className="space-y-4 lg:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="title-3 text-white">Task Status Distribution</h2>
              <p className="caption-5 text-neutral-400">
                Active queue balance across execution stages.
              </p>
            </div>
          </div>

          <HorizontalDistributionChart
            emptyLabel="No tasks found in this date window."
            data={[
              {
                label: "To Do",
                value: stats.todoCount,
                tone: "neutral",
              },
              {
                label: "In Progress",
                value: stats.inProgressCount,
                tone: "blue",
              },
              {
                label: "In Review",
                value: stats.inReviewCount,
                tone: "amber",
              },
              {
                label: "Blocked",
                value: stats.blockedTasks,
                tone: "red",
              },
              {
                label: "Completed",
                value: stats.completedTasks,
                tone: "green",
              },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}

function KpiTile({
  label,
  value,
  hint,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: number;
  hint: string;
  icon: React.ReactNode;
  tone?: "neutral" | "red";
}) {
  return (
    <Card
      interactive
      className={
        tone === "red" ? "space-y-2 border-red-900/60" : "space-y-2"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="caption-4 text-neutral-400">{label}</span>
        <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#313131] bg-[#272727]">
          {icon}
        </div>
      </div>
      <p className="heading-4 font-mono tabular-nums text-white">{value}</p>
      <p className="caption-5 text-neutral-500">{hint}</p>
    </Card>
  );
}
