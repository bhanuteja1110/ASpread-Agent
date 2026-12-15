import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "@/lib/auth/permissions";
import { AuthError } from "@/lib/auth/session";
import { isOverdue, resolveNaturalDeadline, toUtcIso } from "@/lib/domain/dates";
import {
  createMilestoneSchema,
  createProjectSchema,
  updateMilestoneSchema,
  updateProjectSchema,
} from "@/lib/domain/schemas";
import type {
  AuthenticatedActor,
  Project,
  ProjectMilestone,
  ProjectStatus,
  Task,
} from "@/lib/domain/types";
import { recordActionLog } from "@/lib/services/audit";

export interface ProjectFilterOptions {
  search?: string;
  status?: ProjectStatus;
  overdueOnly?: boolean;
}

function parseOptionalDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const resolved = resolveNaturalDeadline(raw);
  if (resolved) return resolved;
  return toUtcIso(raw);
}

export async function listProjects(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  filters: ProjectFilterOptions = {}
): Promise<Project[]> {
  if (!hasPermission(actor.role, "projects:read")) {
    throw new AuthError("Permission denied to view projects", 403);
  }

  let query = db
    .from("projects")
    .select("*")
    .eq("organization_id", actor.organizationId)
    .order("deadline_at", { ascending: true, nullsFirst: false });

  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to fetch projects: ${error.message}`);
  }

  let rows = (data ?? []) as Project[];

  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    rows = rows.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.client_name ?? "").toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q)
    );
  }

  if (filters.overdueOnly) {
    const now = new Date();
    rows = rows.filter((p) => isOverdue(p.deadline_at, p.status, now));
  }

  return rows;
}

export async function getProjectWithDetails(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  projectId: string
): Promise<{
  project: Project;
  milestones: ProjectMilestone[];
  tasks: Task[];
}> {
  if (!hasPermission(actor.role, "projects:read")) {
    throw new AuthError("Permission denied to view project", 403);
  }

  const { data: project, error } = await db
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();

  if (error || !project) {
    throw new AuthError("Project not found", 404);
  }

  const [{ data: milestones }, { data: tasks }] = await Promise.all([
    db
      .from("project_milestones")
      .select("*")
      .eq("project_id", projectId)
      .eq("organization_id", actor.organizationId)
      .order("sort_order", { ascending: true }),
    db
      .from("tasks")
      .select("*")
      .eq("project_id", projectId)
      .eq("organization_id", actor.organizationId)
      .order("due_at", { ascending: true, nullsFirst: false }),
  ]);

  return {
    project: project as Project,
    milestones: (milestones ?? []) as ProjectMilestone[],
    tasks: (tasks ?? []) as Task[],
  };
}

export async function createProject(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  rawInput: unknown,
  channel: "web" | "ai_assistant" | "telegram" | "n8n" = "web"
): Promise<Project> {
  if (!hasPermission(actor.role, "projects:write")) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: "project.create",
      status: "denied",
      errorMessage: `Role ${actor.role} cannot create projects`,
    });
    throw new AuthError("Permission denied to create projects", 403);
  }

  const input = createProjectSchema.parse(rawInput);

  const { data, error } = await db
    .from("projects")
    .insert({
      organization_id: actor.organizationId,
      name: input.name,
      client_name: input.clientName ?? null,
      description: input.description ?? null,
      owner_user_id: input.ownerUserId ?? actor.userId,
      status: input.status,
      start_date: parseOptionalDate(input.startDate),
      deadline_at: parseOptionalDate(input.deadlineAt),
      created_by: actor.userId,
    })
    .select("*")
    .single();

  if (error || !data) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: "project.create",
      status: "failed",
      inputSummary: { name: input.name },
      errorMessage: error?.message ?? "Insert failed",
    });
    throw new Error(error?.message ?? "Failed to create project");
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: channel,
    actionName: "project.create",
    entityType: "project",
    entityId: data.id,
    status: "success",
    inputSummary: { name: input.name, status: input.status },
    outputSummary: { projectId: data.id },
  });

  return data as Project;
}

export async function updateProject(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  projectId: string,
  rawInput: unknown,
  channel: "web" | "ai_assistant" | "telegram" | "n8n" = "web"
): Promise<Project> {
  if (!hasPermission(actor.role, "projects:write")) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: "project.update",
      entityType: "project",
      entityId: projectId,
      status: "denied",
      errorMessage: `Role ${actor.role} cannot update projects`,
    });
    throw new AuthError("Permission denied to update projects", 403);
  }

  const input = updateProjectSchema.parse(rawInput);
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.clientName !== undefined) patch.client_name = input.clientName;
  if (input.description !== undefined) patch.description = input.description;
  if (input.ownerUserId !== undefined) patch.owner_user_id = input.ownerUserId;
  if (input.status !== undefined) patch.status = input.status;
  if (input.startDate !== undefined) patch.start_date = parseOptionalDate(input.startDate);
  if (input.deadlineAt !== undefined) patch.deadline_at = parseOptionalDate(input.deadlineAt);

  const { data, error } = await db
    .from("projects")
    .update(patch)
    .eq("id", projectId)
    .eq("organization_id", actor.organizationId)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    throw new AuthError(error?.message ?? "Project not found", error ? 500 : 404);
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: channel,
    actionName: "project.update",
    entityType: "project",
    entityId: projectId,
    status: "success",
    inputSummary: patch,
    outputSummary: { status: data.status },
  });

  return data as Project;
}

export async function createMilestone(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  projectId: string,
  rawInput: unknown
): Promise<ProjectMilestone> {
  if (!hasPermission(actor.role, "projects:write")) {
    throw new AuthError("Permission denied to create milestones", 403);
  }

  const input = createMilestoneSchema.parse(rawInput);

  const { data: proj } = await db
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();

  if (!proj) {
    throw new AuthError("Project not found", 404);
  }

  const { data, error } = await db
    .from("project_milestones")
    .insert({
      organization_id: actor.organizationId,
      project_id: projectId,
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      due_at: parseOptionalDate(input.dueAt),
      sort_order: input.sortOrder,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to create milestone");
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: "web",
    actionName: "project.milestone_create",
    entityType: "project_milestone",
    entityId: data.id,
    status: "success",
    inputSummary: { projectId, title: input.title },
  });

  return data as ProjectMilestone;
}

export async function updateMilestone(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  projectId: string,
  milestoneId: string,
  rawInput: unknown
): Promise<ProjectMilestone> {
  if (!hasPermission(actor.role, "projects:write")) {
    throw new AuthError("Permission denied to update milestones", 403);
  }

  const input = updateMilestoneSchema.parse(rawInput);
  const patch: Record<string, unknown> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.description !== undefined) patch.description = input.description;
  if (input.status !== undefined) {
    patch.status = input.status;
    patch.completed_at =
      input.status === "completed" ? new Date().toISOString() : null;
  }
  if (input.dueAt !== undefined) patch.due_at = parseOptionalDate(input.dueAt);

  const { data, error } = await db
    .from("project_milestones")
    .update(patch)
    .eq("id", milestoneId)
    .eq("project_id", projectId)
    .eq("organization_id", actor.organizationId)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    throw new AuthError(error?.message ?? "Milestone not found", error ? 500 : 404);
  }

  return data as ProjectMilestone;
}
