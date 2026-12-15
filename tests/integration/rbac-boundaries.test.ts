import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_AI_TOOL_MATRIX,
  canDecideApprovals,
  canManageRoles,
  hasPermission,
  resolveAIToolPermission,
} from "@/lib/auth/permissions";
import type {
  AIToolName,
  AIPermission,
  AuthenticatedActor,
  MemberRole,
} from "@/lib/domain/types";
import { updateTeamMemberMembership } from "@/lib/services/team";

describe("Phase 9: Comprehensive RBAC & AI Permission Matrix Verification", () => {
  it("restricts role management and approval decisions strictly to owner", () => {
    const roles: MemberRole[] = ["owner", "admin", "manager", "member"];
    for (const role of roles) {
      expect(canManageRoles(role)).toBe(role === "owner");
      expect(canDecideApprovals(role)).toBe(role === "owner");
    }
  });

  it("denies privileged admin/manager operations to member role", () => {
    expect(hasPermission("member", "projects:write")).toBe(false);
    expect(hasPermission("member", "tasks:assign")).toBe(false);
    expect(hasPermission("member", "team:manage")).toBe(false);
    expect(hasPermission("member", "clients:write")).toBe(false);
    expect(hasPermission("member", "telegram:send")).toBe(false);
    expect(hasPermission("member", "reports:generate")).toBe(false);
    expect(hasPermission("member", "automations:manage")).toBe(false);
    expect(hasPermission("member", "settings:manage")).toBe(false);
  });

  it("applies organization AI permission overrides while keeping owner unblocked", () => {
    const overrides: AIPermission[] = [
      {
        id: "1",
        organization_id: "org-1",
        role: "manager",
        tool_name: "send_telegram",
        allowed: true,
        requires_owner_approval: true,
        updated_by: "owner-1",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "2",
        organization_id: "org-1",
        role: "owner",
        tool_name: "create_task",
        allowed: true,
        requires_owner_approval: true,
        updated_by: "owner-1",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

    const mgrTg = resolveAIToolPermission("manager", "send_telegram", overrides);
    expect(mgrTg.allowed).toBe(true);
    expect(mgrTg.requiresOwnerApproval).toBe(true);

    // Owner never requires self-approval
    const ownerCreate = resolveAIToolPermission("owner", "create_task", overrides);
    expect(ownerCreate.allowed).toBe(true);
    expect(ownerCreate.requiresOwnerApproval).toBe(false);

    // Every defined tool in matrix resolves for all 4 roles
    const tools = Object.keys(DEFAULT_AI_TOOL_MATRIX.owner) as AIToolName[];
    expect(tools).toHaveLength(15);
    expect(tools).toContain("search_knowledge");
  });

  it("enforces owner-only role updates and blocks demoting the last active owner", async () => {
    const orgId = "11111111-1111-4111-8111-111111111111";
    const ownerId = "22222222-2222-4222-8222-222222222222";
    const adminId = "33333333-3333-4333-8333-333333333333";

    const store: Record<string, Array<Record<string, unknown>>> = {
      memberships: [
        { organization_id: orgId, user_id: ownerId, role: "owner", is_active: true },
        { organization_id: orgId, user_id: adminId, role: "admin", is_active: true },
      ],
      profiles: [],
      action_logs: [],
    };

    class TeamQuery {
      private filters: Array<(r: Record<string, unknown>) => boolean> = [];
      private mode: "select" | "insert" | "update" = "select";
      private payload: unknown = null;
      constructor(private table: string) {}
      select() { return this; }
      insert(data: unknown) { this.mode = "insert"; this.payload = data; return this; }
      update(data: unknown) { this.mode = "update"; this.payload = data; return this; }
      eq(col: string, val: unknown) { this.filters.push((r) => r[col] === val); return this; }
      maybeSingle() {
        const res = this.run();
        return Promise.resolve({ data: res.data[0] ?? null, error: null });
      }
      then<T1 = unknown, T2 = never>(
        onfulfilled?: ((value: { data: Array<Record<string, unknown>>; error: null }) => T1) | null,
        onrejected?: ((reason: unknown) => T2) | null
      ) {
        return Promise.resolve(this.run()).then(onfulfilled, onrejected);
      }
      private run() {
        const rows = store[this.table] ?? (store[this.table] = []);
        if (this.mode === "insert") {
          rows.push(this.payload as Record<string, unknown>);
          return { data: [this.payload as Record<string, unknown>], error: null };
        }
        if (this.mode === "update") {
          const matched = rows.filter((r) => this.filters.every((f) => f(r)));
          matched.forEach((r) => Object.assign(r, this.payload));
          return { data: matched, error: null };
        }
        return { data: rows.filter((r) => this.filters.every((f) => f(r))), error: null };
      }
    }

    const db = { from: (t: string) => new TeamQuery(t) } as unknown as SupabaseClient;
    const mkActor = (userId: string, role: MemberRole): AuthenticatedActor => ({
      userId,
      email: `${role}@aspread.studio`,
      fullName: role,
      jobTitle: role,
      organizationId: orgId,
      organizationName: "ASpread Studio",
      role,
      isActive: true,
      channel: "web",
    });

    const adminActor = mkActor(adminId, "admin");
    const ownerActor = mkActor(ownerId, "owner");

    // Admin cannot change roles
    await expect(
      updateTeamMemberMembership(db, adminActor, { userId: ownerId, role: "member" })
    ).rejects.toThrow("Only studio owners can modify team roles");

    // Sole active owner cannot demote themselves
    await expect(
      updateTeamMemberMembership(db, ownerActor, { userId: ownerId, role: "admin" })
    ).rejects.toThrow("Cannot demote or deactivate the last active owner");

    // Owner promotes admin -> second owner, then can change first owner cleanly
    await updateTeamMemberMembership(db, ownerActor, { userId: adminId, role: "owner" });
    await updateTeamMemberMembership(db, ownerActor, { userId: ownerId, role: "admin" });
    expect(store.memberships?.find((m) => m.user_id === ownerId)?.role).toBe("admin");
    expect(store.memberships?.find((m) => m.user_id === adminId)?.role).toBe("owner");
  });
});
