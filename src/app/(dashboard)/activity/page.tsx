import { requireAuthenticatedActor } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import type { ActionLog, Approval, NotificationLog } from "@/lib/domain/types";
import { ActivityClient } from "@/components/modules/activity/ActivityClient";

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const actor = await requireAuthenticatedActor();
  const db =
    (await createSupabaseServerClient()) ?? createSupabaseAdminClient();
  if (!db) return null;

  const isManagerUp =
    actor.role === "owner" ||
    actor.role === "admin" ||
    actor.role === "manager";

  const [actionsRes, notifRes, approvalsRes] = await Promise.all([
    isManagerUp
      ? db
          .from("action_logs")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .order("created_at", { ascending: false })
          .limit(50)
      : db
          .from("action_logs")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .eq("actor_user_id", actor.userId)
          .order("created_at", { ascending: false })
          .limit(50),
    isManagerUp
      ? db
          .from("notification_logs")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .order("created_at", { ascending: false })
          .limit(50)
      : db
          .from("notification_logs")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .eq("recipient_user_id", actor.userId)
          .order("created_at", { ascending: false })
          .limit(50),
    actor.role === "owner" || actor.role === "admin"
      ? db
          .from("approvals")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .order("created_at", { ascending: false })
          .limit(30)
      : db
          .from("approvals")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .eq("requested_by", actor.userId)
          .order("created_at", { ascending: false })
          .limit(30),
  ]);

  return (
    <ActivityClient
      actionLogs={(actionsRes.data ?? []) as ActionLog[]}
      notificationLogs={(notifRes.data ?? []) as NotificationLog[]}
      approvals={(approvalsRes.data ?? []) as Approval[]}
      isOwner={actor.role === "owner"}
    />
  );
}
