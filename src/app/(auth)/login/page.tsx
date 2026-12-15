import { redirect } from "next/navigation";
import { getIntegrationHealth } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { getAuthenticatedActor } from "@/lib/auth/session";
import { LoginClient } from "@/components/modules/auth/LoginClient";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const actor = await getAuthenticatedActor();
  if (actor) {
    redirect("/");
  }

  const health = getIntegrationHealth();
  let workspaceInitialized = false;

  if (health.supabaseAdminConfigured) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const { count } = await admin
        .from("organizations")
        .select("id", { count: "exact", head: true });
      workspaceInitialized = (count ?? 0) > 0;
    }
  }

  const params = await searchParams;
  const initialError =
    params.error === "auth_callback_failed"
      ? "Authentication callback could not be verified. Please sign in again."
      : undefined;

  return (
    <LoginClient
      workspaceInitialized={workspaceInitialized}
      health={health}
      initialError={initialError}
    />
  );
}
