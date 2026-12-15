import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyTelegramWebhookSecret } from "@/lib/auth/crypto";
import {
  normalizeTelegramUsername,
  sendTelegramMessage,
} from "@/lib/telegram/client";
import { processTelegramUpdate } from "@/lib/telegram/webhook";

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

  ilike(col: string, val: string) {
    const target = val.toLowerCase();
    this.filters.push((r) => String(r[col] ?? "").toLowerCase() === target);
    return this;
  }

  is(col: string, val: unknown) {
    this.filters.push((r) => (r[col] ?? null) === val);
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
        id: `aaaa0000-0000-4000-8000-00000000000${rows.length + idx + 1}`.slice(
          0,
          36
        ),
        created_at: new Date().toISOString(),
        ...(item as Record<string, unknown>),
      }));
      rows.push(...added);
      return { data: this.singleFlag ? added[0] : added, error: null };
    }

    if (this.mode === "update") {
      const matched = rows.filter((r) => this.filters.every((f) => f(r)));
      matched.forEach((r) => Object.assign(r, this.payload));
      return {
        data: this.singleFlag ? matched[0] ?? null : matched,
        error: null,
      };
    }

    const matched = rows.filter((r) => this.filters.every((f) => f(r)));
    return {
      data: this.singleFlag ? matched[0] ?? null : matched,
      error: null,
    };
  }
}

function makeStore(contactOverrides: Partial<Record<string, unknown>> = {}) {
  const store = {
    telegram_contacts: [
      {
        id: CONTACT_ID,
        organization_id: ORG_ID,
        user_id: USER_ID,
        telegram_chat_id: "555123456",
        telegram_username: "kiran_rao",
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

describe("Phase 5: Official Telegram Bot API Integration", () => {
  it("normalizes usernames and enforces verification plus linked chat_id", async () => {
    expect(normalizeTelegramUsername(" @Kiran_Rao ")).toBe("kiran_rao");

    const unverified = makeStore({ is_verified: false });
    const res1 = await sendTelegramMessage(unverified.db, {
      organizationId: ORG_ID,
      recipientUserId: USER_ID,
      body: "Reminder",
    });
    expect(res1.ok).toBe(false);
    expect(res1.error).toContain("verified");

    const unlinkedUsername = makeStore({ telegram_chat_id: null });
    const res2 = await sendTelegramMessage(unlinkedUsername.db, {
      organizationId: ORG_ID,
      recipientUserId: USER_ID,
      body: "Reminder before /start",
    });
    expect(res2.ok).toBe(false);
    expect(res2.error).toContain("/start");
  });

  it("runs labeled dev mock mode when bot token is missing and calls Bot API when configured", async () => {
    const ctx = makeStore();
    vi.stubEnv("TELEGRAM_DEV_MOCK", "true");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");

    const mockResult = await sendTelegramMessage(ctx.db, {
      organizationId: ORG_ID,
      recipientUserId: USER_ID,
      body: "Task reminder for Kiran",
    });
    expect(mockResult.ok).toBe(true);
    expect(mockResult.deliveryMode).toBe("mock");
    expect(mockResult.status).toBe("simulated_mock");

    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123456:TEST_BOT_TOKEN");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { message_id: 777 } }),
    });

    const liveResult = await sendTelegramMessage(
      ctx.db,
      {
        organizationId: ORG_ID,
        recipientUserId: USER_ID,
        body: "Live Telegram notification",
      },
      fetchMock as unknown as typeof fetch
    );
    expect(liveResult.ok).toBe(true);
    expect(liveResult.deliveryMode).toBe("live");
    expect(liveResult.providerMessageId).toBe("777");
  });

  it("verifies webhook secret header, binds pre-registered @username on /start, rejects voice notes, and deduplicates replays", async () => {
    const secret = "tg_webhook_secret_abc123";
    expect(verifyTelegramWebhookSecret(secret, secret)).toBe(true);
    expect(verifyTelegramWebhookSecret(secret, "tampered")).toBe(false);

    vi.stubEnv("TELEGRAM_DEV_MOCK", "true");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");

    const { db, store } = makeStore({ telegram_chat_id: null });

    // 1. Pre-registered @kiran_rao sends /start -> binds numeric chat_id automatically
    const startRes = await processTelegramUpdate(db, {
      update_id: 1001,
      message: {
        message_id: 1,
        date: 1734260000,
        from: { id: 888999, username: "kiran_rao", first_name: "Kiran" },
        chat: { id: 888999, type: "private" },
        text: "/start",
      },
    });
    expect(startRes.processedMessages).toBe(1);
    expect(store.telegram_contacts[0]?.telegram_chat_id).toBe("888999");

    // 2. Normal text message routed through AI assistant text processor
    const textRes = await processTelegramUpdate(db, {
      update_id: 1002,
      message: {
        message_id: 2,
        date: 1734260010,
        from: { id: 888999, username: "kiran_rao", first_name: "Kiran" },
        chat: { id: 888999, type: "private" },
        text: "Show my tasks",
      },
    });
    expect(textRes.processedMessages).toBe(1);
    expect(store.messages).toHaveLength(2);

    // 3. Voice note rejected cleanly (text-only policy)
    const voiceRes = await processTelegramUpdate(db, {
      update_id: 1003,
      message: {
        message_id: 3,
        date: 1734260020,
        from: { id: 888999, username: "kiran_rao", first_name: "Kiran" },
        chat: { id: 888999, type: "private" },
        voice: { file_id: "voice123", duration: 4 },
      },
    });
    expect(voiceRes.processedMessages).toBe(1);
    expect(
      store.notification_logs.some((n) =>
        String(n.body_preview).includes("text messages only")
      )
    ).toBe(true);

    // 4. Replay of update_id 1002 deduplicated
    const replayRes = await processTelegramUpdate(db, {
      update_id: 1002,
      message: {
        message_id: 2,
        date: 1734260010,
        from: { id: 888999, username: "kiran_rao", first_name: "Kiran" },
        chat: { id: 888999, type: "private" },
        text: "Show my tasks",
      },
    });
    expect(replayRes.deduplicatedUpdates).toBe(1);
    expect(replayRes.processedMessages).toBe(0);

    // 5. Group chat message ignored safely
    const groupRes = await processTelegramUpdate(db, {
      update_id: 1004,
      message: {
        message_id: 4,
        date: 1734260030,
        from: { id: 888999, username: "kiran_rao" },
        chat: { id: -1007777, type: "supergroup" },
        text: "Show my tasks",
      },
    });
    expect(groupRes.ignoredNonPrivate).toBe(1);
  });
});
