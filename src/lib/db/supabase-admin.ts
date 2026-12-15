import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";

let cachedAdminClient: SupabaseClient | null = null;

/**
 * Server-only privileged Supabase client.
 * NEVER import this in Client Components or browser bundles.
 */
export function createSupabaseAdminClient(): SupabaseClient | null {
  if (typeof window !== "undefined") {
    throw new Error("createSupabaseAdminClient must never run in the browser");
  }

  const { supabaseUrl, supabaseSecretKey, supabaseAdminConfigured } =
    getServerEnv();

  if (!supabaseAdminConfigured) {
    return null;
  }

  if (!cachedAdminClient) {
    cachedAdminClient = createClient(supabaseUrl, supabaseSecretKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return cachedAdminClient;
}
