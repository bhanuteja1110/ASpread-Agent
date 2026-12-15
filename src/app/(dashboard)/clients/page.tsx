import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { listOrganizationTeamOptions } from "@/lib/db/team-lookup";
import { listLeads } from "@/lib/services/leads";
import { ClientsClient } from "@/components/modules/clients/ClientsClient";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const actor = await requireAuthenticatedActor();
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  const [leads, team] = await Promise.all([
    listLeads(db, actor),
    listOrganizationTeamOptions(db, actor.organizationId),
  ]);

  return (
    <ClientsClient
      initialLeads={leads}
      team={team}
      canEdit={hasPermission(actor.role, "clients:write")}
    />
  );
}
