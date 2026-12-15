import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { listOrganizationTeamOptions } from "@/lib/db/team-lookup";
import { listProjects } from "@/lib/services/projects";
import { listTasks } from "@/lib/services/tasks";
import { TasksClient } from "@/components/modules/tasks/TasksClient";

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  const actor = await requireAuthenticatedActor("tasks:read");
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  const [tasks, projects, team] = await Promise.all([
    listTasks(db, actor),
    listProjects(db, actor),
    listOrganizationTeamOptions(db, actor.organizationId),
  ]);

  return (
    <TasksClient
      initialTasks={tasks}
      projects={projects}
      team={team}
      canCreateAndAssign={hasPermission(actor.role, "tasks:assign")}
    />
  );
}
