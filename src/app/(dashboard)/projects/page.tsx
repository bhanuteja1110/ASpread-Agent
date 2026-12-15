import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { listOrganizationTeamOptions } from "@/lib/db/team-lookup";
import { listProjects } from "@/lib/services/projects";
import { ProjectsClient } from "@/components/modules/projects/ProjectsClient";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const actor = await requireAuthenticatedActor("projects:read");
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  const [projects, team] = await Promise.all([
    listProjects(db, actor),
    listOrganizationTeamOptions(db, actor.organizationId),
  ]);

  return (
    <ProjectsClient
      initialProjects={projects}
      team={team}
      canEdit={hasPermission(actor.role, "projects:write")}
    />
  );
}
