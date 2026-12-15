import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { getIntegrationHealth } from "@/lib/env";
import type { AutomationConfig, AutomationRun } from "@/lib/domain/types";
import { AutomationsClient } from "@/components/modules/automations/AutomationsClient";

export const dynamic = "force-dynamic";

export default async function AutomationsPage() {
  const actor = await requireAuthenticatedActor("projects:read");
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  const [{ data: configs }, { data: runs }] = await Promise.all([
    db
      .from("automation_configs")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .order("workflow_code", { ascending: true }),
    actor.role === "member"
      ? Promise.resolve({ data: [] })
      : db
          .from("automation_runs")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .order("created_at", { ascending: false })
          .limit(30),
  ]);

  const health = getIntegrationHealth();

  return (
    <AutomationsClient
      initialConfigs={(configs ?? []) as AutomationConfig[]}
      initialRuns={(runs ?? []) as AutomationRun[]}
      canManage={hasPermission(actor.role, "automations:manage")}
      n8nConfigured={health.n8nConfigured}
    />
  );
}
