import type { SupabaseClient } from "@supabase/supabase-js";
import { ZodError } from "zod";
import { resolveAIToolPermission } from "@/lib/auth/permissions";
import { AuthError } from "@/lib/auth/session";
import { listOrganizationTeamOptions, type TeamOption } from "@/lib/db/team-lookup";
import { formatISTDate, isOverdue } from "@/lib/domain/dates";
import { uuidSchema } from "@/lib/domain/schemas";
import type {
  AIPermission,
  AIToolName,
  AuthenticatedActor,
  Project,
  Task,
} from "@/lib/domain/types";
import { recordActionLog } from "@/lib/services/audit";
import { createLead, listLeads } from "@/lib/services/leads";
import {
  createProject,
  listProjects,
  updateProject,
} from "@/lib/services/projects";
import { scheduleReminder } from "@/lib/services/reminders";
import { generateOperationalReport } from "@/lib/services/reports";
import { createTask, listTasks, updateTask } from "@/lib/services/tasks";
import { searchKnowledge } from "@/lib/knowledge/retriever";
import { createCorrelationId, recordPerfSample } from "@/lib/perf/metrics";
import { aiToolSchemas } from "@/lib/tools/schemas";
import { sendTelegramMessage } from "@/lib/telegram/client";

export interface ToolExecutionContext {
  getPermRows: () => Promise<AIPermission[]>;
  getTeam: () => Promise<TeamOption[]>;
  getAllProjects: () => Promise<Project[]>;
  getAllTasks: () => Promise<Task[]>;
  invalidateProjects: () => void;
  invalidateTasks: () => void;
}

/** Create a per-turn in-memory lookup cache so multi-tool turns avoid duplicate DB queries. */
export function createToolExecutionContext(
  db: SupabaseClient,
  actor: AuthenticatedActor
): ToolExecutionContext {
  let permPromise: Promise<AIPermission[]> | null = null;
  let teamPromise: Promise<TeamOption[]> | null = null;
  let projectsPromise: Promise<Project[]> | null = null;
  let tasksPromise: Promise<Task[]> | null = null;

  return {
    getPermRows: () => {
      if (!permPromise) {
        permPromise = Promise.resolve(
          db
            .from("ai_permissions")
            .select("*")
            .eq("organization_id", actor.organizationId)
            .eq("role", actor.role)
        ).then(({ data }) => (data ?? []) as AIPermission[]);
      }
      return permPromise;
    },
    getTeam: () => {
      if (!teamPromise) {
        teamPromise = listOrganizationTeamOptions(db, actor.organizationId);
      }
      return teamPromise;
    },
    getAllProjects: () => {
      if (!projectsPromise) {
        projectsPromise = listProjects(db, actor);
      }
      return projectsPromise;
    },
    getAllTasks: () => {
      if (!tasksPromise) {
        tasksPromise = listTasks(db, actor);
      }
      return tasksPromise;
    },
    invalidateProjects: () => {
      projectsPromise = null;
    },
    invalidateTasks: () => {
      tasksPromise = null;
    },
  };
}

export interface ToolExecutionResult {
  toolName: AIToolName;
  ok: boolean;
  status: "success" | "denied" | "failed" | "pending_approval" | "clarification";
  message: string;
  data?: unknown;
  approvalId?: string;
}

type EntityResolution<T> =
  | { kind: "resolved"; item: T }
  | { kind: "ambiguous"; matches: T[] }
  | { kind: "not_found" };

function resolveMember(
  team: TeamOption[],
  query: string
): EntityResolution<TeamOption> {
  const trimmed = query.trim();
  if (uuidSchema.safeParse(trimmed).success) {
    const byId = team.find((m) => m.userId === trimmed);
    return byId ? { kind: "resolved", item: byId } : { kind: "not_found" };
  }
  const lower = trimmed.toLowerCase();
  const exact = team.filter(
    (m) =>
      m.fullName.toLowerCase() === lower || m.email.toLowerCase() === lower
  );
  if (exact.length === 1) return { kind: "resolved", item: exact[0]! };
  if (exact.length > 1) return { kind: "ambiguous", matches: exact };

  const partial = team.filter(
    (m) =>
      m.fullName.toLowerCase().includes(lower) ||
      m.email.toLowerCase().includes(lower)
  );
  if (partial.length === 1) return { kind: "resolved", item: partial[0]! };
  if (partial.length > 1) return { kind: "ambiguous", matches: partial };
  return { kind: "not_found" };
}

function resolveProjectMatch(
  projects: Project[],
  query: string
): EntityResolution<Project> {
  const trimmed = query.trim();
  if (uuidSchema.safeParse(trimmed).success) {
    const byId = projects.find((p) => p.id === trimmed);
    return byId ? { kind: "resolved", item: byId } : { kind: "not_found" };
  }
  const lower = trimmed.toLowerCase();
  const exact = projects.filter((p) => p.name.toLowerCase() === lower);
  if (exact.length === 1) return { kind: "resolved", item: exact[0]! };

  const partial = projects.filter((p) =>
    p.name.toLowerCase().includes(lower)
  );
  if (partial.length === 1) return { kind: "resolved", item: partial[0]! };
  if (partial.length > 1) return { kind: "ambiguous", matches: partial };
  return { kind: "not_found" };
}

function resolveTaskMatch(
  tasks: Task[],
  query: string
): EntityResolution<Task> {
  const trimmed = query.trim();
  if (uuidSchema.safeParse(trimmed).success) {
    const byId = tasks.find((t) => t.id === trimmed);
    return byId ? { kind: "resolved", item: byId } : { kind: "not_found" };
  }
  const lower = trimmed.toLowerCase();
  const exact = tasks.filter((t) => t.title.toLowerCase() === lower);
  if (exact.length === 1) return { kind: "resolved", item: exact[0]! };

  const partial = tasks.filter((t) => t.title.toLowerCase().includes(lower));
  if (partial.length === 1) return { kind: "resolved", item: partial[0]! };
  if (partial.length > 1) return { kind: "ambiguous", matches: partial };
  return { kind: "not_found" };
}

export async function executeAITool(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  toolName: AIToolName,
  rawArgs: unknown,
  context?: ToolExecutionContext
): Promise<ToolExecutionResult> {
  const t0 = performance.now();
  const ctx = context ?? createToolExecutionContext(db, actor);
  const channel = actor.channel === "telegram" ? "telegram" : "ai_assistant";

  // 1. Validate tool existence and Zod schema
  const schema = aiToolSchemas[toolName];
  if (!schema) {
    return {
      toolName,
      ok: false,
      status: "failed",
      message: `Unknown tool: ${String(toolName)}`,
    };
  }

  let args: unknown;
  try {
    args = schema.parse(rawArgs ?? {});
  } catch (err) {
    const reason =
      err instanceof ZodError
        ? err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
        : "Invalid tool arguments";
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: `ai_tool.${toolName}`,
      status: "failed",
      errorMessage: reason,
    });
    return {
      toolName,
      ok: false,
      status: "failed",
      message: `Validation error: ${reason}`,
    };
  }

  // 2. Always verify actor permissions dynamically against DB + role matrix
  const permRows = await ctx.getPermRows();

  const policy = resolveAIToolPermission(
    actor.role,
    toolName,
    permRows
  );

  if (!policy.allowed) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: `ai_tool.${toolName}`,
      status: "denied",
      inputSummary: args as Record<string, unknown>,
      errorMessage: `Role '${actor.role}' is not permitted to invoke '${toolName}'`,
    });
    return {
      toolName,
      ok: false,
      status: "denied",
      message: `Permission denied: your role (${actor.role}) is not permitted to run ${toolName}.`,
    };
  }

  if (policy.requiresOwnerApproval && actor.role !== "owner") {
    const { data: approval } = await db
      .from("approvals")
      .insert({
        organization_id: actor.organizationId,
        action_type: "permission_change",
        title: `Approval needed for ${toolName}`,
        description: `${actor.fullName} requested AI execution of ${toolName}.`,
        payload: { toolName, args },
        requested_by: actor.userId,
        status: "pending",
      })
      .select("id")
      .single();

    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: `ai_tool.${toolName}`,
      entityType: "approval",
      entityId: approval?.id ?? null,
      status: "pending_approval",
      inputSummary: args as Record<string, unknown>,
    });

    return {
      toolName,
      ok: false,
      status: "pending_approval",
      approvalId: approval?.id,
      message: `Action '${toolName}' requires owner approval before execution. An approval request has been queued.`,
    };
  }

  // 3. Execute verified typed backend action
  try {
    switch (toolName) {
      case "create_task": {
        const parsed = args as ReturnType<typeof aiToolSchemas.create_task.parse>;
        const team = await ctx.getTeam();
        let primaryAssigneeId: string | null = null;
        let assigneeName = "Unassigned";

        if (parsed.assigneeNameOrId) {
          const match = resolveMember(team, parsed.assigneeNameOrId);
          if (match.kind === "not_found") {
            return {
              toolName,
              ok: false,
              status: "clarification",
              message: `I could not find a team member matching "${parsed.assigneeNameOrId}". Active team members: ${team.map((m) => m.fullName).join(", ") || "none"}. Who should own this task?`,
            };
          }
          if (match.kind === "ambiguous") {
            return {
              toolName,
              ok: false,
              status: "clarification",
              message: `Multiple team members match "${parsed.assigneeNameOrId}": ${match.matches.map((m) => `${m.fullName} (${m.email})`).join(", ")}. Which person should I assign?`,
            };
          }
          primaryAssigneeId = match.item.userId;
          assigneeName = match.item.fullName;
        }

        let projectId: string | null = null;
        if (parsed.projectNameOrId) {
          const projects = await ctx.getAllProjects();
          const projMatch = resolveProjectMatch(projects, parsed.projectNameOrId);
          if (projMatch.kind === "not_found") {
            return {
              toolName,
              ok: false,
              status: "clarification",
              message: `I could not find a project matching "${parsed.projectNameOrId}". Available projects: ${projects.map((p) => p.name).join(", ") || "none"}. Which project should I link?`,
            };
          }
          if (projMatch.kind === "ambiguous") {
            return {
              toolName,
              ok: false,
              status: "clarification",
              message: `Multiple projects match "${parsed.projectNameOrId}": ${projMatch.matches.map((p) => p.name).join(", ")}. Please clarify the exact project.`,
            };
          }
          projectId = projMatch.item.id;
        }

        const { task, deduplicated } = await createTask(
          db,
          actor,
          {
            title: parsed.title,
            description: parsed.description ?? null,
            projectId,
            primaryAssigneeId,
            priority: parsed.priority,
            dueAt: parsed.dueAt ?? null,
            idempotencyKey: parsed.idempotencyKey,
          },
          channel
        );
        ctx.invalidateTasks();

        return {
          toolName,
          ok: true,
          status: "success",
          message: deduplicated
            ? `Task "${task.title}" already existed (idempotent match).`
            : `Created task "${task.title}" assigned to ${assigneeName}, due ${formatISTDate(task.due_at)}.`,
          data: task,
        };
      }

      case "assign_task": {
        const parsed = args as ReturnType<typeof aiToolSchemas.assign_task.parse>;
        const [tasks, team] = await Promise.all([
          ctx.getAllTasks(),
          ctx.getTeam(),
        ]);
        const taskMatch = resolveTaskMatch(tasks, parsed.taskIdOrTitle);
        if (taskMatch.kind !== "resolved") {
          return {
            toolName,
            ok: false,
            status: "clarification",
            message:
              taskMatch.kind === "ambiguous"
                ? `Multiple tasks match "${parsed.taskIdOrTitle}": ${taskMatch.matches.map((t) => t.title).join(", ")}. Please specify which task.`
                : `No task matched "${parsed.taskIdOrTitle}".`,
          };
        }
        const memberMatch = resolveMember(team, parsed.assigneeNameOrId);
        if (memberMatch.kind !== "resolved") {
          return {
            toolName,
            ok: false,
            status: "clarification",
            message:
              memberMatch.kind === "ambiguous"
                ? `Multiple team members match "${parsed.assigneeNameOrId}": ${memberMatch.matches.map((m) => m.fullName).join(", ")}.`
                : `No team member matched "${parsed.assigneeNameOrId}".`,
          };
        }

        const updated = await updateTask(
          db,
          actor,
          taskMatch.item.id,
          { primaryAssigneeId: memberMatch.item.userId },
          channel
        );
        ctx.invalidateTasks();

        return {
          toolName,
          ok: true,
          status: "success",
          message: `Assigned "${updated.title}" to ${memberMatch.item.fullName}.`,
          data: updated,
        };
      }

      case "update_task": {
        const parsed = args as ReturnType<typeof aiToolSchemas.update_task.parse>;
        const tasks = await ctx.getAllTasks();
        const taskMatch = resolveTaskMatch(tasks, parsed.taskIdOrTitle);
        if (taskMatch.kind !== "resolved") {
          return {
            toolName,
            ok: false,
            status: "clarification",
            message:
              taskMatch.kind === "ambiguous"
                ? `Multiple tasks match "${parsed.taskIdOrTitle}": ${taskMatch.matches.map((t) => t.title).join(", ")}.`
                : `No task matched "${parsed.taskIdOrTitle}".`,
          };
        }
        const updated = await updateTask(
          db,
          actor,
          taskMatch.item.id,
          {
            status: parsed.status,
            priority: parsed.priority,
            blockerReason: parsed.blockerReason,
            dueAt: parsed.dueAt,
          },
          channel
        );
        ctx.invalidateTasks();
        return {
          toolName,
          ok: true,
          status: "success",
          message: `Updated task "${updated.title}" (status: ${updated.status}).`,
          data: updated,
        };
      }

      case "get_tasks": {
        const parsed = args as ReturnType<typeof aiToolSchemas.get_tasks.parse>;
        const team = await ctx.getTeam();
        let assigneeId: string | undefined;
        if (parsed.assigneeNameOrId) {
          const match = resolveMember(team, parsed.assigneeNameOrId);
          if (match.kind !== "resolved") {
            return {
              toolName,
              ok: false,
              status: "clarification",
              message:
                match.kind === "ambiguous"
                  ? `Multiple team members match "${parsed.assigneeNameOrId}": ${match.matches.map((m) => m.fullName).join(", ")}.`
                  : `Could not find team member "${parsed.assigneeNameOrId}".`,
            };
          }
          assigneeId = match.item.userId;
        }

        let projectId: string | undefined;
        if (parsed.projectNameOrId) {
          const projects = await ctx.getAllProjects();
          const projMatch = resolveProjectMatch(projects, parsed.projectNameOrId);
          if (projMatch.kind === "resolved") {
            projectId = projMatch.item.id;
          }
        }

        const tasks = await listTasks(db, actor, {
          status: parsed.status,
          assigneeId,
          projectId,
          overdueOnly: parsed.overdueOnly,
          search: parsed.search,
        });

        const teamMap = new Map(team.map((m) => [m.userId, m.fullName]));
        const summary = tasks.map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          assignee: t.primary_assignee_id
            ? teamMap.get(t.primary_assignee_id) ?? "Assigned"
            : "Unassigned",
          dueDateIst: formatISTDate(t.due_at),
          overdue: isOverdue(t.due_at, t.status),
        }));

        return {
          toolName,
          ok: true,
          status: "success",
          message: `Found ${summary.length} matching tasks.`,
          data: summary,
        };
      }

      case "get_project": {
        const parsed = args as ReturnType<typeof aiToolSchemas.get_project.parse>;
        const projects = await listProjects(db, actor, {
          status: parsed.status,
          overdueOnly: parsed.overdueOnly,
          search: parsed.projectIdOrName,
        });

        const formatted = projects.map((p) => ({
          id: p.id,
          name: p.name,
          client: p.client_name,
          status: p.status,
          deadlineIst: formatISTDate(p.deadline_at),
          overdue: isOverdue(p.deadline_at, p.status),
        }));

        return {
          toolName,
          ok: true,
          status: "success",
          message: `Found ${formatted.length} matching projects.`,
          data: formatted,
        };
      }

      case "create_project": {
        const parsed = args as ReturnType<typeof aiToolSchemas.create_project.parse>;
        const project = await createProject(db, actor, parsed, channel);
        ctx.invalidateProjects();
        return {
          toolName,
          ok: true,
          status: "success",
          message: `Created project "${project.name}" (${project.status}).`,
          data: project,
        };
      }

      case "update_project_status": {
        const parsed = args as ReturnType<
          typeof aiToolSchemas.update_project_status.parse
        >;
        const projects = await ctx.getAllProjects();
        const match = resolveProjectMatch(projects, parsed.projectIdOrName);
        if (match.kind !== "resolved") {
          return {
            toolName,
            ok: false,
            status: "clarification",
            message:
              match.kind === "ambiguous"
                ? `Multiple projects match "${parsed.projectIdOrName}": ${match.matches.map((p) => p.name).join(", ")}.`
                : `No project matched "${parsed.projectIdOrName}".`,
          };
        }
        const updated = await updateProject(
          db,
          actor,
          match.item.id,
          { status: parsed.status },
          channel
        );
        ctx.invalidateProjects();
        return {
          toolName,
          ok: true,
          status: "success",
          message: `Updated project "${updated.name}" status to ${updated.status}.`,
          data: updated,
        };
      }

      case "get_team_status": {
        const parsed = args as ReturnType<typeof aiToolSchemas.get_team_status.parse>;
        const [team, tasks, tgRes] = await Promise.all([
          ctx.getTeam(),
          ctx.getAllTasks(),
          db
            .from("telegram_contacts")
            .select("user_id, is_verified, telegram_chat_id, telegram_username")
            .eq("organization_id", actor.organizationId),
        ]);

        const filteredTeam = parsed.memberNameOrId
          ? team.filter((m) =>
              m.fullName
                .toLowerCase()
                .includes(parsed.memberNameOrId!.toLowerCase())
            )
          : team;

        const tgMap = new Map(
          (tgRes.data ?? [])
            .filter((t: { user_id: string | null }) => t.user_id)
            .map(
              (t: {
                user_id: string;
                is_verified: boolean;
                telegram_chat_id: string | null;
                telegram_username: string | null;
              }) => [t.user_id, t]
            )
        );

        const now = new Date();
        const report = filteredTeam.map((member) => {
          const memberTasks = tasks.filter(
            (t) => t.primary_assignee_id === member.userId && t.status !== "done"
          );
          const tg = tgMap.get(member.userId);
          return {
            name: member.fullName,
            role: member.role,
            openTasksCount: memberTasks.length,
            overdueTasksCount: memberTasks.filter((t) =>
              isOverdue(t.due_at, t.status, now)
            ).length,
            telegramVerified: Boolean(tg?.is_verified),
            telegramLinked: Boolean(tg?.is_verified && tg?.telegram_chat_id),
            activeTasks: memberTasks.slice(0, 5).map((t) => ({
              title: t.title,
              status: t.status,
              priority: t.priority,
              dueDateIst: formatISTDate(t.due_at),
            })),
          };
        });

        return {
          toolName,
          ok: true,
          status: "success",
          message: `Loaded status for ${report.length} team member(s).`,
          data: report,
        };
      }

      case "schedule_reminder": {
        const parsed = args as ReturnType<
          typeof aiToolSchemas.schedule_reminder.parse
        >;
        const team = await ctx.getTeam();
        const match = resolveMember(team, parsed.recipientNameOrId);
        if (match.kind !== "resolved") {
          return {
            toolName,
            ok: false,
            status: "clarification",
            message:
              match.kind === "ambiguous"
                ? `Multiple employees match "${parsed.recipientNameOrId}": ${match.matches.map((m) => m.fullName).join(", ")}.`
                : `Could not find employee "${parsed.recipientNameOrId}".`,
          };
        }

        const { reminder } = await scheduleReminder(
          db,
          actor,
          {
            targetUserId: match.item.userId,
            taskId: parsed.taskId,
            message: parsed.message,
            channel: parsed.channel,
            scheduledFor: parsed.scheduledFor,
            idempotencyKey: parsed.idempotencyKey,
          },
          channel
        );

        return {
          toolName,
          ok: true,
          status: "success",
          message: `Scheduled ${reminder.channel} reminder for ${match.item.fullName} at ${formatISTDate(reminder.scheduled_for)}.`,
          data: reminder,
        };
      }

      case "create_lead": {
        const parsed = args as ReturnType<typeof aiToolSchemas.create_lead.parse>;
        const { lead } = await createLead(db, actor, parsed, channel);
        return {
          toolName,
          ok: true,
          status: "success",
          message: `Created client lead for ${lead.company_name} (${lead.contact_name}).`,
          data: lead,
        };
      }

      case "get_leads": {
        const parsed = args as ReturnType<typeof aiToolSchemas.get_leads.parse>;
        const leads = await listLeads(db, actor, parsed);
        return {
          toolName,
          ok: true,
          status: "success",
          message: `Found ${leads.length} client lead(s).`,
          data: leads.map((l) => ({
            id: l.id,
            companyName: l.company_name,
            contactName: l.contact_name,
            status: l.status,
            source: l.source,
            followUpIst: formatISTDate(l.next_follow_up_at),
          })),
        };
      }

      case "send_telegram": {
        const parsed = args as ReturnType<typeof aiToolSchemas.send_telegram.parse>;
        const team = await ctx.getTeam();
        const match = resolveMember(team, parsed.recipientNameOrId);
        if (match.kind !== "resolved") {
          return {
            toolName,
            ok: false,
            status: "clarification",
            message:
              match.kind === "ambiguous"
                ? `Multiple team members match "${parsed.recipientNameOrId}": ${match.matches.map((m) => m.fullName).join(", ")}.`
                : `No team member matched "${parsed.recipientNameOrId}".`,
          };
        }

        const result = await sendTelegramMessage(db, {
          organizationId: actor.organizationId,
          recipientUserId: match.item.userId,
          body: parsed.message,
          parseMode: parsed.parseMode,
          actorUserId: actor.userId,
          actorChannel: channel,
        });

        if (!result.ok) {
          return {
            toolName,
            ok: false,
            status: "failed",
            message: result.error ?? "Telegram dispatch failed.",
            data: result,
          };
        }

        return {
          toolName,
          ok: true,
          status: "success",
          message:
            result.deliveryMode === "mock"
              ? `Simulated Telegram dispatch to ${match.item.fullName} (${result.recipientLabel}) in development mock mode.`
              : `Sent Telegram notification to ${match.item.fullName} (${result.recipientLabel}).`,
          data: result,
        };
      }

      case "generate_report": {
        const parsed = args as ReturnType<
          typeof aiToolSchemas.generate_report.parse
        >;
        const report = await generateOperationalReport(
          db,
          actor,
          parsed.reportType,
          channel
        );
        return {
          toolName,
          ok: true,
          status: "success",
          message: report.summary_markdown,
          data: report,
        };
      }

      case "request_approval": {
        const parsed = args as ReturnType<
          typeof aiToolSchemas.request_approval.parse
        >;

        if (parsed.idempotencyKey) {
          const { data: existing } = await db
            .from("approvals")
            .select("*")
            .eq("organization_id", actor.organizationId)
            .eq("idempotency_key", parsed.idempotencyKey)
            .maybeSingle();
          if (existing) {
            return {
              toolName,
              ok: true,
              status: "pending_approval",
              approvalId: existing.id,
              message: `Approval request "${existing.title}" is already queued (${existing.status}).`,
              data: existing,
            };
          }
        }

        const { data: created, error: createError } = await db
          .from("approvals")
          .insert({
            organization_id: actor.organizationId,
            action_type: parsed.actionType,
            title: parsed.title,
            description: parsed.description,
            payload: parsed.payload ?? {},
            requested_by: actor.userId,
            status: "pending",
            idempotency_key: parsed.idempotencyKey ?? null,
          })
          .select("*")
          .single();

        if (createError || !created) {
          throw new Error(createError?.message ?? "Failed to queue approval");
        }

        await recordActionLog(db, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          actorChannel: channel,
          actionName: "approval.request",
          entityType: "approval",
          entityId: created.id,
          status: "pending_approval",
          inputSummary: { actionType: parsed.actionType, title: parsed.title },
        });

        return {
          toolName,
          ok: true,
          status: "pending_approval",
          approvalId: created.id,
          message: `Owner approval required for ${parsed.actionType.replace(/_/g, " ")}. Submitted "${parsed.title}" for owner decision.`,
          data: created,
        };
      }

      case "search_knowledge": {
        const parsed = args as ReturnType<
          typeof aiToolSchemas.search_knowledge.parse
        >;
        const chunks = searchKnowledge(parsed.query, parsed.maxResults);
        recordPerfSample({
          requestId: createCorrelationId("tool"),
          category: "tool",
          operation: toolName,
          durationMs: performance.now() - t0,
          ok: true,
        });

        await recordActionLog(db, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          actorChannel: channel,
          actionName: "knowledge.search",
          entityType: "knowledge",
          status: "success",
          inputSummary: { query: parsed.query, maxResults: parsed.maxResults },
          outputSummary: {
            hits: chunks.length,
            documents: Array.from(new Set(chunks.map((c) => c.documentId))),
          },
        });

        if (chunks.length === 0) {
          return {
            toolName,
            ok: true,
            status: "success",
            message:
              "No matching internal ASpread knowledge documents found for this query. Do not invent facts; state clearly that the information is not published in the internal knowledge base.",
            data: [],
          };
        }

        return {
          toolName,
          ok: true,
          status: "success",
          message: chunks
            .map(
              (c) => `[Source: ${c.documentId} — ${c.sectionTitle}]\n${c.content}`
            )
            .join("\n\n"),
          data: chunks,
        };
      }
    }
  } catch (err) {
    if (err instanceof AuthError) {
      return {
        toolName,
        ok: false,
        status: "denied",
        message: err.message,
      };
    }
    const msg = err instanceof Error ? err.message : "Tool execution failed";
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: `ai_tool.${toolName}`,
      status: "failed",
      errorMessage: msg,
    });
    return {
      toolName,
      ok: false,
      status: "failed",
      message: msg,
    };
  } finally {
    recordPerfSample({
      requestId: createCorrelationId("tool"),
      category: "tool",
      operation: toolName,
      durationMs: performance.now() - t0,
      ok: true,
    });
  }
}
