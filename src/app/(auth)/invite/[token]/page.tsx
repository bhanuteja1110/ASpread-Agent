import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { hashTokenSha256 } from "@/lib/auth/crypto";
import { isExpiredTimestamp } from "@/lib/domain/dates";
import { getServerEnv } from "@/lib/env";
import { InviteAcceptClient } from "@/components/modules/auth/InviteAcceptClient";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const admin = createSupabaseAdminClient();

  if (!admin) {
    return (
      <InviteAcceptClient
        token={token}
        valid={false}
        errorMessage="Invitation verification is temporarily unavailable. Contact your workspace administrator."
      />
    );
  }

  const env = getServerEnv();
  const tokenHash = hashTokenSha256(token, env.inviteTokenSecret);

  const { data: invite } = await admin
    .from("invitations")
    .select("email, full_name, role, phone_e164, expires_at, accepted_at, revoked_at, organization_id")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (
    !invite ||
    invite.accepted_at ||
    invite.revoked_at ||
    isExpiredTimestamp(invite.expires_at)
  ) {
    return (
      <InviteAcceptClient
        token={token}
        valid={false}
        errorMessage="Invitation is invalid, revoked, already accepted, or expired."
      />
    );
  }

  const { data: org } = await admin
    .from("organizations")
    .select("name")
    .eq("id", invite.organization_id)
    .maybeSingle();

  return (
    <InviteAcceptClient
      token={token}
      valid={true}
      invite={{
        email: invite.email,
        fullName: invite.full_name,
        role: invite.role,
        organizationName: org?.name ?? "ASpread Studio",
        phoneE164: invite.phone_e164,
      }}
    />
  );
}
