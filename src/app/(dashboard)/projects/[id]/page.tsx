import { notFound } from "next/navigation";
import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { uuidSchema } from "@/lib/domain/schemas";
import { getProjectWithDetails } from "@/lib/services/projects";
import { ProjectDetailClient } from "@/components/modules/projects/ProjectDetailClient";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireAuthenticatedActor("projects:read");
  const { id } = await params;
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) {
    notFound();
  }

  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  let details: Awaited<ReturnType<typeof getProjectWithDetails>>;
  try {
    details = await getProjectWithDetails(db, actor, parsed.data);
  } catch {
    notFound();
  }

  return (
    <ProjectDetailClient
      initialProject={details.project}
      initialMilestones={details.milestones}
      tasks={details.tasks}
      canEdit={hasPermission(actor.role, "projects:write")}
    />
  );
}
