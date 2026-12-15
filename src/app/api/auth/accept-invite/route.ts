import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { acceptInvitationSchema } from "@/lib/domain/schemas";
import { hashTokenSha256 } from "@/lib/auth/crypto";
import { getServerEnv } from "@/lib/env";
import { enforceRateLimit, getClientIp } from "@/lib/http/rate-limit";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";

export async function POST(request: Request) {
  try {
    enforceRateLimit(`auth:accept_invite:${getClientIp(request)}`, 10, 60_000);
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json(
        { error: "Supabase admin configuration is unavailable" },
        { status: 503 }
      );
    }

    const input = await parseJsonBody(request, acceptInvitationSchema);
    const env = getServerEnv();
    const tokenHash = hashTokenSha256(input.token, env.inviteTokenSecret);

    const { data: invite, error: inviteError } = await admin
      .from("invitations")
      .select("*")
      .eq("token_hash", tokenHash)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .maybeSingle();

    if (inviteError || !invite) {
      return NextResponse.json(
        { error: "Invitation token is invalid or has already been used" },
        { status: 404 }
      );
    }

    if (new Date(invite.expires_at).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "This invitation has expired. Request a fresh invite from your studio owner." },
        { status: 410 }
      );
    }

    const { data: createdAuth, error: authError } =
      await admin.auth.admin.createUser({
        email: invite.email,
        password: input.password,
        email_confirm: true,
        user_metadata: {
          full_name: input.fullName,
        },
      });

    if (authError || !createdAuth.user) {
      return NextResponse.json(
        { error: authError?.message ?? "Could not create team member account" },
        { status: 400 }
      );
    }

    const userId = createdAuth.user.id;
    const phone =
      (input.phoneE164 ? input.phoneE164.trim() : null) ??
      invite.phone_e164 ??
      null;

    await admin.from("profiles").upsert({
      id: userId,
      email: invite.email,
      full_name: input.fullName,
      job_title: invite.job_title,
      phone_e164: phone,
    });

    await admin.from("memberships").insert({
      organization_id: invite.organization_id,
      user_id: userId,
      role: invite.role,
      is_active: true,
    });

    if (phone) {
      await admin.from("whatsapp_contacts").upsert(
        {
          organization_id: invite.organization_id,
          user_id: userId,
          phone_e164: phone,
          display_name: input.fullName,
          is_verified: false,
          opted_in: true,
        },
        { onConflict: "organization_id,phone_e164" }
      );
    }

    await admin
      .from("invitations")
      .update({ accepted_at: new Date().toISOString() })
      .eq("id", invite.id);

    await admin.from("action_logs").insert({
      organization_id: invite.organization_id,
      actor_user_id: userId,
      actor_channel: "web",
      action_name: "team.invitation_accepted",
      entity_type: "membership",
      entity_id: userId,
      status: "success",
      input_summary: { email: invite.email, role: invite.role },
      output_summary: { fullName: input.fullName },
    });

    return NextResponse.json({
      ok: true,
      email: invite.email,
      message: "Account activated. Please sign in with your email and password.",
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
