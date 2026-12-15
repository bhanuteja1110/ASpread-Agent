import type { SupabaseClient } from "@supabase/supabase-js";
import { isOverdue } from "@/lib/domain/dates";
import { createCorrelationId, recordPerfSample } from "@/lib/perf/metrics";
import type {
  ActionLog,
  Approval,
  AuthenticatedActor,
  AutomationConfig,
  AutomationRun,
  MemberRole,
  Project,
  Task,
} from "@/lib/domain/types";

export interface TeamWorkloadRow {
  userId: string;
  fullName: string;
  email: string;
  role: MemberRole;
  jobTitle: string | null;
  isActive: boolean;
  openTasks: number;
  overdueTasks: number;
  completedTasks: number;
  telegramVerified: boolean;
  telegramUsername: string | null;
  telegramChatId: string | null;
  phoneE164: string | null;
}

export interface AutomationHealthSummary {
  totalWorkflows: number;
  enabledWorkflows: number;
  recentFailures: number;
  lastRunAt: string | null;
  configs: AutomationConfig[];
  recentRuns: AutomationRun[];
}

export interface OverviewTaskSummary {
  id: string;
  status: Task["status"];
  priority: Task["priority"];
  due_at: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface OverviewProjectSummary {
  id: string;
  status: Project["status"];
  deadline_at: string | null;
  created_at: string;
}

export interface OverviewSnapshot {
  metrics: {
    activeProjects: number;
    totalProjects: number;
    totalTasks: number;
    pendingTasks: number;
    overdueTasks: number;
    completedTasks: number;
    blockedTasks: number;
    pendingApprovals: number;
  };
  taskSummaries: OverviewTaskSummary[];
  projectSummaries: OverviewProjectSummary[];
  overdueProjectList: Project[];
  urgentTaskList: Task[];
  teamWorkload: TeamWorkloadRow[];
  recentActivity: ActionLog[];
  recentAiActions: ActionLog[];
  pendingApprovals: Approval[];
  automationHealth: AutomationHealthSummary;
}

export async function getOverviewSnapshot(
  db: SupabaseClient,
  actor: AuthenticatedActor
): Promise<OverviewSnapshot> {
  const t0 = performance.now();
  const isManagerUp =
    actor.role === "owner" ||
    actor.role === "admin" ||
    actor.role === "manager";

  const [
    projectsRes,
    allOrgTasksRes,
    taskAssigneesRes,
    membersRes,
    tgContactsRes,
    activityRes,
    approvalsRes,
    autoConfigsRes,
    autoRunsRes,
  ] = await Promise.all([
    db
      .from("projects")
      .select(
        "id, organization_id, name, client_name, owner_user_id, status, start_date, deadline_at, created_by, created_at, updated_at"
      )
      .eq("organization_id", actor.organizationId)
      .order("deadline_at", { ascending: true, nullsFirst: false }),
    db
      .from("tasks")
      .select(
        "id, organization_id, project_id, title, status, priority, primary_assignee_id, created_by, due_at, completed_at, blocker_reason, created_at, updated_at"
      )
      .eq("organization_id", actor.organizationId)
      .order("due_at", { ascending: true, nullsFirst: false }),
    isManagerUp
      ? Promise.resolve({ data: [] })
      : db
          .from("task_assignees")
          .select("task_id")
          .eq("organization_id", actor.organizationId)
          .eq("user_id", actor.userId),
    db
      .from("memberships")
      .select("user_id, role, is_active")
      .eq("organization_id", actor.organizationId),
    db
      .from("telegram_contacts")
      .select("user_id, telegram_chat_id, telegram_username, is_verified")
      .eq("organization_id", actor.organizationId),
    isManagerUp
      ? db
          .from("action_logs")
          .select(
            "id, organization_id, actor_user_id, actor_channel, action_name, entity_type, entity_id, status, created_at"
          )
          .eq("organization_id", actor.organizationId)
          .order("created_at", { ascending: false })
          .limit(12)
      : db
          .from("action_logs")
          .select(
            "id, organization_id, actor_user_id, actor_channel, action_name, entity_type, entity_id, status, created_at"
          )
          .eq("organization_id", actor.organizationId)
          .eq("actor_user_id", actor.userId)
          .order("created_at", { ascending: false })
          .limit(12),
    actor.role === "owner" || actor.role === "admin"
      ? db
          .from("approvals")
          .select(
            "id, organization_id, action_type, title, description, requested_by, status, created_at"
          )
          .eq("organization_id", actor.organizationId)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
      : db
          .from("approvals")
          .select(
            "id, organization_id, action_type, title, description, requested_by, status, created_at"
          )
          .eq("organization_id", actor.organizationId)
          .eq("status", "pending")
          .eq("requested_by", actor.userId)
          .order("created_at", { ascending: false }),
    db
      .from("automation_configs")
      .select(
        "id, organization_id, workflow_code, name, trigger_type, schedule_label, is_enabled, last_run_at, last_status"
      )
      .eq("organization_id", actor.organizationId)
      .order("workflow_code", { ascending: true }),
    isManagerUp
      ? db
          .from("automation_runs")
          .select("id, workflow_code, status, created_at")
          .eq("organization_id", actor.organizationId)
          .order("created_at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
  ]);

  const members = (membersRes.data ?? []) as Array<{
    user_id: string;
    role: MemberRole;
    is_active: boolean;
  }>;
  const memberIds = Array.from(new Set(members.map((m) => m.user_id)));

  const profilesRes =
    memberIds.length > 0
      ? await db
          .from("profiles")
          .select("id, full_name, email, job_title, phone_e164")
          .in("id", memberIds)
      : { data: [] };

  const projects = (projectsRes.data ?? []) as Project[];
  const rawTasks = (allOrgTasksRes.data ?? []) as Task[];
  const assignedTaskIds = new Set(
    (taskAssigneesRes.data ?? []).map((a: { task_id: string }) => a.task_id)
  );

  // Member isolation including multi-assignee task_assignees
  const tasks = isManagerUp
    ? rawTasks
    : rawTasks.filter(
        (t) =>
          t.primary_assignee_id === actor.userId ||
          t.created_by === actor.userId ||
          assignedTaskIds.has(t.id)
      );

  const profiles = (profilesRes.data ?? []) as Array<{
    id: string;
    full_name: string;
    email: string;
    job_title: string | null;
    phone_e164: string | null;
  }>;
  const tgContacts = (tgContactsRes.data ?? []) as Array<{
    user_id: string | null;
    telegram_chat_id: string | null;
    telegram_username: string | null;
    is_verified: boolean;
  }>;
  const recentActivity = (activityRes.data ?? []) as ActionLog[];
  const pendingApprovals = (approvalsRes.data ?? []) as Approval[];
  const autoConfigs = (autoConfigsRes.data ?? []) as AutomationConfig[];
  const autoRuns = (autoRunsRes.data ?? []) as AutomationRun[];

  const profileMap = new Map(profiles.map((p) => [p.id, p]));
  const tgMap = new Map(
    tgContacts
      .filter((t) => t.user_id)
      .map((t) => [t.user_id as string, t])
  );

  const now = new Date();
  const activeProjects = projects.filter((p) => p.status === "active").length;
  const completedTasks = tasks.filter((t) => t.status === "done").length;
  const blockedTasks = tasks.filter((t) => t.status === "blocked").length;
  const pendingTasks = tasks.filter((t) => t.status !== "done").length;
  const overdueTasks = tasks.filter((t) =>
    isOverdue(t.due_at, t.status, now)
  ).length;

  const overdueProjectList = projects
    .filter((p) => isOverdue(p.deadline_at, p.status, now))
    .slice(0, 5);

  const urgentTaskList = tasks
    .filter(
      (t) =>
        t.status !== "done" &&
        (isOverdue(t.due_at, t.status, now) ||
          t.status === "blocked" ||
          t.priority === "urgent")
    )
    .slice(0, 6);

  const teamWorkload: TeamWorkloadRow[] = members.map((m) => {
    const profile = profileMap.get(m.user_id);
    const tg = tgMap.get(m.user_id);
    const memberTasks = tasks.filter((t) => t.primary_assignee_id === m.user_id);
    return {
      userId: m.user_id,
      fullName: profile?.full_name ?? "Studio Member",
      email: profile?.email ?? "",
      role: m.role,
      jobTitle: profile?.job_title ?? null,
      isActive: m.is_active,
      openTasks: memberTasks.filter((t) => t.status !== "done").length,
      overdueTasks: memberTasks.filter((t) =>
        isOverdue(t.due_at, t.status, now)
      ).length,
      completedTasks: memberTasks.filter((t) => t.status === "done").length,
      telegramVerified: Boolean(tg?.is_verified),
      telegramUsername: tg?.telegram_username ?? null,
      telegramChatId: tg?.telegram_chat_id ?? null,
      phoneE164: profile?.phone_e164 ?? null,
    };
  });

  const enabledWorkflows = autoConfigs.filter((c) => c.is_enabled).length;
  const recentFailures = autoRuns.filter((r) => r.status === "failed").length;
  const lastRunAt = autoRuns[0]?.created_at ?? null;

  recordPerfSample({
    requestId: createCorrelationId("ov"),
    category: "db",
    operation: "overview_snapshot",
    durationMs: performance.now() - t0,
    ok: true,
  });

  return {
    metrics: {
      activeProjects,
      totalProjects: projects.length,
      totalTasks: tasks.length,
      pendingTasks,
      overdueTasks,
      completedTasks,
      blockedTasks,
      pendingApprovals: pendingApprovals.length,
    },
    overdueProjectList,
    urgentTaskList,
    taskSummaries: tasks.map((t) => ({
      id: t.id,
      status: t.status,
      priority: t.priority,
      due_at: t.due_at,
      created_at: t.created_at,
      completed_at: t.completed_at,
    })),
    projectSummaries: projects.map((p) => ({
      id: p.id,
      status: p.status,
      deadline_at: p.deadline_at,
      created_at: p.created_at,
    })),
    teamWorkload,
    recentActivity,
    recentAiActions: recentActivity
      .filter(
        (a) =>
          a.actor_channel === "ai_assistant" ||
          a.action_name.startsWith("ai_tool.")
      )
      .slice(0, 6),
    pendingApprovals,
    automationHealth: {
      totalWorkflows: autoConfigs.length,
      enabledWorkflows,
      recentFailures,
      lastRunAt,
      configs: autoConfigs,
      recentRuns: autoRuns,
    },
  };
}
