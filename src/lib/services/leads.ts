import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "@/lib/auth/permissions";
import { AuthError } from "@/lib/auth/session";
import { resolveNaturalDeadline, toUtcIso } from "@/lib/domain/dates";
import { createLeadSchema, updateLeadSchema } from "@/lib/domain/schemas";
import type {
  AuthenticatedActor,
  ClientLead,
  LeadStatus,
} from "@/lib/domain/types";
import { recordActionLog } from "@/lib/services/audit";

function parseFollowUp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return resolveNaturalDeadline(raw) ?? toUtcIso(raw);
}

export async function listLeads(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  filters: { status?: LeadStatus; search?: string } = {}
): Promise<ClientLead[]> {
  if (
    !hasPermission(actor.role, "clients:read") &&
    actor.role !== "member"
  ) {
    throw new AuthError("Permission denied to view leads", 403);
  }

  let query = db
    .from("client_leads")
    .select("*")
    .eq("organization_id", actor.organizationId)
    .order("created_at", { ascending: false });

  if (actor.role === "member") {
    query = query.eq("assigned_user_id", actor.userId);
  }

  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Failed to fetch leads: ${error.message}`);
  }

  let rows = (data ?? []) as ClientLead[];
  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    rows = rows.filter(
      (l) =>
        l.company_name.toLowerCase().includes(q) ||
        l.contact_name.toLowerCase().includes(q) ||
        l.requirements.toLowerCase().includes(q)
    );
  }

  return rows;
}

export async function createLead(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  rawInput: unknown,
  channel: "web" | "ai_assistant" | "telegram" | "n8n" = "web"
): Promise<{ lead: ClientLead; deduplicated: boolean }> {
  if (!hasPermission(actor.role, "clients:write")) {
    await recordActionLog(db, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: channel,
      actionName: "lead.create",
      status: "denied",
      errorMessage: `Role ${actor.role} cannot create leads`,
    });
    throw new AuthError("Permission denied to create client leads", 403);
  }

  const input = createLeadSchema.parse(rawInput);

  if (input.idempotencyKey) {
    const { data: existing } = await db
      .from("client_leads")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();
    if (existing) {
      return { lead: existing as ClientLead, deduplicated: true };
    }
  }

  const { data, error } = await db
    .from("client_leads")
    .insert({
      organization_id: actor.organizationId,
      company_name: input.companyName,
      contact_name: input.contactName,
      contact_email: input.contactEmail ?? null,
      contact_phone: input.contactPhone ?? null,
      requirements: input.requirements,
      source: input.source,
      status: input.status,
      assigned_user_id: input.assignedUserId ?? actor.userId,
      next_follow_up_at: parseFollowUp(input.nextFollowUpAt),
      estimated_value_inr: input.estimatedValueInr ?? null,
      created_by: actor.userId,
      idempotency_key: input.idempotencyKey ?? null,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to create client lead");
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: channel,
    actionName: "lead.create",
    entityType: "client_lead",
    entityId: data.id,
    status: "success",
    inputSummary: { company: input.companyName, source: input.source },
  });

  return { lead: data as ClientLead, deduplicated: false };
}

export async function updateLead(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  leadId: string,
  rawInput: unknown
): Promise<ClientLead> {
  if (!hasPermission(actor.role, "clients:write")) {
    throw new AuthError("Permission denied to update leads", 403);
  }

  const input = updateLeadSchema.parse(rawInput);
  const patch: Record<string, unknown> = {};
  if (input.companyName !== undefined) patch.company_name = input.companyName;
  if (input.contactName !== undefined) patch.contact_name = input.contactName;
  if (input.contactEmail !== undefined) patch.contact_email = input.contactEmail;
  if (input.contactPhone !== undefined) patch.contact_phone = input.contactPhone;
  if (input.requirements !== undefined) patch.requirements = input.requirements;
  if (input.status !== undefined) patch.status = input.status;
  if (input.assignedUserId !== undefined) {
    patch.assigned_user_id = input.assignedUserId;
  }
  if (input.nextFollowUpAt !== undefined) {
    patch.next_follow_up_at = parseFollowUp(input.nextFollowUpAt);
  }
  if (input.estimatedValueInr !== undefined) {
    patch.estimated_value_inr = input.estimatedValueInr;
  }

  const { data, error } = await db
    .from("client_leads")
    .update(patch)
    .eq("id", leadId)
    .eq("organization_id", actor.organizationId)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    throw new AuthError(error?.message ?? "Lead not found", error ? 500 : 404);
  }

  await recordActionLog(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: "web",
    actionName: "lead.update",
    entityType: "client_lead",
    entityId: leadId,
    status: "success",
    inputSummary: patch,
  });

  return data as ClientLead;
}
