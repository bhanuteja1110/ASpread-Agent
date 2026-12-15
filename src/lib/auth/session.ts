import * as React from "react";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import type { AuthenticatedActor, MemberRole } from "@/lib/domain/types";
import { hasPermission } from "@/lib/auth/permissions";
import type { PermissionKey } from "@/lib/domain/types";

export class AuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
  }
}

type ReactCacheWrapper = <T extends (...args: never[]) => unknown>(fn: T) => T;
const withRequestCache: ReactCacheWrapper =
  typeof (React as { cache?: ReactCacheWrapper }).cache === "function"
    ? (React as { cache: ReactCacheWrapper }).cache
    : (fn) => fn;

/** Request-scoped Supabase client memoization avoids recreating SSR cookie clients across layout + page. */
export const getCachedServerSupabaseClient = withRequestCache(async () =>
  createSupabaseServerClient()
);

async function resolveAuthenticatedActorUncached(): Promise<AuthenticatedActor | null> {
  const supabase = await getCachedServerSupabaseClient();
  if (!supabase) {
    return null;
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return null;
  }

  const db = createSupabaseAdminClient() ?? supabase;

  const { data: membership, error: memError } = await db
    .from("memberships")
    .select("organization_id, role, is_active")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (memError || !membership) {
    return null;
  }

  const [{ data: profile }, { data: organization }] = await Promise.all([
    db
      .from("profiles")
      .select("email, full_name, job_title")
      .eq("id", user.id)
      .maybeSingle(),
    db
      .from("organizations")
      .select("name")
      .eq("id", membership.organization_id)
      .maybeSingle(),
  ]);

  return {
    userId: user.id,
    email: profile?.email ?? user.email ?? "",
    fullName: profile?.full_name ?? user.email ?? "Team Member",
    jobTitle: profile?.job_title ?? null,
    organizationId: membership.organization_id,
    organizationName: organization?.name ?? "ASpread Studio",
    role: membership.role as MemberRole,
    isActive: Boolean(membership.is_active),
    channel: "web",
  };
}

/**
 * Resolves the authenticated actor strictly from Supabase Auth getUser()
 * and database membership records, deduplicated once per RSC/API request.
 */
export const getAuthenticatedActor = withRequestCache(
  resolveAuthenticatedActorUncached
);

export async function requireAuthenticatedActor(
  permission?: PermissionKey
): Promise<AuthenticatedActor> {
  const actor = await getAuthenticatedActor();
  if (!actor) {
    throw new AuthError("Authentication required", 401);
  }
  if (!actor.isActive) {
    throw new AuthError("Membership is inactive", 403);
  }
  if (permission && !hasPermission(actor.role, permission)) {
    throw new AuthError(
      `Role '${actor.role}' lacks permission '${permission}'`,
      403
    );
  }
  return actor;
}
