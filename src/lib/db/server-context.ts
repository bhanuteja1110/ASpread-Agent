import type { SupabaseClient } from "@supabase/supabase-js";
import { AuthError, requireAuthenticatedActor } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import type { AuthenticatedActor, PermissionKey } from "@/lib/domain/types";

export async function getProtectedRouteContext(
  permission?: PermissionKey
): Promise<{
  actor: AuthenticatedActor;
  db: SupabaseClient;
  adminDb: SupabaseClient;
}> {
  const actor = await requireAuthenticatedActor(permission);
  const serverDb = await createSupabaseServerClient();
  const adminDb = createSupabaseAdminClient();
  const db = serverDb ?? adminDb;

  if (!db) {
    throw new AuthError("Database client is not configured", 503);
  }

  return {
    actor,
    db,
    adminDb: adminDb ?? db,
  };
}
