import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";

let cachedClient: SupabaseClient | null = null;

export function createSupabaseBrowserClient(): SupabaseClient | null {
  const { supabaseUrl, supabasePublishableKey, supabaseConfigured } =
    getPublicEnv();

  if (!supabaseConfigured) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createBrowserClient(supabaseUrl, supabasePublishableKey);
  }
  return cachedClient;
}
