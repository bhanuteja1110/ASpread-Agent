import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isWithin24HourWindow,
  normalizeE164,
  sendWhatsAppMessage,
} from "@/lib/whatsapp/client";
import { processMetaWebhookPayload } from "@/lib/whatsapp/webhook";
import { computeHmacSha256Hex, verifyMetaSignature256 } from "@/lib/auth/crypto";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CONTACT_ID = "33333333-3333-4333-8333-333333333333";

class FakeTable {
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
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      const added = list.map((item, idx) => ({
        id: `aaaa0000-0000-4000-8000-00000000000${rows.length + idx + 1}`.slice(0, 36),
        created_at: new Date().toISOString(),
        ...(item as Record<string, unknown>),
      }));
      rows.push(...added);
      return { data: this.singleFlag ? added[0] : added, error: null };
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

function makeStore(contactOverrides: Partial<Record<string, unknown>> = {}) {
  const store = {
    whatsapp_contacts: [
      {
        id: CONTACT_ID,
        organization_id: ORG_ID,
        user_id: USER_ID,
        phone_e164: "+919876543210",
        display_name: "Kiran Rao",
        is_verified: true,
        opted_in: true,
        last_inbound_at: new Date().toISOString(),
        ...contactOverrides,
      },
    ] as Array<Record<string, unknown>>,
    memberships: [
      {
        organization_id: ORG_ID,
        user_id: USER_ID,
        role: "manager",
        is_active: true,
      },
    ] as Array<Record<string, unknown>>,
    profiles: [
      {
        id: USER_ID,
        email: "kiran@aspread.studio",
        full_name: "Kiran Rao",
        job_title: "Lead Designer",
      },
    ] as Array<Record<string, unknown>>,
    organizations: [
      { id: ORG_ID, name: "ASpread Studio" },
    ] as Array<Record<string, unknown>>,
    conversations: [] as Array<Record<string, unknown>>,
    messages: [] as Array<Record<string, unknown>>,
    notification_logs: [] as Array<Record<string, unknown>>,
    action_logs: [] as Array<Record<string, unknown>>,
    idempotency_keys: [] as Array<Record<string, unknown>>,
  };

  const db = {
    from: (table: string) =>
      new FakeTable(
        table,
        store as Record<string, Array<Record<string, unknown>>>
      ),
  } as unknown as SupabaseClient;

  return { db, store };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Phase 5: WhatsApp Business Cloud API Integration", () => {
  it("normalizes E.164 numbers and checks 24h messaging window accurately", () => {
    expect(normalizeE164("919876543210")).toBe("+919876543210");
    const now = new Date("2026-12-15T12:00:00.000Z");
    expect(isWithin24HourWindow("2026-12-15T10:00:00.000Z", now)).toBe(true);
    expect(isWithin24HourWindow("2026-12-14T10:00:00.000Z", now)).toBe(false);
    expect(isWithin24HourWindow(null, now)).toBe(false);
  });

  it("rejects unverified contacts and enforces 24h template policy outside window", async () => {
    const unverified = makeStore({ is_verified: false });
    const res1 = await sendWhatsAppMessage(unverified.db, {
      organizationId: ORG_ID,
      recipientUserId: USER_ID,
      messageType: "text",
      body: "Reminder",
    });
    expect(res1.ok).toBe(false);
    expect(res1.error).toContain("verified");

    const staleWindow = makeStore({
      last_inbound_at: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
    });
    const res2 = await sendWhatsAppMessage(staleWindow.db, {
      organizationId: ORG_ID,
      recipientUserId: USER_ID,
      messageType: "text",
      body: "Reminder without template",
    });
    expect(res2.ok).toBe(false);
    expect(res2.error).toContain("24 hour");
  });

  it("runs explicitly labeled dev mock mode when Meta tokens are absent and live Graph API when configured", async () => {
    const mockCtx = makeStore();
    vi.stubEnv("WHATSAPP_DEV_MOCK", "true");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "");

    const mockResult = await sendWhatsAppMessage(mockCtx.db, {
      organizationId: ORG_ID,
      recipientUserId: USER_ID,
      messageType: "text",
      body: "Task reminder for Kiran",
    });
    expect(mockResult.ok).toBe(true);
    expect(mockResult.deliveryMode).toBe("mock");
    expect(mockResult.status).toBe("simulated_mock");

    // Now test live Graph API dispatch with mocked fetch
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "live_test_token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123456789");
    vi.stubEnv("WHATSAPP_APP_SECRET", "secret_abc");

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: "wamid.live.999" }] }),
    });

    const liveResult = await sendWhatsAppMessage(
      mockCtx.db,
      {
        organizationId: ORG_ID,
        recipientUserId: USER_ID,
        messageType: "text",
        body: "Live dispatch test",
      },
      fetchMock as unknown as typeof fetch
    );
    expect(liveResult.ok).toBe(true);
    expect(liveResult.deliveryMode).toBe("live");
    expect(liveResult.providerMessageId).toBe("wamid.live.999");
  });

  it("verifies raw-body Meta signatures, deduplicates replays, rejects unverified senders, and rejects audio messages", async () => {
    const secret = "meta_secret_xyz";
    const { db, store } = makeStore();
    vi.stubEnv("WHATSAPP_DEV_MOCK", "true");

    const webhookPayload = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from: "919876543210",
                    id: "wamid.in.1",
                    type: "text",
                    text: { body: "Show my tasks" },
                  },
                  {
                    from: "919999999999",
                    id: "wamid.in.2",
                    type: "text",
                    text: { body: "Unauthorized probe" },
                  },
                  {
                    from: "919876543210",
                    id: "wamid.in.3",
                    type: "audio",
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const raw = JSON.stringify(webhookPayload);
    const sig = `sha256=${computeHmacSha256Hex(secret, raw)}`;
    expect(verifyMetaSignature256(secret, raw, sig)).toBe(true);

    const firstPass = await processMetaWebhookPayload(db, webhookPayload);
    expect(firstPass.processedMessages).toBe(2); // 1 text + 1 audio politely rejected via text
    expect(firstPass.rejectedUnverified).toBe(1);
    expect(store.messages.length).toBe(2); // inbound text + assistant reply

    // Replay same webhook -> 100% deduplicated
    const replayPass = await processMetaWebhookPayload(db, webhookPayload);
    expect(replayPass.deduplicatedMessages).toBe(3);
    expect(replayPass.processedMessages).toBe(0);
  });
});
