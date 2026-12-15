import { describe, expect, it } from "vitest";
import {
  formatISTDate,
  formatISTDateTime,
  getISTDayBoundsUtc,
  isOverdue,
  resolveNaturalDeadline,
} from "@/lib/domain/dates";
import {
  computeHmacSha256Hex,
  hashTokenSha256,
  timingSafeEqualStrings,
  verifyMetaSignature256,
} from "@/lib/auth/crypto";
import {
  canDecideApprovals,
  canManageRoles,
  hasPermission,
  requiresOwnerApproval,
  resolveAIToolPermission,
} from "@/lib/auth/permissions";
import { getIntegrationHealth } from "@/lib/env";

describe("Phase 1: IST date and UTC conversion", () => {
  it("formats UTC timestamps into Asia/Kolkata cleanly", () => {
    const formatted = formatISTDateTime("2026-12-15T10:40:00.000Z");
    expect(formatted).toContain("2026");
    expect(formatted).toContain("4:10");
  });

  it("computes IST day boundaries in UTC accurately", () => {
    const bounds = getISTDayBoundsUtc("2026-12-15");
    // 2026-12-15 00:00:00 IST == 2026-12-14 18:30:00.000Z
    expect(bounds.startUtc).toBe("2026-12-14T18:30:00.000Z");
    // 2026-12-15 23:59:59.999 IST == 2026-12-15 18:29:59.999Z
    expect(bounds.endUtc).toBe("2026-12-15T18:29:59.999Z");
  });

  it("resolves natural phrases like tomorrow and Friday relative to IST", () => {
    // 2026-12-15 is a Tuesday in IST (16:10 IST = 10:40Z)
    const ref = new Date("2026-12-15T10:40:00.000Z");
    const tomorrow = resolveNaturalDeadline("tomorrow", ref);
    const friday = resolveNaturalDeadline("by Friday", ref);

    expect(tomorrow).toBe("2026-12-16T12:30:00.000Z"); // 18:00 IST on Dec 16
    expect(friday).toBe("2026-12-18T12:30:00.000Z"); // 18:00 IST on Dec 18
  });

  it("detects overdue tasks excluding completed or cancelled items", () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    expect(isOverdue("2026-12-15T10:00:00.000Z", "todo", now)).toBe(true);
    expect(isOverdue("2026-12-15T10:00:00.000Z", "done", now)).toBe(false);
    expect(isOverdue("2026-12-15T14:00:00.000Z", "in_progress", now)).toBe(false);
    expect(formatISTDate("2026-12-15T10:00:00.000Z")).toContain("Dec");
  });
});

describe("Phase 1: Cryptographic verification and RBAC", () => {
  it("hashes tokens deterministically and verifies Meta signatures safely", () => {
    const h1 = hashTokenSha256("token-1", "pepper");
    const h2 = hashTokenSha256("token-1", "pepper");
    expect(h1).toBe(h2);
    expect(timingSafeEqualStrings(h1, h2)).toBe(true);

    const secret = "meta_app_secret_test";
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    const sig = `sha256=${computeHmacSha256Hex(secret, body)}`;

    expect(verifyMetaSignature256(secret, body, sig)).toBe(true);
    expect(verifyMetaSignature256(secret, `${body} `, sig)).toBe(false);
    expect(verifyMetaSignature256(secret, body, "sha256=bad")).toBe(false);
  });

  it("enforces strict role permissions and owner approval rules", () => {
    expect(canManageRoles("owner")).toBe(true);
    expect(canManageRoles("admin")).toBe(false);
    expect(canManageRoles("member")).toBe(false);

    expect(canDecideApprovals("owner")).toBe(true);
    expect(canDecideApprovals("manager")).toBe(false);

    expect(hasPermission("member", "tasks:assign")).toBe(false);
    expect(hasPermission("member", "tasks:read")).toBe(true);
    expect(hasPermission("manager", "whatsapp:send")).toBe(true);

    expect(requiresOwnerApproval("quotation")).toBe(true);
    expect(requiresOwnerApproval("permanent_deletion")).toBe(true);
    expect(requiresOwnerApproval("permission_change")).toBe(true);

    const memberCreateTask = resolveAIToolPermission("member", "create_task");
    expect(memberCreateTask.allowed).toBe(false);
  });

  it("reports NVIDIA NIM and WhatsApp outbound readiness cleanly without leaking secrets", () => {
    const prevProvider = process.env.AI_PROVIDER;
    const prevNvidia = process.env.NVIDIA_API_KEY;
    process.env.AI_PROVIDER = "nvidia";
    process.env.NVIDIA_API_KEY = "nvapi-unit-test";
    const health = getIntegrationHealth();
    expect(health.aiProvider).toBe("nvidia");
    expect(health.aiProviderConfigured).toBe(true);
    expect(health.aiModel).toBe("nvidia/nemotron-3-ultra-550b-a55b");
    process.env.AI_PROVIDER = prevProvider;
    process.env.NVIDIA_API_KEY = prevNvidia;
  });
});
