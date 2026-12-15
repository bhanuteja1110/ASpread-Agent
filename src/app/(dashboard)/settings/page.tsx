import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { getIntegrationHealth, getPublicEnv } from "@/lib/env";
import type {
  AIPermission,
  BusinessSettings,
  Organization,
} from "@/lib/domain/types";
import { SettingsClient } from "@/components/modules/settings/SettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const actor = await requireAuthenticatedActor();
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  const [orgRes, settingsRes, permsRes] = await Promise.all([
    db
      .from("organizations")
      .select("*")
      .eq("id", actor.organizationId)
      .single(),
    db
      .from("business_settings")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .single(),
    db
      .from("ai_permissions")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .order("tool_name", { ascending: true }),
  ]);

  const health = getIntegrationHealth();
  const pub = getPublicEnv();

  return (
    <SettingsClient
      organization={orgRes.data as Organization}
      initialSettings={settingsRes.data as BusinessSettings}
      initialPermissions={(permsRes.data ?? []) as AIPermission[]}
      health={health}
      canEditSettings={hasPermission(actor.role, "settings:manage")}
      isOwner={actor.role === "owner"}
      appUrl={pub.appUrl}
    />
  );
}
