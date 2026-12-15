import Link from "next/link";
import {
  ArrowRight,
  ChatText,
  CheckCircle,
  Clock,
  Lightning,
  Robot,
  ShieldWarning,
  UsersThree,
  Warning,
} from "@phosphor-icons/react/dist/ssr";
import { requireAuthenticatedActor } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { getOverviewSnapshot } from "@/lib/db/queries";
import { formatISTDate, formatISTDateTime } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import {
  Badge,
  buttonClasses,
  Card,
  EmptyState,
  ProgressBar,
  SurfaceTile,
} from "@/components/ui/primitives";
import { ApprovalDecisionButtons } from "@/components/modules/overview/ApprovalDecisionButtons";
import { OverviewAnalyticsClient } from "@/components/modules/overview/OverviewAnalyticsClient";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const actor = await requireAuthenticatedActor();
  const db =
    createSupabaseAdminClient() ?? (await createSupabaseServerClient());

  if (!db) {
    return null;
  }

  const snapshot = await getOverviewSnapshot(db, actor);
  const { automationHealth } = snapshot;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="heading-4 text-white">Studio Overview</h1>
            <Badge tone="blue">Asia/Kolkata IST</Badge>
          </div>
          <p className="body-6 text-neutral-400">
            Live project health, task workload, automation status, owner
            approvals, and recent operations for {actor.organizationName}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/assistant"
            className={buttonClasses({ variant: "accent", size: "sm" })}
          >
            <ChatText size={16} />
            Open AI Assistant
          </Link>
          <Link
            href="/tasks"
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            View All Tasks
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>

      {/* Interactive Date-Filtered KPI Row + Live Charts */}
      <OverviewAnalyticsClient
        taskSummaries={snapshot.taskSummaries}
        projectSummaries={snapshot.projectSummaries}
      />

      {/* Pending Owner Approvals Banner/Section */}
      {snapshot.pendingApprovals.length > 0 ? (
        <Card className="space-y-3 border-amber-800/60">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldWarning size={18} className="text-amber-400" />
              <h2 className="title-3 text-white">
                Pending Owner Approvals ({snapshot.pendingApprovals.length})
              </h2>
            </div>
            <Link
              href="/activity"
              className="caption-4 text-blue-400 hover:underline"
            >
              View audit trail
            </Link>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {snapshot.pendingApprovals.map((approval) => (
              <SurfaceTile key={approval.id} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="body-4 text-white">{approval.title}</span>
                  <Badge tone="amber">{formatLabel(approval.action_type)}</Badge>
                </div>
                <p className="body-6 text-neutral-400">{approval.description}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="caption-5 text-neutral-500">
                    Requested {formatISTDateTime(approval.created_at)}
                  </span>
                  {actor.role === "owner" ? (
                    <ApprovalDecisionButtons approvalId={approval.id} />
                  ) : (
                    <Badge tone="neutral">Awaiting Owner Decision</Badge>
                  )}
                </div>
              </SurfaceTile>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Team Workload */}
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UsersThree size={18} className="text-blue-400" />
              <h2 className="title-3 text-white">Team Workload</h2>
            </div>
            <Link href="/team" className="caption-4 text-blue-400 hover:underline">
              Manage team
            </Link>
          </div>

          {snapshot.teamWorkload.length === 0 ? (
            <EmptyState
              icon={<UsersThree size={20} />}
              title="No active members yet"
              description="Invite team members from the Team page to start assigning tasks and linking Telegram accounts."
            />
          ) : (
            <div className="space-y-2.5">
              {snapshot.teamWorkload.map((member) => {
                const totalMemberTasks = member.openTasks + member.completedTasks;
                return (
                  <SurfaceTile
                    key={member.userId}
                    interactive
                    className="space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="body-4 truncate text-white">
                            {member.fullName}
                          </p>
                          <Badge tone="neutral">
                            {formatLabel(member.role)}
                          </Badge>
                        </div>
                        <p className="caption-5 text-neutral-400">
                          {member.jobTitle ?? member.email}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="blue">{member.openTasks} open</Badge>
                        {member.overdueTasks > 0 ? (
                          <Badge tone="red">
                            {member.overdueTasks} overdue
                          </Badge>
                        ) : null}
                        <Badge
                          tone={member.telegramVerified ? "green" : "neutral"}
                        >
                          {member.telegramVerified
                            ? member.telegramChatId
                              ? "TG Linked"
                              : "TG Verified"
                            : "TG Unlinked"}
                        </Badge>
                      </div>
                    </div>

                    {totalMemberTasks > 0 ? (
                      <ProgressBar
                        value={member.completedTasks}
                        max={totalMemberTasks}
                        tone={member.overdueTasks > 0 ? "amber" : "green"}
                        label={`Completed ${member.completedTasks} of ${totalMemberTasks} tasks`}
                      />
                    ) : null}
                  </SurfaceTile>
                );
              })}
            </div>
          )}
        </Card>

        {/* Attention Queue: Overdue / Blocked / Urgent */}
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Warning size={18} className="text-amber-400" />
              <h2 className="title-3 text-white">Deadlines and Blockers</h2>
            </div>
            <Link
              href="/projects"
              className="caption-4 text-blue-400 hover:underline"
            >
              Inspect projects
            </Link>
          </div>

          {snapshot.urgentTaskList.length === 0 &&
          snapshot.overdueProjectList.length === 0 ? (
            <EmptyState
              icon={<CheckCircle size={20} />}
              title="No overdue items or blockers"
              description="All tracked studio projects and tasks are currently on schedule."
            />
          ) : (
            <div className="space-y-2">
              {snapshot.overdueProjectList.map((proj) => (
                <Link
                  key={proj.id}
                  href={`/projects/${proj.id}`}
                  className="block"
                >
                  <SurfaceTile
                    interactive
                    className="flex items-center justify-between gap-3 border-red-900/60 hover:border-red-500/60"
                  >
                    <div className="min-w-0">
                      <p className="body-4 truncate text-white">{proj.name}</p>
                      <p className="caption-5 text-neutral-400">
                        Project deadline {formatISTDate(proj.deadline_at)}
                      </p>
                    </div>
                    <Badge tone="red">Overdue Project</Badge>
                  </SurfaceTile>
                </Link>
              ))}
              {snapshot.urgentTaskList.map((task) => (
                <Link
                  key={task.id}
                  href={`/tasks/${task.id}`}
                  className="block"
                >
                  <SurfaceTile
                    interactive
                    className="flex items-center justify-between gap-3 hover:border-blue-500/40"
                  >
                    <div className="min-w-0">
                      <p className="body-4 truncate text-white">{task.title}</p>
                      <p className="caption-5 text-neutral-400">
                        Due {formatISTDate(task.due_at)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        task.status === "blocked"
                          ? "red"
                          : task.priority === "urgent"
                            ? "amber"
                            : "blue"
                      }
                    >
                      {formatLabel(task.status)}
                    </Badge>
                  </SurfaceTile>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Automation Health, Recent AI Actions & Recent Activity */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lightning size={18} className="text-blue-400" />
              <h2 className="title-3 text-white">Automation Health</h2>
            </div>
            <Link
              href="/automations"
              className="caption-4 text-blue-400 hover:underline"
            >
              Manage
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <SurfaceTile>
              <p className="caption-5 text-neutral-400">Active</p>
              <p className="title-3 font-mono tabular-nums text-white">
                {automationHealth.enabledWorkflows}/{automationHealth.totalWorkflows}
              </p>
            </SurfaceTile>
            <SurfaceTile>
              <p className="caption-5 text-neutral-400">Failures</p>
              <p
                className={`title-3 font-mono tabular-nums ${
                  automationHealth.recentFailures > 0
                    ? "text-red-400"
                    : "text-emerald-400"
                }`}
              >
                {automationHealth.recentFailures}
              </p>
            </SurfaceTile>
            <SurfaceTile>
              <p className="caption-5 text-neutral-400">Last Run</p>
              <p className="caption-5 text-white truncate">
                {automationHealth.lastRunAt
                  ? formatISTDateTime(automationHealth.lastRunAt)
                  : "Never"}
              </p>
            </SurfaceTile>
          </div>

          {automationHealth.configs.length === 0 ? (
            <p className="body-6 text-neutral-400">
              No automation configs found for this workspace yet.
            </p>
          ) : (
            <div className="space-y-1.5">
              {automationHealth.configs.slice(0, 5).map((cfg) => (
                <SurfaceTile
                  key={cfg.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <span className="font-mono text-xs truncate text-neutral-200">
                    {cfg.workflow_code}
                  </span>
                  <Badge
                    tone={
                      cfg.last_status === "failed"
                        ? "red"
                        : cfg.is_enabled
                          ? "green"
                          : "amber"
                    }
                  >
                    {cfg.last_status === "failed"
                      ? "Failed"
                      : cfg.is_enabled
                        ? "Enabled"
                        : "Paused"}
                  </Badge>
                </SurfaceTile>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Robot size={18} className="text-blue-400" />
              <h2 className="title-3 text-white">Recent AI Actions</h2>
            </div>
            <Link
              href="/assistant"
              className="caption-4 text-blue-400 hover:underline"
            >
              Open chat
            </Link>
          </div>

          {snapshot.recentAiActions.length === 0 ? (
            <EmptyState
              icon={<Robot size={20} />}
              title="No AI tool runs yet"
              description="Run commands in the AI Assistant to see tool calls verified and logged here."
            />
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {snapshot.recentAiActions.map((log) => (
                <SurfaceTile
                  key={log.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-mono text-xs truncate text-white">
                      {log.action_name}
                    </p>
                    <p className="caption-5 text-neutral-400">
                      {formatISTDateTime(log.created_at)}
                    </p>
                  </div>
                  <Badge
                    tone={
                      log.status === "success"
                        ? "green"
                        : log.status === "pending_approval"
                          ? "amber"
                          : "red"
                    }
                  >
                    {formatLabel(log.status)}
                  </Badge>
                </SurfaceTile>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock size={18} className="text-blue-400" />
              <h2 className="title-3 text-white">Recent Activity</h2>
            </div>
            <Link
              href="/activity"
              className="caption-4 text-blue-400 hover:underline"
            >
              Full audit log
            </Link>
          </div>

          {snapshot.recentActivity.length === 0 ? (
            <EmptyState
              icon={<Clock size={20} />}
              title="No recorded actions yet"
              description="Every task update, AI tool execution, Telegram dispatch, and automation event will appear here in IST."
            />
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {snapshot.recentActivity.map((log) => (
                <SurfaceTile
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs truncate text-white">
                        {log.action_name}
                      </span>
                      <Badge tone="neutral">
                        {formatLabel(log.actor_channel)}
                      </Badge>
                    </div>
                    <p className="caption-5 text-neutral-400">
                      {formatISTDateTime(log.created_at)}
                    </p>
                  </div>
                  <Badge
                    tone={
                      log.status === "success"
                        ? "green"
                        : log.status === "pending_approval"
                          ? "amber"
                          : "red"
                    }
                  >
                    {formatLabel(log.status)}
                  </Badge>
                </SurfaceTile>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
