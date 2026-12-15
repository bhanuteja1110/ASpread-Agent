import type { SupabaseClient } from "@supabase/supabase-js";
import { isOverdue } from "@/lib/domain/dates";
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
  whatsappVerified: boolean;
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
  overdueProjectList: Project[];
  urgentTaskList: Task[];
  teamWorkload: TeamWorkloadRow[];
  recentActivity: ActionLog[];
  pendingApprovals: Approval[];
  automationHealth: AutomationHealthSummary;
}

export async function getOverviewSnapshot(
  db: SupabaseClient,
  actor: AuthenticatedActor
): Promise<OverviewSnapshot> {
  const isManagerUp =
    actor.role === "owner" ||
    actor.role === "admin" ||
    actor.role === "manager";

  const [
    projectsRes,
    allOrgTasksRes,
    taskAssigneesRes,
    membersRes,
    waContactsRes,
    activityRes,
    approvalsRes,
    autoConfigsRes,
    autoRunsRes,
  ] = await Promise.all([
    db
      .from("projects")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .order("deadline_at", { ascending: true, nullsFirst: false }),
    db
      .from("tasks")
      .select("*")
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
      .from("whatsapp_contacts")
      .select("user_id, phone_e164, is_verified")
      .eq("organization_id", actor.organizationId),
    isManagerUp
      ? db
          .from("action_logs")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .order("created_at", { ascending: false })
          .limit(12)
      : db
          .from("action_logs")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .eq("actor_user_id", actor.userId)
          .order("created_at", { ascending: false })
          .limit(12),
    actor.role === "owner" || actor.role === "admin"
      ? db
          .from("approvals")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
      : db
          .from("approvals")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .eq("status", "pending")
          .eq("requested_by", actor.userId)
          .order("created_at", { ascending: false }),
    db
      .from("automation_configs")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .order("workflow_code", { ascending: true }),
    isManagerUp
      ? db
          .from("automation_runs")
          .select("*")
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
  const waContacts = (waContactsRes.data ?? []) as Array<{
    user_id: string | null;
    phone_e164: string;
    is_verified: boolean;
  }>;
  const recentActivity = (activityRes.data ?? []) as ActionLog[];
  const pendingApprovals = (approvalsRes.data ?? []) as Approval[];
  const autoConfigs = (autoConfigsRes.data ?? []) as AutomationConfig[];
  const autoRuns = (autoRunsRes.data ?? []) as AutomationRun[];

  const profileMap = new Map(profiles.map((p) => [p.id, p]));
  const waMap = new Map(
    waContacts
      .filter((w) => w.user_id)
      .map((w) => [w.user_id as string, w])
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
    const wa = waMap.get(m.user_id);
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
      whatsappVerified: Boolean(wa?.is_verified),
      phoneE164: wa?.phone_e164 ?? profile?.phone_e164 ?? null,
    };
  });

  const enabledWorkflows = autoConfigs.filter((c) => c.is_enabled).length;
  const recentFailures = autoRuns.filter((r) => r.status === "failed").length;
  const lastRunAt = autoRuns[0]?.created_at ?? null;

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
    teamWorkload,
    recentActivity,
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
