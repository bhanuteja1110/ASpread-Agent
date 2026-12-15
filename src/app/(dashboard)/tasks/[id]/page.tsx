import { notFound } from "next/navigation";
import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { listOrganizationTeamOptions } from "@/lib/db/team-lookup";
import { uuidSchema } from "@/lib/domain/schemas";
import { getTaskWithDetails } from "@/lib/services/tasks";
import { TaskDetailClient } from "@/components/modules/tasks/TaskDetailClient";

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireAuthenticatedActor("tasks:read");
  const { id } = await params;
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) {
    notFound();
  }

  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  let details: Awaited<ReturnType<typeof getTaskWithDetails>>;
  let team: Awaited<ReturnType<typeof listOrganizationTeamOptions>>;
  try {
    [details, team] = await Promise.all([
      getTaskWithDetails(db, actor, parsed.data),
      listOrganizationTeamOptions(db, actor.organizationId),
    ]);
  } catch {
    notFound();
  }

  return (
    <TaskDetailClient
      initialTask={details.task}
      initialAssignees={details.assignees}
      initialComments={details.comments}
      team={team}
      canReassign={hasPermission(actor.role, "tasks:assign")}
    />
  );
}
