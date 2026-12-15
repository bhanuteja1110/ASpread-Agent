import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildN8nSignatureHeaders, verifyN8nRequestSignature } from "@/lib/n8n/auth";
import { processN8nEvent } from "@/lib/n8n/engine";
import { SAI_WORKFLOWS } from "@/lib/domain/workflows";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";

class FakeQuery {
  private filters: Array<(r: Record<string, unknown>) => boolean> = [];
  private mode: "select" | "insert" | "update" = "select";
  private payload: unknown = null;
  private singleFlag = false;

  constructor(
    private table: string,
    private store: Record<string, Array<Record<string, unknown>>>
  ) {}

  select() {
    return this;
  }

  insert(data: unknown) {
    this.mode = "insert";
    this.payload = data;
    return this;
  }

  update(data: unknown) {
    this.mode = "update";
    this.payload = data;
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((r) => r[col] === val);
    return this;
  }

  limit() {
    return this;
  }

  single() {
    this.singleFlag = true;
    return this.run();
  }

  maybeSingle() {
    this.singleFlag = true;
    return this.run();
  }

  then<T1 = unknown, T2 = never>(
    onfulfilled?: ((value: { data: unknown; error: null }) => T1) | null,
    onrejected?: ((reason: unknown) => T2) | null
  ) {
    return this.run().then(onfulfilled, onrejected);
  }

  private async run(): Promise<{ data: unknown; error: null }> {
    const rows = this.store[this.table] ?? [];
    this.store[this.table] = rows;

    if (this.mode === "insert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = items.map((item, idx) => ({
        id: `cccc0000-0000-4000-8000-00000000000${rows.length + idx + 1}`.slice(0, 36),
        created_at: new Date().toISOString(),
        ...(item as Record<string, unknown>),
      }));
      rows.push(...inserted);
      return { data: this.singleFlag ? inserted[0] : inserted, error: null };
    }

    if (this.mode === "update") {
      const matched = rows.filter((r) => this.filters.every((f) => f(r)));
      matched.forEach((r) => Object.assign(r, this.payload));
      return { data: this.singleFlag ? matched[0] ?? null : matched, error: null };
    }

    const matched = rows.filter((r) => this.filters.every((f) => f(r)));
    return { data: this.singleFlag ? matched[0] ?? null : matched, error: null };
  }
}

function makeN8nDb(workflowEnabled = true) {
  const store = {
    organizations: [{ id: ORG_ID, name: "ASpread Studio" }] as Array<
      Record<string, unknown>
    >,
    memberships: [
      {
        organization_id: ORG_ID,
        user_id: OWNER_ID,
        role: "owner",
        is_active: true,
      },
    ] as Array<Record<string, unknown>>,
    profiles: [
      { id: OWNER_ID, email: "owner@aspread.studio", full_name: "Aarav Owner" },
    ] as Array<Record<string, unknown>>,
    automation_configs: [
      {
        id: "dddd0000-0000-4000-8000-000000000001",
        organization_id: ORG_ID,
        workflow_code: "SAI-07-Client-Enquiry",
        is_enabled: workflowEnabled,
      },
    ] as Array<Record<string, unknown>>,
    automation_runs: [] as Array<Record<string, unknown>>,
    client_leads: [] as Array<Record<string, unknown>>,
    idempotency_keys: [] as Array<Record<string, unknown>>,
    action_logs: [] as Array<Record<string, unknown>>,
  };

  const db = {
    from: (table: string) =>
      new FakeQuery(
        table,
        store as Record<string, Array<Record<string, unknown>>>
      ),
  } as unknown as SupabaseClient;

  return { db, store };
}

describe("Phase 7: n8n HMAC security, idempotency, and workflow exports", () => {
  it("verifies HMAC signatures and rejects stale replay timestamps or tampered payloads", () => {
    const secret = "super-secret-n8n-key-123";
    const body = JSON.stringify({ organizationId: ORG_ID });
    const nowMs = Date.UTC(2026, 11, 15, 11, 0, 0);
    const nowSec = Math.floor(nowMs / 1000);
    const headers = buildN8nSignatureHeaders(secret, body, nowSec);

    expect(
      verifyN8nRequestSignature({
        rawBody: body,
        timestampHeader: headers["x-aspread-timestamp"],
        signatureHeader: headers["x-aspread-signature"],
        secretOverride: secret,
        nowMs,
      }).ok
    ).toBe(true);

    // Tampered payload fails
    expect(
      verifyN8nRequestSignature({
        rawBody: `${body} `,
        timestampHeader: headers["x-aspread-timestamp"],
        signatureHeader: headers["x-aspread-signature"],
        secretOverride: secret,
        nowMs,
      }).ok
    ).toBe(false);

    // Replay > 5 minutes fails
    expect(
      verifyN8nRequestSignature({
        rawBody: body,
        timestampHeader: headers["x-aspread-timestamp"],
        signatureHeader: headers["x-aspread-signature"],
        secretOverride: secret,
        nowMs: nowMs + 10 * 60 * 1000,
      }).ok
    ).toBe(false);
  });

  it("deduplicates repeated n8n webhook deliveries and skips disabled workflows", async () => {
    const { db, store } = makeN8nDb(true);
    const eventPayload = {
      organizationId: ORG_ID,
      workflowCode: "SAI-07-Client-Enquiry",
      triggerSource: "n8n-webhook",
      eventType: "client_enquiry",
      payload: {
        companyName: "Nova Interiors",
        contactName: "Priya",
        requirements: "Need brand website and booking portal",
        source: "website",
      },
    };

    const first = await processN8nEvent(db, eventPayload, "idem-lead-001");
    expect(first.ok).toBe(true);
    expect(first.deduplicated).toBeUndefined();
    expect(store.client_leads).toHaveLength(1);
    expect(store.automation_runs[0]?.status).toBe("success");

    const retry = await processN8nEvent(db, eventPayload, "idem-lead-001");
    expect(retry.deduplicated).toBe(true);
    expect(store.client_leads).toHaveLength(1);

    const disabled = makeN8nDb(false);
    const skipped = await processN8nEvent(
      disabled.db,
      eventPayload,
      "idem-lead-002"
    );
    expect(skipped.skipped).toBe(true);
    expect(disabled.store.automation_runs[0]?.status).toBe("skipped");
  });

  it("exports valid JSON definitions for all 8 SAI workflows", () => {
    const dir = path.resolve(process.cwd(), "n8n/workflows");
    for (const wf of SAI_WORKFLOWS) {
      const filePath = path.join(dir, `${wf.workflow_code}.json`);
      expect(fs.existsSync(filePath)).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
        name: string;
        nodes: Array<Record<string, unknown>>;
        connections: Record<string, unknown>;
        settings: { timezone?: string };
      };
      expect(parsed.name).toBe(wf.workflow_code);
      expect(parsed.nodes.length).toBeGreaterThanOrEqual(2);
      expect(parsed.settings.timezone).toBe("Asia/Kolkata");
    }
  });
});
