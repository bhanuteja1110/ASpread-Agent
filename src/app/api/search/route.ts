import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { listOrganizationTeamOptions } from "@/lib/db/team-lookup";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse } from "@/lib/http/responses";
import {
  buildServerTimingHeader,
  createCorrelationId,
  recordPerfSample,
} from "@/lib/perf/metrics";

export interface GlobalSearchResultItem {
  id: string;
  kind: "project" | "task" | "client" | "member";
  title: string;
  subtitle: string;
  href: string;
}

export async function GET(request: Request) {
  const t0 = performance.now();
  const requestId = createCorrelationId("search");
  try {
    const { actor, db } = await getProtectedRouteContext();
    enforceRateLimit(`search:${actor.userId}`, 45, 60_000);

    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim().toLowerCase();
    if (!q || q.length > 80) {
      return NextResponse.json({ results: [] });
    }

    const dbT0 = performance.now();
    const isManagerUp =
      actor.role === "owner" ||
      actor.role === "admin" ||
      actor.role === "manager";

    const [projRes, taskRes, team, leadsRes] = await Promise.all([
      hasPermission(actor.role, "projects:read")
        ? db
            .from("projects")
            .select("id, name, client_name")
            .eq("organization_id", actor.organizationId)
            .limit(40)
        : Promise.resolve({ data: [] }),
      hasPermission(actor.role, "tasks:read")
        ? isManagerUp
          ? db
              .from("tasks")
              .select("id, title, status, blocker_reason")
              .eq("organization_id", actor.organizationId)
              .limit(60)
          : db
              .from("tasks")
              .select("id, title, status, blocker_reason, primary_assignee_id, created_by")
              .eq("organization_id", actor.organizationId)
              .or(
                `primary_assignee_id.eq.${actor.userId},created_by.eq.${actor.userId}`
              )
              .limit(60)
        : Promise.resolve({ data: [] }),
      listOrganizationTeamOptions(db, actor.organizationId).catch(() => []),
      hasPermission(actor.role, "clients:read")
        ? db
            .from("client_leads")
            .select("id, company_name, contact_name, status")
            .eq("organization_id", actor.organizationId)
            .limit(40)
        : Promise.resolve({ data: [] }),
    ]);
    const dbMs = performance.now() - dbT0;

    const projects = (projRes.data ?? []) as Array<{
      id: string;
      name: string;
      client_name: string | null;
    }>;
    const tasks = (taskRes.data ?? []) as Array<{
      id: string;
      title: string;
      status: string;
      blocker_reason: string | null;
    }>;
    const leads = (leadsRes.data ?? []) as Array<{
      id: string;
      company_name: string;
      contact_name: string;
      status: string;
    }>;

    const results: GlobalSearchResultItem[] = [];

    for (const p of projects) {
      if (
        p.name.toLowerCase().includes(q) ||
        (p.client_name ?? "").toLowerCase().includes(q)
      ) {
        results.push({
          id: `proj-${p.id}`,
          kind: "project",
          title: p.name,
          subtitle: p.client_name ? `Client: ${p.client_name}` : "Project",
          href: `/projects/${p.id}`,
        });
        if (results.length >= 16) break;
      }
    }

    for (const t of tasks) {
      if (
        t.title.toLowerCase().includes(q) ||
        (t.blocker_reason ?? "").toLowerCase().includes(q)
      ) {
        results.push({
          id: `task-${t.id}`,
          kind: "task",
          title: t.title,
          subtitle: `Task · ${t.status.replace(/_/g, " ")}`,
          href: `/tasks/${t.id}`,
        });
        if (results.length >= 16) break;
      }
    }

    for (const l of leads) {
      if (
        l.company_name.toLowerCase().includes(q) ||
        l.contact_name.toLowerCase().includes(q)
      ) {
        results.push({
          id: `lead-${l.id}`,
          kind: "client",
          title: l.company_name,
          subtitle: `${l.contact_name} · ${l.status.replace(/_/g, " ")}`,
          href: "/clients",
        });
        if (results.length >= 16) break;
      }
    }

    for (const m of team) {
      if (
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
      ) {
        results.push({
          id: `member-${m.userId}`,
          kind: "member",
          title: m.fullName,
          subtitle: `${m.role} · ${m.email}`,
          href: "/team",
        });
        if (results.length >= 16) break;
      }
    }

    const totalMs = performance.now() - t0;
    recordPerfSample({
      requestId,
      category: "api",
      operation: "search",
      durationMs: totalMs,
      dbMs,
      ok: true,
    });

    return NextResponse.json(
      { results: results.slice(0, 12) },
      {
        headers: {
          "X-Request-Id": requestId,
          "Server-Timing": buildServerTimingHeader([
            { name: "db", durMs: dbMs },
            { name: "total", durMs: totalMs },
          ]),
        },
      }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
