import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { getIntegrationHealth } from "@/lib/env";
import type { Invitation, MemberRole, WhatsAppContact } from "@/lib/domain/types";
import { TeamClient, type TeamMemberView } from "@/components/modules/team/TeamClient";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const actor = await requireAuthenticatedActor("team:read");
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  const canManageTeam = hasPermission(actor.role, "team:manage");

  const [membershipsRes, profilesRes, tasksRes, contactsRes, invitesRes] =
    await Promise.all([
      db
        .from("memberships")
        .select("user_id, role, is_active")
        .eq("organization_id", actor.organizationId)
        .order("created_at", { ascending: true }),
      db.from("profiles").select("id, full_name, email, job_title, phone_e164"),
      db
        .from("tasks")
        .select("primary_assignee_id, status")
        .eq("organization_id", actor.organizationId),
      db
        .from("whatsapp_contacts")
        .select("*")
        .eq("organization_id", actor.organizationId),
      canManageTeam
        ? db
            .from("invitations")
            .select("*")
            .eq("organization_id", actor.organizationId)
            .order("created_at", { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [] }),
    ]);

  const profileMap = new Map(
    (profilesRes.data ?? []).map((p: Record<string, unknown>) => [
      p.id as string,
      p,
    ])
  );
  const contactMap = new Map(
    (contactsRes.data ?? [])
      .filter((c: Record<string, unknown>) => c.user_id)
      .map((c: Record<string, unknown>) => [
        c.user_id as string,
        c as unknown as WhatsAppContact,
      ])
  );

  const openTaskCounts = new Map<string, number>();
  for (const t of tasksRes.data ?? []) {
    if (t.status !== "done" && t.primary_assignee_id) {
      const uid = t.primary_assignee_id as string;
      openTaskCounts.set(uid, (openTaskCounts.get(uid) ?? 0) + 1);
    }
  }

  const members: TeamMemberView[] = (membershipsRes.data ?? []).map((m) => {
    const uid = m.user_id as string;
    const p = profileMap.get(uid) as
      | {
          full_name?: string;
          email?: string;
          job_title?: string | null;
          phone_e164?: string | null;
        }
      | undefined;
    return {
      userId: uid,
      fullName: p?.full_name ?? "Studio Member",
      email: p?.email ?? "",
      jobTitle: p?.job_title ?? null,
      phoneE164: p?.phone_e164 ?? null,
      role: m.role as MemberRole,
      isActive: Boolean(m.is_active),
      openTasks: openTaskCounts.get(uid) ?? 0,
      whatsappContact: contactMap.get(uid) ?? null,
    };
  });

  const health = getIntegrationHealth();

  return (
    <TeamClient
      initialMembers={members}
      initialInvitations={(invitesRes.data ?? []) as Invitation[]}
      canManageTeam={canManageTeam}
      canManageRoles={hasPermission(actor.role, "roles:manage")}
      whatsappMockMode={health.whatsappMockMode}
    />
  );
}
