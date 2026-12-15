import { NextResponse } from "next/server";
import { getIntegrationHealth } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export async function GET() {
  const health = getIntegrationHealth();
  let workspaceInitialized = false;

  if (health.supabaseAdminConfigured) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const { count } = await admin
        .from("organizations")
        .select("id", { count: "exact", head: true });
      workspaceInitialized = (count ?? 0) > 0;
    }
  }

  return NextResponse.json({
    ok: true,
    service: "aspread-ai",
    scope: "text-chat-and-whatsapp-only",
    workspaceInitialized,
    integrations: health,
    timestampUtc: new Date().toISOString(),
  });
}
