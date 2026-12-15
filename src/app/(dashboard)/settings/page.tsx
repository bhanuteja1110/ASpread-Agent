import { requireAuthenticatedActor } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { getIntegrationHealth, getPublicEnv } from "@/lib/env";
import { evaluateStaticIntegrationHealth } from "@/lib/integrations/health";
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
      .maybeSingle(),
    db
      .from("business_settings")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .maybeSingle(),
    db
      .from("ai_permissions")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .order("tool_name", { ascending: true }),
  ]);

  const health = getIntegrationHealth();
  const healthReport = evaluateStaticIntegrationHealth();
  const pub = getPublicEnv();

  const fallbackOrganization: Organization = (orgRes.data as Organization | null) ?? {
    id: actor.organizationId,
    name: actor.organizationName,
    slug: "aspread-studio",
    timezone: "Asia/Kolkata",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const fallbackSettings: BusinessSettings = (settingsRes.data as BusinessSettings | null) ?? {
    id: actor.organizationId,
    organization_id: actor.organizationId,
    ai_provider: health.aiProvider,
    ai_model: health.aiModel,
    whatsapp_enabled: health.whatsappOutboundConfigured,
    whatsapp_phone_number_id: null,
    whatsapp_business_account_id: null,
    whatsapp_default_template: "aspread_task_notification",
    daily_report_time_ist: "19:00",
    updated_by: actor.userId,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  return (
    <SettingsClient
      organization={fallbackOrganization}
      initialSettings={fallbackSettings}
      initialPermissions={(permsRes.data ?? []) as AIPermission[]}
      initialHealthReport={healthReport}
      canEditSettings={hasPermission(actor.role, "settings:manage")}
      isOwner={actor.role === "owner"}
      appUrl={pub.appUrl}
    />
  );
}
