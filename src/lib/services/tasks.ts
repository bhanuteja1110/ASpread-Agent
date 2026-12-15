import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "@/lib/auth/permissions";
import { AuthError } from "@/lib/auth/session";
import { isOverdue, resolveNaturalDeadline, toUtcIso } from "@/lib/domain/dates";
import {
  createTaskCommentSchema,
  createTaskSchema,
  updateTaskSchema,
} from "@/lib/domain/schemas";
import type {
  AuthenticatedActor,
  Task,
  TaskAssignee,
  TaskComment,
  TaskPriority,
  TaskStatus,
} from "@/lib/domain/types";
import { recordActionLog } from "@/lib/services/audit";

export interface TaskFilterOptions {
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  projectId?: string;
  overdueOnly?: boolean;
  search?: string;
}

function parseTaskDue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const natural = resolveNaturalDeadline(raw);
  if (natural) return natural;
  return toUtcIso(raw);
}

async function syncTaskAssignees(
  db: SupabaseClient,
  organizationId: string,
  taskId: string,
  assigneeIds: string[],
  assignedBy: string
): Promise<void> {
  const uniqueIds = Array.from(new Set(assigneeIds));
  await db
    .from("task_assignees")
    .delete()
    .eq("task_id", taskId)
    .eq("organization_id", organizationId);

  if (uniqueIds.length > 0) {
    await db.from("task_assignees").insert(
      uniqueIds.map((userId) => ({
        organization_id: organizationId,
        task_id: taskId,
        user_id: userId,
        assigned_by: assignedBy,
      }))
    );
  }
}

async function canMemberAccessTask(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  task: Task
): Promise<boolean> {
  if (
    actor.role === "owner" ||
    actor.role === "admin" ||
    actor.role === "manager"
  ) {
    return true;
  }
  if (
    task.primary_assignee_id === actor.userId ||
    task.created_by === actor.userId
  ) {
    return true;
  }
  const { data } = await db
    .from("task_assignees")
    .select("id")
    .eq("task_id", task.id)
    .eq("user_id", actor.userId)
    .maybeSingle();

  return Boolean(data);
}

export async function listTasks(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  filters: TaskFilterOptions = {}
): Promise<Task[]> {
  if (!hasPermission(actor.role, "tasks:read")) {
    throw new AuthError("Permission denied to view tasks", 403);
  }

  let query = db
    .from("tasks")
    .select("*")
    .eq("organization_id", actor.organizationId)
    .order("due_at", { ascending: true, nullsFirst: false });

  if (filters.status) query = query.eq("status", filters.status);
  if (filters.priority) query = query.eq("priority", filters.priority);
  if (filters.projectId) query = query.eq("project_id", filters.projectId);
  if (filters.assigneeId) {
    query = query.eq("primary_assignee_id", filters.assigneeId);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to fetch tasks: ${error.message}`);
  }

  let rows = (data ?? []) as Task[];

  // Member isolation defense-in-depth
  if (actor.role === "member") {
    const { data: extraAssignments } = await db
      .from("task_assignees")
      .select("task_id")
      .eq("organization_id", actor.organizationId)
      .eq("user_id", actor.userId);
    const assignedTaskSet = new Set(
      (extraAssignments ?? []).map((a: { task_id: string }) => a.task_id)
    );
    rows = rows.filter(
      (t) =>
        t.primary_assignee_id === actor.userId ||
        t.created_by === actor.userId ||
        assignedTaskSet.has(t.id)
    );
  }

  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    rows = rows.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.description ?? "").toLowerCase().includes(q) ||
        (t.blocker_reason ?? "").toLowerCase().includes(q)
    );
  }

  if (filters.overdueOnly) {
    const now = new Date();
    rows = rows.filter((t) => isOverdue(t.due_at, t.status, now));
  }

  return rows;
}

export async function getTaskWithDetails(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  taskId: string
): Promise<{
  task: Task;
  assignees: TaskAssignee[];
  comments: TaskComment[];
}> {
  if (!hasPermission(actor.role, "tasks:read")) {
    throw new AuthError("Permission denied to view task", 403);
  }

  const { data: task, error } = await db
    .from("tasks")
    .select("*")
    .eq("id", taskId)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();

  if (error || !task) {
    throw new AuthError("Task not found", 404);
  }

  const allowed = await canMemberAccessTask(db, actor, task as Task);
  if (!allowed) {
    throw new AuthError("You are not authorized to view this task", 403);
  }

  const [{ data: assignees }, { data: comments }] = await Promise.all([
    db
      .from("task_assignees")
      .select("*")
      .eq("task_id", taskId)
      .eq("organization_id", actor.organizationId),
    db
      .from("task_comments")
      .select("*")
      .eq("task_id", taskId)
      .eq("organization_id", actor.organizationId)
      .order("created_at", { ascending: true }),
  ]);

  return {
    task: task as Task,
    assignees: (assignees ?? []) as TaskAssignee[],
    comments: (comments ?? []) as TaskComment[],
  };
}

export async function createTask(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  rawInput: unknown,
  channel: "web" | "ai_assistant" | "telegram" | "n8n" = "web"
): Promise<{ task: Task; deduplicated: boolean }> {
  if (!hasPermission(actor.role, "tasks:assign")) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: "task.create",
      status: "denied",
      errorMessage: `Role ${actor.role} cannot create tasks`,
    });
    throw new AuthError("Permission denied to create tasks", 403);
  }

  const input = createTaskSchema.parse(rawInput);

  if (input.idempotencyKey) {
    const { data: existing } = await db
      .from("tasks")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();
    if (existing) {
      return { task: existing as Task, deduplicated: true };
    }
  }

  if (input.projectId) {
    const { data: proj } = await db
      .from("projects")
      .select("id")
      .eq("id", input.projectId)
      .eq("organization_id", actor.organizationId)
      .maybeSingle();
    if (!proj) {
      throw new AuthError("Target project not found in organization", 404);
    }
  }

  const allAssignees = Array.from(
    new Set(
      [
        ...(input.primaryAssigneeId ? [input.primaryAssigneeId] : []),
        ...(input.assigneeIds ?? []),
      ].filter(Boolean)
    )
  );
  const primaryAssigneeId =
    input.primaryAssigneeId ?? allAssignees[0] ?? null;

  const { data, error } = await db
    .from("tasks")
    .insert({
      organization_id: actor.organizationId,
      project_id: input.projectId ?? null,
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      priority: input.priority,
      primary_assignee_id: primaryAssigneeId,
      due_at: parseTaskDue(input.dueAt),
      blocker_reason: input.blockerReason ?? null,
      completed_at:
        input.status === "done" ? new Date().toISOString() : null,
      created_by: actor.userId,
      idempotency_key: input.idempotencyKey ?? null,
    })
    .select("*")
    .single();

  if (error || !data) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: "task.create",
      status: "failed",
      inputSummary: { title: input.title },
      errorMessage: error?.message ?? "Insert failed",
    });
    throw new Error(error?.message ?? "Failed to create task");
  }

  if (allAssignees.length > 0) {
    await syncTaskAssignees(
      db,
      actor.organizationId,
      data.id,
      allAssignees,
      actor.userId
    );
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: channel,
    actionName: "task.create",
    entityType: "task",
    entityId: data.id,
    status: "success",
    inputSummary: {
      title: input.title,
      priority: input.priority,
      primaryAssigneeId,
    },
    outputSummary: { taskId: data.id },
    idempotencyKey: input.idempotencyKey ?? null,
  });

  return { task: data as Task, deduplicated: false };
}

export async function updateTask(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  taskId: string,
  rawInput: unknown,
  channel: "web" | "ai_assistant" | "telegram" | "n8n" = "web"
): Promise<Task> {
  if (!hasPermission(actor.role, "tasks:write")) {
    throw new AuthError("Permission denied to update tasks", 403);
  }

  const { data: existing, error: fetchError } = await db
    .from("tasks")
    .select("*")
    .eq("id", taskId)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();

  if (fetchError || !existing) {
    throw new AuthError("Task not found", 404);
  }

  const allowed = await canMemberAccessTask(db, actor, existing as Task);
  if (!allowed) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: "task.update",
      entityType: "task",
      entityId: taskId,
      status: "denied",
      errorMessage: "User is not assigned to this task",
    });
    throw new AuthError("You are not authorized to update this task", 403);
  }

  const input = updateTaskSchema.parse(rawInput);

  // Members can update task status/blocker, not reassign other people's tasks
  if (
    actor.role === "member" &&
    (input.primaryAssigneeId !== undefined || input.assigneeIds !== undefined)
  ) {
    throw new AuthError("Members cannot reassign tasks", 403);
  }

  const patch: Record<string, unknown> = {};
  if (input.projectId !== undefined) patch.project_id = input.projectId;
  if (input.title !== undefined) patch.title = input.title;
  if (input.description !== undefined) patch.description = input.description;
  if (input.priority !== undefined) patch.priority = input.priority;
  if (input.blockerReason !== undefined) {
    patch.blocker_reason = input.blockerReason;
  }
  if (input.dueAt !== undefined) patch.due_at = parseTaskDue(input.dueAt);
  if (input.status !== undefined) {
    patch.status = input.status;
    patch.completed_at =
      input.status === "done" ? new Date().toISOString() : null;
  }
  if (input.primaryAssigneeId !== undefined) {
    patch.primary_assignee_id = input.primaryAssigneeId;
  } else if (input.assigneeIds && input.assigneeIds.length > 0) {
    patch.primary_assignee_id = input.assigneeIds[0];
  }

  const { data: updated, error: updateError } = await db
    .from("tasks")
    .update(patch)
    .eq("id", taskId)
    .eq("organization_id", actor.organizationId)
    .select("*")
    .single();

  if (updateError || !updated) {
    throw new Error(updateError?.message ?? "Failed to update task");
  }

  if (input.assigneeIds !== undefined || input.primaryAssigneeId !== undefined) {
    const merged = Array.from(
      new Set(
        [
          ...(updated.primary_assignee_id ? [updated.primary_assignee_id] : []),
          ...(input.assigneeIds ?? []),
        ].filter(Boolean)
      )
    );
    await syncTaskAssignees(
      db,
      actor.organizationId,
      taskId,
      merged,
      actor.userId
    );
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: channel,
    actionName: "task.update",
    entityType: "task",
    entityId: taskId,
    status: "success",
    inputSummary: patch,
    outputSummary: { status: updated.status },
  });

  return updated as Task;
}

export async function addTaskComment(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  taskId: string,
  rawInput: unknown
): Promise<TaskComment> {
  const { task } = await getTaskWithDetails(db, actor, taskId);
  const input = createTaskCommentSchema.parse(rawInput);

  const { data, error } = await db
    .from("task_comments")
    .insert({
      organization_id: actor.organizationId,
      task_id: task.id,
      author_user_id: actor.userId,
      body: input.body,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to add task comment");
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: "web",
    actionName: "task.comment_create",
    entityType: "task",
    entityId: task.id,
    status: "success",
    inputSummary: { length: input.body.length },
  });

  return data as TaskComment;
}
