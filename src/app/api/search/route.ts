import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/auth/permissions";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { listOrganizationTeamOptions } from "@/lib/db/team-lookup";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse } from "@/lib/http/responses";
import { listLeads } from "@/lib/services/leads";
import { listProjects } from "@/lib/services/projects";
import { listTasks } from "@/lib/services/tasks";

export interface GlobalSearchResultItem {
  id: string;
  kind: "project" | "task" | "client" | "member";
  title: string;
  subtitle: string;
  href: string;
}

export async function GET(request: Request) {
  try {
    const { actor, db } = await getProtectedRouteContext();
    enforceRateLimit(`search:${actor.userId}`, 45, 60_000);

    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim().toLowerCase();
    if (!q || q.length > 80) {
      return NextResponse.json({ results: [] });
    }

    const [projects, tasks, team, leads] = await Promise.all([
      listProjects(db, actor).catch(() => []),
      listTasks(db, actor).catch(() => []),
      listOrganizationTeamOptions(db, actor.organizationId).catch(() => []),
      hasPermission(actor.role, "clients:read")
        ? listLeads(db, actor).catch(() => [])
        : Promise.resolve([]),
    ]);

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

    return NextResponse.json({ results: results.slice(0, 12) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
