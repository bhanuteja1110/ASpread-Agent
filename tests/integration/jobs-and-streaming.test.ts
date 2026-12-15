import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthenticatedActor, MemberRole } from "@/lib/domain/types";
import { runAssistantTurn } from "@/lib/ai/orchestrator";
import {
  clearBackgroundJobsMemoryForTest,
  enqueueBackgroundJob,
  getBackgroundJob,
  listBackgroundJobs,
  retryFailedBackgroundJob,
} from "@/lib/jobs/runner";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const ORG_B = "99999999-9999-4999-8999-999999999999";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";

function makeActor(
  userId: string,
  role: MemberRole,
  orgId = ORG_A
): AuthenticatedActor {
  return {
    userId,
    email: `${role}@aspread.studio`,
    fullName: `${role} User`,
    jobTitle: role,
    organizationId: orgId,
    organizationName: "ASpread Studio",
    role,
    isActive: true,
    channel: "web",
  };
}

class InMemQuery {
  private filters: Array<(r: Record<string, unknown>) => boolean> = [];
  private mode: "select" | "insert" | "update" = "select";
  private payload: unknown = null;

  constructor(
    private table: string,
    private store: Record<string, Array<Record<string, unknown>>>,
    private queryCounter: Record<string, number>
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
  in(col: string, vals: unknown[]) {
    this.filters.push((r) => vals.includes(r[col]));
    return this;
  }
  is(col: string, val: unknown) {
    this.filters.push((r) => (r[col] ?? null) === val);
    return this;
  }
  ilike(col: string, val: string) {
    const lower = val.toLowerCase();
    this.filters.push((r) => String(r[col] ?? "").toLowerCase() === lower);
    return this;
  }
  order() {
    return this;
  }
  limit() {
    return this;
  }
  single() {
    const res = this.run();
    return Promise.resolve({
      data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data,
      error: res.error,
    });
  }
  maybeSingle() {
    return this.single();
  }
  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: null }) => TResult1) | null,
    onrejected?: ((reason: unknown) => TResult2) | null
  ) {
    return Promise.resolve(this.run()).then(onfulfilled, onrejected);
  }

  private run() {
    const rows = this.store[this.table] ?? (this.store[this.table] = []);
    if (this.mode === "select") {
      this.queryCounter[this.table] = (this.queryCounter[this.table] ?? 0) + 1;
      const matched = rows.filter((r) => this.filters.every((f) => f(r)));
      return { data: matched, error: null };
    }
    if (this.mode === "insert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = items.map((item) => ({
        id: (item as Record<string, unknown>).id ?? crypto.randomUUID(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...(item as Record<string, unknown>),
      }));
      rows.push(...inserted);
      return { data: inserted, error: null };
    }
    const updated: Array<Record<string, unknown>> = [];
    for (const row of rows) {
      if (this.filters.every((f) => f(row))) {
        Object.assign(row, this.payload as Record<string, unknown>);
        updated.push(row);
      }
    }
    return { data: updated, error: null };
  }
}

function makeDb(
  store: Record<string, Array<Record<string, unknown>>> = {},
  queryCounter: Record<string, number> = {}
) {
  return {
    from: (table: string) => new InMemQuery(table, store, queryCounter),
  } as unknown as SupabaseClient;
}

afterEach(() => {
  clearBackgroundJobsMemoryForTest();
  vi.unstubAllEnvs();
});

describe("Background job execution, retries, idempotency, and AI context streaming", () => {
  it("deduplicates concurrent/repeated idempotent background jobs and tracks retries with backoff", async () => {
    const db = makeDb({ background_jobs: [] });
    const owner = makeActor(OWNER_ID, "owner");

    let runCount = 0;
    const first = await enqueueBackgroundJob({
      db,
      actor: owner,
      input: {
        jobType: "automation_batch",
        payload: { workflowCode: "SAI-04-Reminder-Engine" },
        idempotencyKey: "batch-reminders-1",
        maxAttempts: 3,
      },
      retryBaseDelayMs: 5,
      customRunner: async (_job, attempt) => {
        runCount += 1;
        if (attempt === 1) {
          throw new Error("503 upstream timeout");
        }
        return { sent: 2, processed: 2 };
      },
    });

    expect(first.deduplicated).toBe(false);
    expect(first.job.status).toBe("completed");
    expect(first.job.progress).toBe(100);
    expect(first.job.attempts).toBe(2);
    expect(first.job.result_summary).toEqual({ sent: 2, processed: 2 });
    expect(runCount).toBe(2);

    const dup = await enqueueBackgroundJob({
      db,
      actor: owner,
      input: {
        jobType: "automation_batch",
        payload: { workflowCode: "SAI-04-Reminder-Engine" },
        idempotencyKey: "batch-reminders-1",
      },
      customRunner: async () => {
        runCount += 1;
        return {};
      },
    });

    expect(dup.deduplicated).toBe(true);
    expect(dup.job.id).toBe(first.job.id);
    expect(runCount).toBe(2);
  });

  it("enforces timeout, stops non-retryable errors, allows explicit retry, and isolates cross-org access", async () => {
    const db = makeDb({ background_jobs: [] });
    const ownerA = makeActor(OWNER_ID, "owner", ORG_A);
    const ownerB = makeActor("88888888-8888-4888-8888-888888888888", "owner", ORG_B);
    const memberA = makeActor(MEMBER_ID, "member", ORG_A);

    await expect(
      enqueueBackgroundJob({
        db,
        actor: memberA,
        input: {
          jobType: "automation_batch",
          payload: { workflowCode: "SAI-06-Daily-Report" },
        },
      })
    ).rejects.toThrow("Your role cannot execute workflow batches");

    const timedOut = await enqueueBackgroundJob({
      db,
      actor: ownerA,
      input: {
        jobType: "operational_report",
        payload: { reportType: "daily" },
        maxAttempts: 1,
      },
      timeoutMs: 15,
      customRunner: async () =>
        new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 80)),
    });

    expect(timedOut.job.status).toBe("failed");
    expect(timedOut.job.error_message).toContain("timed out");

    // Cross-org isolation: ownerB cannot inspect or retry ownerA's job
    expect(await getBackgroundJob(db, ownerB, timedOut.job.id)).toBeNull();
    expect(await listBackgroundJobs(db, ownerB)).toHaveLength(0);

    // OwnerA can manually retry with a healthy runner
    const retried = await retryFailedBackgroundJob({
      db,
      actor: ownerA,
      jobId: timedOut.job.id,
      timeoutMs: 1000,
      customRunner: async () => ({ reportId: "rep-123" }),
    });
    expect(retried.status).toBe("completed");
    expect(retried.result_summary).toEqual({ reportId: "rep-123" });
  });

  it("emits streaming status stages, populates conversation metadata without extra roundtrips, and avoids redundant history queries on new chats", async () => {
    vi.stubEnv("AI_PROVIDER", "mock");
    const queryCounter: Record<string, number> = {};
    const db = makeDb(
      {
        projects: [
          {
            id: "proj-1",
            organization_id: ORG_A,
            name: "Website Launch",
            client_name: "Acme",
            status: "active",
            deadline_at: "2020-01-01T00:00:00Z",
          },
        ],
        tasks: [],
        conversations: [],
        messages: [],
        ai_permissions: [],
        business_settings: [{ organization_id: ORG_A, ai_provider: "mock" }],
        action_logs: [],
      },
      queryCounter
    );

    const owner = makeActor(OWNER_ID, "owner", ORG_A);
    const stages: string[] = [];
    const result = await runAssistantTurn({
      db,
      actor: owner,
      userMessage: "Show overdue projects",
      onStatus: (stage) => stages.push(stage),
    });

    expect(result.conversation?.id).toBe(result.conversationId);
    expect(result.timings?.totalMs).toBeTypeOf("number");
    expect(stages).toContain("Understanding request");
    expect(stages).toContain("Executing operations");
    expect(stages).toContain("Preparing response");
    // Brand-new conversation skips fetching empty prior history rows
    expect(queryCounter.messages ?? 0).toBe(0);
    expect(result.replyText).toContain("Website Launch");
  });

  it("completes runAsync jobs inline without cross-lambda 404 when background_jobs table is not yet migrated", async () => {
    const missingTableDb = {
      from: (table: string) => {
        if (table === "background_jobs") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: null,
                    error: {
                      code: "PGRST205",
                      message:
                        "Could not find the table 'public.background_jobs' in the schema cache",
                    },
                  }),
                }),
              }),
            }),
            insert: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: null,
                  error: {
                    code: "PGRST205",
                    message:
                      "Could not find the table 'public.background_jobs' in the schema cache",
                  },
                }),
              }),
            }),
            update: () => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    maybeSingle: async () => ({
                      data: null,
                      error: { code: "PGRST205", message: "missing table" },
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return makeDb();
      },
    } as unknown as SupabaseClient;

    const admin = makeActor(OWNER_ID, "admin", ORG_A);
    const { job } = await enqueueBackgroundJob({
      db: missingTableDb,
      actor: admin,
      input: {
        jobType: "automation_batch",
        payload: { workflowCode: "SAI-05-Progress-Tracking" },
        runAsync: true,
      },
      customRunner: async () => ({ overdueTasks: 0, blockedTasks: 0 }),
    });

    expect(job.status).toBe("completed");
    expect(job.progress).toBe(100);
    expect(job.result_summary).toEqual({ overdueTasks: 0, blockedTasks: 0 });
  });
});
