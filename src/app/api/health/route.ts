import { NextResponse } from "next/server";
import { getIntegrationHealth } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { evaluateStaticIntegrationHealth } from "@/lib/integrations/health";

export async function GET() {
  const health = getIntegrationHealth();
  const report = evaluateStaticIntegrationHealth();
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
    scope: "text-chat-and-telegram-only",
    workspaceInitialized,
    overallState: report.overallState,
    integrations: health,
    checks: report.items.map((i) => ({
      id: i.id,
      name: i.name,
      configState: i.configState,
      runtimeState: i.runtimeState,
      summary: i.summary,
    })),
    timestampUtc: new Date().toISOString(),
  });
}
