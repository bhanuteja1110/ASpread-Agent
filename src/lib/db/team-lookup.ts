import type { SupabaseClient } from "@supabase/supabase-js";
import type { MemberRole } from "@/lib/domain/types";

export interface TeamOption {
  userId: string;
  fullName: string;
  email: string;
  role: MemberRole;
  isActive: boolean;
}

export async function listOrganizationTeamOptions(
  db: SupabaseClient,
  organizationId: string
): Promise<TeamOption[]> {
  const { data: memberships } = await db
    .from("memberships")
    .select("user_id, role, is_active")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: true });

  const userIds = (memberships ?? []).map((m) => m.user_id as string);
  if (userIds.length === 0) return [];

  const { data: profiles } = await db
    .from("profiles")
    .select("id, full_name, email")
    .in("id", userIds);

  const profileMap = new Map(
    (profiles ?? []).map((p) => [
      p.id as string,
      { fullName: p.full_name as string, email: p.email as string },
    ])
  );

  return (memberships ?? []).map((m) => {
    const profile = profileMap.get(m.user_id as string);
    return {
      userId: m.user_id as string,
      fullName: profile?.fullName ?? "Studio Member",
      email: profile?.email ?? "",
      role: m.role as MemberRole,
      isActive: Boolean(m.is_active),
    };
  });
}
