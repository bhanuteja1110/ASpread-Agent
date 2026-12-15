import { NextResponse } from "next/server";
import { generateOpaqueToken, hashTokenSha256 } from "@/lib/auth/crypto";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { createInvitationSchema } from "@/lib/domain/schemas";
import { getServerEnv, resolveAppBaseUrl } from "@/lib/env";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { recordActionLog } from "@/lib/services/audit";

export async function GET() {
  try {
    const { actor, db } = await getProtectedRouteContext("team:manage");
    const { data, error } = await db
      .from("invitations")
      .select("id, email, full_name, role, job_title, phone_e164, expires_at, accepted_at, revoked_at, created_at")
      .eq("organization_id", actor.organizationId)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) throw new Error(error.message);
    return NextResponse.json({ invitations: data ?? [] });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("team:manage");
    const input = await parseJsonBody(request, createInvitationSchema);
    const serverEnv = getServerEnv();
    const appBaseUrl = resolveAppBaseUrl(request);

    const rawToken = generateOpaqueToken(24);
    const tokenHash = hashTokenSha256(rawToken, serverEnv.inviteTokenSecret);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const { data, error } = await adminDb
      .from("invitations")
      .insert({
        organization_id: actor.organizationId,
        email: input.email.toLowerCase(),
        full_name: input.fullName,
        role: input.role,
        job_title: input.jobTitle ?? null,
        phone_e164: input.phoneE164 ?? null,
        token_hash: tokenHash,
        invited_by: actor.userId,
        expires_at: expiresAt,
      })
      .select("id, email, full_name, role, expires_at")
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Failed to create invitation");
    }

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "team.invitation_create",
      entityType: "invitation",
      entityId: data.id,
      status: "success",
      inputSummary: { email: data.email, role: data.role },
    });

    const inviteUrl = `${appBaseUrl}/invite/${rawToken}`;
    return NextResponse.json(
      { invitation: data, inviteUrl },
      { status: 201 }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
