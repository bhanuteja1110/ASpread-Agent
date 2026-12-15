import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  safeFetchJson,
  sanitizeDisplayError,
  validateEmail,
  validateOptionalPhone,
  validateTimeHHMM,
} from "@/lib/http/client";
import { apiErrorResponse } from "@/lib/http/responses";
import { formatActionName } from "@/lib/utils";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Production UI error handling and formatting helpers", () => {
  it("sanitizes raw upstream JSON errors and redacts secret patterns", () => {
    const raw =
      '503 {"status":503,"title":"Service Unavailable","detail":"Upstream busy with nvapi-secretkey1234567890"}';
    const cleaned = sanitizeDisplayError(raw);
    expect(cleaned).toBe("Upstream busy with [REDACTED]");
    expect(cleaned).not.toContain("nvapi-");
    expect(cleaned).not.toContain('"status":503');
  });

  it("handles non-JSON gateway responses and network failures safely in safeFetchJson", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        text: async () => "<html><body>Bad Gateway</body></html>",
      })
    );

    const htmlErr = await safeFetchJson("/api/tasks");
    expect(htmlErr.ok).toBe(false);
    expect(htmlErr.status).toBe(502);
    expect(htmlErr.error).toBe(
      "Service is temporarily unavailable. Please try again shortly."
    );

    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))
    );

    const networkErr = await safeFetchJson("/api/tasks");
    expect(networkErr.ok).toBe(false);
    expect(networkErr.error).toBe(
      "Connection error. Check your network and try again."
    );
  });

  it("returns referenceId and strips secrets from unexpected 500 server errors", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = apiErrorResponse(
      new Error("DB error near nvapi-topsecretkey12345678")
    );
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; referenceId: string };
    expect(body.referenceId).toMatch(/^ERR-/);
    expect(body.error).not.toContain("nvapi-");
    expect(body.error).toContain("unexpected server error");
    errSpy.mockRestore();
  });

  it("validates email, phone numbers, and 24 hour time accurately", () => {
    expect(validateEmail("owner@aspread.studio")).toBeNull();
    expect(validateEmail("bad-email")).toBeTruthy();
    expect(validateOptionalPhone("")).toBeNull();
    expect(validateOptionalPhone("+919876543210")).toBeNull();
    expect(validateOptionalPhone("98765")).toBeTruthy();
    expect(validateTimeHHMM("19:00")).toBeNull();
    expect(validateTimeHHMM("25:99")).toBeTruthy();
  });

  it("translates technical action logs into friendly user labels", () => {
    expect(formatActionName("tool.get_project")).toBe("Checked projects");
    expect(formatActionName("tool.create_task")).toBe("Created task");
    expect(formatActionName("telegram.send_live")).toBe("Sent Telegram alert");
  });

  it("portals drawers/modals to document.body and avoids sticky transform animation fill-modes", () => {
    const overlaysSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/ui/overlays.tsx"),
      "utf8"
    );
    const globalsCss = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8"
    );

    expect(overlaysSrc).toContain("createPortal");
    expect(overlaysSrc).toContain("document.body");
    expect(overlaysSrc).toContain("100dvh");
    expect(globalsCss).not.toMatch(/animate-aspread-(?:enter|scale|drawer)[\s\S]{0,120}\bboth\b/);
    expect(globalsCss).not.toMatch(/animate-aspread-(?:enter|scale|drawer)[\s\S]{0,120}\bforwards\b/);
  });
});
