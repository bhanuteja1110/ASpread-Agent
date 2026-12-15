import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { updateMemberRoleSchema, uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { recordActionLog } from "@/lib/services/audit";
import { hasPermission } from "@/lib/auth/permissions";

const patchTeamSchema = updateMemberRoleSchema.extend({
  userId: uuidSchema,
});

export async function GET() {
  try {
    const { actor, db } = await getProtectedRouteContext("team:read");

    const [{ data: memberships }, { data: profiles }, { data: contacts }] =
      await Promise.all([
        db
          .from("memberships")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .order("created_at", { ascending: true }),
        db
          .from("profiles")
          .select("id, email, full_name, job_title, phone_e164"),
        db
          .from("telegram_contacts")
          .select("*")
          .eq("organization_id", actor.organizationId),
      ]);

    const profileMap = new Map(
      (profiles ?? []).map((p: Record<string, unknown>) => [p.id as string, p])
    );
    const contactMap = new Map(
      (contacts ?? [])
        .filter((c: Record<string, unknown>) => c.user_id)
        .map((c: Record<string, unknown>) => [c.user_id as string, c])
    );

    const members = (memberships ?? []).map((m: Record<string, unknown>) => {
      const uid = m.user_id as string;
      return {
        ...m,
        profile: profileMap.get(uid) ?? null,
        telegramContact: contactMap.get(uid) ?? null,
      };
    });

    return NextResponse.json({ members });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("team:manage");
    const input = await parseJsonBody(request, patchTeamSchema);

    // Strictly enforce owner-only role & active status changes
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
      return NextResponse.json(
        { error: "Only studio owners can modify team roles" },
        { status: 403 }
      );
    }

    if (input.userId === actor.userId && input.isActive === false) {
      return NextResponse.json(
        { error: "You cannot deactivate your own membership" },
        { status: 400 }
      );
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

    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
