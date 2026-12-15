import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AuthError,
  getCachedServerSupabaseClient,
  requireAuthenticatedActor,
} from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import type { AuthenticatedActor, PermissionKey } from "@/lib/domain/types";

export async function getProtectedRouteContext(
  permission?: PermissionKey
): Promise<{
  actor: AuthenticatedActor;
  db: SupabaseClient;
  adminDb: SupabaseClient;
}> {
  const actor = await requireAuthenticatedActor(permission);
  const serverDb = await getCachedServerSupabaseClient();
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
