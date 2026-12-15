import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedActor } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import {
  DashboardShell,
  type ShellNotificationItem,
} from "@/components/layout/DashboardShell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const actor = await getAuthenticatedActor();
  if (!actor) {
    redirect("/login");
  }

  const db =
    createSupabaseAdminClient() ?? (await createSupabaseServerClient());

  let attentionCount = 0;
  const notifications: ShellNotificationItem[] = [];

  if (db) {
    const isAdminUp = actor.role === "owner" || actor.role === "admin";
    const isManagerUp = isAdminUp || actor.role === "manager";

    const [approvalsRes, notifRes, failuresRes] = await Promise.all([
      isAdminUp
        ? db
            .from("approvals")
            .select("id, title, action_type, created_at")
            .eq("organization_id", actor.organizationId)
            .eq("status", "pending")
            .order("created_at", { ascending: false })
            .limit(4)
        : db
            .from("approvals")
            .select("id, title, action_type, created_at")
            .eq("organization_id", actor.organizationId)
            .eq("requested_by", actor.userId)
            .eq("status", "pending")
            .order("created_at", { ascending: false })
            .limit(4),
      isManagerUp
        ? db
            .from("notification_logs")
            .select("id, body_preview, status, channel, created_at")
            .eq("organization_id", actor.organizationId)
            .order("created_at", { ascending: false })
            .limit(4)
        : db
            .from("notification_logs")
            .select("id, body_preview, status, channel, created_at")
            .eq("organization_id", actor.organizationId)
            .eq("recipient_user_id", actor.userId)
            .order("created_at", { ascending: false })
            .limit(4),
      isManagerUp
        ? db
            .from("automation_runs")
            .select("id, workflow_code, error_message, created_at")
            .eq("organization_id", actor.organizationId)
            .eq("status", "failed")
            .order("created_at", { ascending: false })
            .limit(3)
        : Promise.resolve({ data: [] }),
    ]);

    const approvals = approvalsRes.data ?? [];
    const failures = failuresRes.data ?? [];
    attentionCount = approvals.length + failures.length;

    for (const a of approvals) {
      notifications.push({
        id: `appr-${a.id as string}`,
        tone: "amber",
        title: `Approval needed: ${a.title as string}`,
        subtitle: String(a.action_type ?? "").replace(/_/g, " "),
        timestamp: a.created_at as string,
        href: "/",
      });
    }

    for (const f of failures) {
      notifications.push({
        id: `fail-${f.id as string}`,
        tone: "red",
        title: `Workflow failed: ${f.workflow_code as string}`,
        subtitle: (f.error_message as string) || "Inspect error log",
        timestamp: f.created_at as string,
        href: "/automations",
      });
    }

    for (const n of notifRes.data ?? []) {
      notifications.push({
        id: `notif-${n.id as string}`,
        tone: n.status === "failed" ? "red" : "blue",
        title: `${String(n.channel ?? "telegram").toUpperCase()} (${n.status as string})`,
        subtitle: String(n.body_preview ?? ""),
        timestamp: n.created_at as string,
        href: "/activity",
      });
    }
  }

  return (
    <DashboardShell
      actor={actor}
      attentionCount={attentionCount}
      notifications={notifications.slice(0, 8)}
    >
      {children}
    </DashboardShell>
  );
}
