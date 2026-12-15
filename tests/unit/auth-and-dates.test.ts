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
  verifyHmacSha256Signature,
  verifyTelegramWebhookSecret,
} from "@/lib/auth/crypto";
import {
  canDecideApprovals,
  canManageRoles,
  hasPermission,
  requiresOwnerApproval,
  resolveAIToolPermission,
} from "@/lib/auth/permissions";
import { getIntegrationHealth, resolveAppBaseUrl } from "@/lib/env";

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
  it("hashes tokens deterministically and verifies webhook secrets safely", () => {
    const h1 = hashTokenSha256("token-1", "pepper");
    const h2 = hashTokenSha256("token-1", "pepper");
    expect(h1).toBe(h2);
    expect(timingSafeEqualStrings(h1, h2)).toBe(true);

    const secret = "telegram_webhook_secret_test";
    expect(verifyTelegramWebhookSecret(secret, secret)).toBe(true);
    expect(verifyTelegramWebhookSecret(secret, "wrong_secret")).toBe(false);

    const body = JSON.stringify({ event: "n8n_ping" });
    const sig = `sha256=${computeHmacSha256Hex(secret, body)}`;

    expect(verifyHmacSha256Signature(secret, body, sig)).toBe(true);
    expect(verifyHmacSha256Signature(secret, `${body} `, sig)).toBe(false);
    expect(verifyHmacSha256Signature(secret, body, "sha256=bad")).toBe(false);
  });

  it("enforces strict role permissions and owner approval rules", () => {
    expect(canManageRoles("owner")).toBe(true);
    expect(canManageRoles("admin")).toBe(false);
    expect(canManageRoles("member")).toBe(false);

    expect(canDecideApprovals("owner")).toBe(true);
    expect(canDecideApprovals("manager")).toBe(false);

    expect(hasPermission("member", "tasks:assign")).toBe(false);
    expect(hasPermission("member", "tasks:read")).toBe(true);
    expect(hasPermission("manager", "telegram:send")).toBe(true);

    expect(requiresOwnerApproval("quotation")).toBe(true);
    expect(requiresOwnerApproval("permanent_deletion")).toBe(true);
    expect(requiresOwnerApproval("permission_change")).toBe(true);

    const memberCreateTask = resolveAIToolPermission("member", "create_task");
    expect(memberCreateTask.allowed).toBe(false);
  });

  it("reports NVIDIA NIM and Telegram Bot readiness cleanly without leaking secrets", () => {
    const prevProvider = process.env.AI_PROVIDER;
    const prevNvidia = process.env.NVIDIA_API_KEY;
    const prevNvidiaModel = process.env.NVIDIA_MODEL;
    const prevTgApiId = process.env.TELEGRAM_API_ID;
    const prevTgHash = process.env.TELEGRAM_API_HASH;
    process.env.AI_PROVIDER = "nvidia";
    process.env.NVIDIA_API_KEY = "nvapi-unit-test";
    delete process.env.NVIDIA_MODEL;
    process.env.TELEGRAM_API_ID = "12345678";
    process.env.TELEGRAM_API_HASH = "test-hash";
    const health = getIntegrationHealth();
    expect(health.aiProvider).toBe("nvidia");
    expect(health.aiProviderConfigured).toBe(true);
    expect(health.aiModel).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");
    expect(health.telegramMtprotoConfigured).toBe(true);
    process.env.AI_PROVIDER = prevProvider;
    process.env.NVIDIA_API_KEY = prevNvidia;
    if (prevNvidiaModel === undefined) delete process.env.NVIDIA_MODEL;
    else process.env.NVIDIA_MODEL = prevNvidiaModel;
    if (prevTgApiId === undefined) delete process.env.TELEGRAM_API_ID;
    else process.env.TELEGRAM_API_ID = prevTgApiId;
    if (prevTgHash === undefined) delete process.env.TELEGRAM_API_HASH;
    else process.env.TELEGRAM_API_HASH = prevTgHash;
  });

  it("resolves canonical production domain for onboarding links and webhooks", () => {
    const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevVercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const prevVercelUrl = process.env.VERCEL_URL;

    try {
      // 1. Explicit production domain overrides localhost request URL
      process.env.NEXT_PUBLIC_APP_URL = "https://aspread-agent.vercel.app/";
      delete process.env.VERCEL_ENV;
      delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      delete process.env.VERCEL_URL;
      const localReq = new Request("http://localhost:3000/api/team/invite");
      expect(resolveAppBaseUrl(localReq)).toBe("https://aspread-agent.vercel.app");

      // 2. Vercel production domain overrides localhost env default
      process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
      process.env.VERCEL_ENV = "production";
      process.env.VERCEL_PROJECT_PRODUCTION_URL = "aspread-agent.vercel.app";
      expect(resolveAppBaseUrl(localReq)).toBe("https://aspread-agent.vercel.app");

      // 3. Proxy headers resolve live production domain when Vercel/app env are absent
      delete process.env.VERCEL_ENV;
      delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      const proxiedReq = new Request("http://localhost:3000/api/team/invite", {
        headers: {
          "x-forwarded-host": "aspread-agent.vercel.app",
          "x-forwarded-proto": "https",
        },
      });
      expect(resolveAppBaseUrl(proxiedReq)).toBe("https://aspread-agent.vercel.app");

      // 4. Rejects malformed host header values and stays on safe local fallback
      const tamperedReq = new Request("http://localhost:3000/api/team/invite", {
        headers: {
          "x-forwarded-host": "evil.example/redirect?x=1",
        },
      });
      expect(resolveAppBaseUrl(tamperedReq)).toBe("http://localhost:3000");
    } finally {
      if (prevAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;

      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;

      if (prevVercelProd === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      else process.env.VERCEL_PROJECT_PRODUCTION_URL = prevVercelProd;

      if (prevVercelUrl === undefined) delete process.env.VERCEL_URL;
      else process.env.VERCEL_URL = prevVercelUrl;
    }
  });
});
