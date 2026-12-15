import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "@/lib/auth/permissions";
import { AuthError } from "@/lib/auth/session";
import {
  formatISTDateTime,
  getISTDateKey,
  getISTDayBoundsUtc,
  isOverdue,
} from "@/lib/domain/dates";
import type { AuthenticatedActor, ClientLead, Project, Task } from "@/lib/domain/types";
import { recordActionLog } from "@/lib/services/audit";

export interface GeneratedReportRecord {
  id: string;
  organization_id: string;
  report_type: "daily" | "weekly" | "custom";
  period_start_utc: string;
  period_end_utc: string;
  summary_markdown: string;
  metrics: Record<string, unknown>;
  generated_by: string | null;
  created_at: string;
}

export async function generateOperationalReport(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  reportType: "daily" | "weekly" | "custom" = "daily",
  channel: "web" | "ai_assistant" | "telegram" | "n8n" = "web"
): Promise<GeneratedReportRecord> {
  if (!hasPermission(actor.role, "reports:generate")) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: "report.generate",
      status: "denied",
      errorMessage: `Role ${actor.role} cannot generate reports`,
    });
    throw new AuthError("Permission denied to generate reports", 403);
  }

  const todayKey = getISTDateKey();
  const bounds = getISTDayBoundsUtc(todayKey);
  const startDate = new Date(bounds.startUtc);
  if (reportType === "weekly") {
    startDate.setUTCDate(startDate.getUTCDate() - 6);
  }
  const periodStartUtc = startDate.toISOString();
  const periodEndUtc = bounds.endUtc;

  const [projectsRes, tasksRes, leadsRes, approvalsRes, membershipsRes] =
    await Promise.all([
      db
        .from("projects")
        .select("id, status, deadline_at")
        .eq("organization_id", actor.organizationId),
      db
        .from("tasks")
        .select("id, title, status, due_at, completed_at, primary_assignee_id")
        .eq("organization_id", actor.organizationId),
      db
        .from("client_leads")
        .select("id, status")
        .eq("organization_id", actor.organizationId),
      db
        .from("approvals")
        .select("id")
        .eq("organization_id", actor.organizationId)
        .eq("status", "pending"),
      db
        .from("memberships")
        .select("user_id")
        .eq("organization_id", actor.organizationId),
    ]);

  const projects = (projectsRes.data ?? []) as Project[];
  const tasks = (tasksRes.data ?? []) as Task[];
  const leads = (leadsRes.data ?? []) as ClientLead[];
  const pendingApprovals = (approvalsRes.data ?? []).length;

  const orgMemberIds = Array.from(
    new Set([
      ...((membershipsRes.data ?? []) as Array<{ user_id?: string }>)
        .map((m) => m.user_id)
        .filter((id): id is string => Boolean(id)),
      ...tasks
        .map((t) => t.primary_assignee_id)
        .filter((id): id is string => Boolean(id)),
    ])
  );

  let profilesData: Array<{ id: string; full_name: string }> = [];
  if (orgMemberIds.length > 0) {
    const profileQuery = db.from("profiles").select("id, full_name") as unknown as {
      in?: (col: string, vals: string[]) => Promise<{ data: unknown[] | null }>;
      then?: Promise<{ data: unknown[] | null }>["then"];
    };
    const res =
      typeof profileQuery.in === "function"
        ? await profileQuery.in("id", orgMemberIds)
        : await (profileQuery as unknown as Promise<{ data: unknown[] | null }>);
    profilesData = (res.data ?? []) as Array<{ id: string; full_name: string }>;
  }

  const profileMap = new Map(profilesData.map((p) => [p.id, p.full_name]));

  const now = new Date();
  const activeProjects = projects.filter((p) => p.status === "active");
  const overdueProjects = projects.filter((p) =>
    isOverdue(p.deadline_at, p.status, now)
  );
  const overdueTasks = tasks.filter((t) => isOverdue(t.due_at, t.status, now));
  const blockedTasks = tasks.filter((t) => t.status === "blocked");
  const completedInPeriod = tasks.filter(
    (t) =>
      t.status === "done" &&
      t.completed_at &&
      t.completed_at >= periodStartUtc &&
      t.completed_at <= periodEndUtc
  );
  const openTasks = tasks.filter((t) => t.status !== "done");
  const activeLeads = leads.filter(
    (l) => l.status !== "won" && l.status !== "lost"
  );

  const workloadCounts = new Map<string, number>();
  for (const task of openTasks) {
    if (!task.primary_assignee_id) continue;
    const name = profileMap.get(task.primary_assignee_id) ?? "Assigned Member";
    workloadCounts.set(name, (workloadCounts.get(name) ?? 0) + 1);
  }

  const workloadLines =
    workloadCounts.size === 0
      ? "- No assigned open tasks."
      : Array.from(workloadCounts.entries())
          .map(([name, count]) => `- ${name}: ${count} open tasks`)
          .join("\n");

  const overdueTaskLines =
    overdueTasks.length === 0
      ? "- No overdue tasks."
      : overdueTasks
          .slice(0, 8)
          .map(
            (t) =>
              `- ${t.title} (Assignee: ${
                t.primary_assignee_id
                  ? profileMap.get(t.primary_assignee_id) ?? "Assigned"
                  : "Unassigned"
              })`
          )
          .join("\n");

  const summaryMarkdown = [
    `ASpread Studio ${reportType.toUpperCase()} Operations Report (${todayKey} IST)`,
    `Generated: ${formatISTDateTime(now)}`,
    "",
    `Projects: ${activeProjects.length} active / ${projects.length} total (${overdueProjects.length} overdue)`,
    `Tasks: ${openTasks.length} pending, ${overdueTasks.length} overdue, ${blockedTasks.length} blocked, ${completedInPeriod.length} completed in period`,
    `Client Leads: ${activeLeads.length} active enquiries (${leads.length} total)`,
    `Pending Owner Approvals: ${pendingApprovals}`,
    "",
    "Team Workload:",
    workloadLines,
    "",
    "Overdue Task Watchlist:",
    overdueTaskLines,
  ].join("\n");

  const metrics = {
    activeProjects: activeProjects.length,
    totalProjects: projects.length,
    overdueProjects: overdueProjects.length,
    openTasks: openTasks.length,
    overdueTasks: overdueTasks.length,
    blockedTasks: blockedTasks.length,
    completedInPeriod: completedInPeriod.length,
    activeLeads: activeLeads.length,
    pendingApprovals,
  };

  const { data, error } = await db
    .from("operational_reports")
    .insert({
      organization_id: actor.organizationId,
      report_type: reportType,
      period_start_utc: periodStartUtc,
      period_end_utc: periodEndUtc,
      summary_markdown: summaryMarkdown,
      metrics,
      generated_by: actor.userId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to save operational report");
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: channel,
    actionName: "report.generate",
    entityType: "operational_report",
    entityId: data.id,
    status: "success",
    inputSummary: { reportType },
    outputSummary: metrics,
  });

  return data as GeneratedReportRecord;
}
