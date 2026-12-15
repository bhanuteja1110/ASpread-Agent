import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission } from "@/lib/auth/permissions";
import { AuthError } from "@/lib/auth/session";
import type { AuthenticatedActor, MemberRole } from "@/lib/domain/types";
import { recordActionLog } from "@/lib/services/audit";

export interface TeamMemberPatchInput {
  userId: string;
  role?: MemberRole;
  isActive?: boolean;
  jobTitle?: string | null;
  phoneE164?: string | null;
}

/**
 * Updates team member role, active state, or profile metadata while enforcing
 * owner-only role delegation and preventing demotion/deactivation of the last active owner.
 */
export async function updateTeamMemberMembership(
  adminDb: SupabaseClient,
  actor: AuthenticatedActor,
  input: TeamMemberPatchInput
): Promise<void> {
  if (!hasPermission(actor.role, "team:manage")) {
    throw new AuthError("Role lacks permission 'team:manage'", 403);
  }

  if (input.role !== undefined && !hasPermission(actor.role, "roles:manage")) {
    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "team.role_change",
      entityType: "membership",
      entityId: input.userId,
      status: "denied",
      errorMessage: "Only studio owners can change member roles",
    });
    throw new AuthError("Only studio owners can modify team roles", 403);
  }

  if (input.userId === actor.userId && input.isActive === false) {
    throw new AuthError("You cannot deactivate your own membership", 400);
  }

  const { data: target, error: targetError } = await adminDb
    .from("memberships")
    .select("user_id, role, is_active")
    .eq("organization_id", actor.organizationId)
    .eq("user_id", input.userId)
    .maybeSingle();

  if (targetError || !target) {
    throw new AuthError("Team member not found in organization", 404);
  }

  const isDemotingOwner =
    target.role === "owner" &&
    input.role !== undefined &&
    input.role !== "owner";
  const isDeactivatingOwner =
    target.role === "owner" && input.isActive === false;

  if (isDemotingOwner || isDeactivatingOwner) {
    const { data: activeOwners } = await adminDb
      .from("memberships")
      .select("user_id")
      .eq("organization_id", actor.organizationId)
      .eq("role", "owner")
      .eq("is_active", true);

    const activeOwnerIds = new Set(
      ((activeOwners ?? []) as Array<{ user_id: string }>).map((o) => o.user_id)
    );
    const remainingOwners = Array.from(activeOwnerIds).filter(
      (id) => id !== input.userId
    ).length;

    if (remainingOwners === 0) {
      await recordActionLog(adminDb, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        actorChannel: "web",
        actionName: "team.role_change",
        entityType: "membership",
        entityId: input.userId,
        status: "denied",
        errorMessage:
          "Blocked demotion or deactivation of the last active owner",
      });
      throw new AuthError(
        "Cannot demote or deactivate the last active owner. Promote another owner first.",
        400
      );
    }
  }

  const membershipPatch: Record<string, unknown> = {};
  if (input.role !== undefined) membershipPatch.role = input.role;
  if (input.isActive !== undefined) membershipPatch.is_active = input.isActive;

  if (Object.keys(membershipPatch).length > 0) {
    const { error } = await adminDb
      .from("memberships")
      .update(membershipPatch)
      .eq("organization_id", actor.organizationId)
      .eq("user_id", input.userId);
    if (error) throw new Error(error.message);
  }

  const profilePatch: Record<string, unknown> = {};
  if (input.jobTitle !== undefined) profilePatch.job_title = input.jobTitle;
  if (input.phoneE164 !== undefined) profilePatch.phone_e164 = input.phoneE164;

  if (Object.keys(profilePatch).length > 0) {
    await adminDb.from("profiles").update(profilePatch).eq("id", input.userId);
  }

  await recordActionLog(adminDb, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    actorChannel: "web",
    actionName: "team.member_update",
    entityType: "membership",
    entityId: input.userId,
    status: "success",
    inputSummary: { ...membershipPatch, ...profilePatch },
  });
}
