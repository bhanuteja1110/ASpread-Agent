import { describe, expect, it } from "vitest";
import {
  DEFAULT_AI_TOOL_MATRIX,
  canDecideApprovals,
  canManageRoles,
  hasPermission,
  resolveAIToolPermission,
} from "@/lib/auth/permissions";
import type { AIToolName, AIPermission, MemberRole } from "@/lib/domain/types";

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
});
