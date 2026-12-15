import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import type { GeneratedReportRecord } from "@/lib/services/reports";
import { ReportsClient } from "@/components/modules/reports/ReportsClient";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const actor = await requireAuthenticatedActor();
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  const canGenerate = hasPermission(actor.role, "reports:generate");

  const { data } = canGenerate
    ? await db
        .from("operational_reports")
        .select("*")
        .eq("organization_id", actor.organizationId)
        .order("created_at", { ascending: false })
        .limit(20)
    : { data: [] };

  return (
    <ReportsClient
      initialReports={(data ?? []) as GeneratedReportRecord[]}
      canGenerate={canGenerate}
    />
  );
}
