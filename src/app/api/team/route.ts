import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { updateMemberRoleSchema, uuidSchema } from "@/lib/domain/schemas";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { updateTeamMemberMembership } from "@/lib/services/team";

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

    await updateTeamMemberMembership(adminDb, actor, input);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
