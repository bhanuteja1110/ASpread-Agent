import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthenticatedActor, MemberRole } from "@/lib/domain/types";
import { createProject, listProjects } from "@/lib/services/projects";
import {
  createTask,
  getTaskWithDetails,
  listTasks,
  updateTask,
} from "@/lib/services/tasks";
import { AuthError } from "@/lib/auth/session";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const RAHUL_ID = "33333333-3333-4333-8333-333333333333";
const KIRAN_ID = "44444444-4444-4444-8444-444444444444";

function makeActor(userId: string, role: MemberRole): AuthenticatedActor {
  return {
    userId,
    email: `${role}@aspread.studio`,
    fullName: role.toUpperCase(),
    jobTitle: role,
    organizationId: ORG_ID,
    organizationName: "ASpread Studio",
    role,
    isActive: true,
    channel: "web",
  };
}

class InMemoryTableQuery {
  private filters: Array<(row: Record<string, unknown>) => boolean> = [];
  private mode: "select" | "insert" | "update" | "delete" = "select";
  private payload: unknown = null;
  private singleResult = false;
  private maybeSingleResult = false;

  constructor(
    private tableName: string,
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

  delete() {
    this.mode = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((row) => row[col] === val);
    return this;
  }

  order() {
    return this;
  }

  single() {
    this.singleResult = true;
    return this.execute();
  }

  maybeSingle() {
    this.maybeSingleResult = true;
    return this.execute();
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: null }) => TResult1) | null,
    onrejected?: ((reason: unknown) => TResult2) | null
  ) {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<{ data: unknown; error: null }> {
    const rows = this.store[this.tableName] ?? [];
    this.store[this.tableName] = rows;

    if (this.mode === "insert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = items.map((item, idx) => ({
        id: `99999999-9999-4999-8999-0000000000${rows.length + idx + 1}`.slice(0, 36),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...(item as Record<string, unknown>),
      }));
      rows.push(...inserted);
      return {
        data: this.singleResult || this.maybeSingleResult ? inserted[0] : inserted,
        error: null,
      };
    }

    if (this.mode === "update") {
      const patch = this.payload as Record<string, unknown>;
      const matched = rows.filter((r) => this.filters.every((fn) => fn(r)));
      matched.forEach((r) => Object.assign(r, patch));
      return {
        data: this.singleResult || this.maybeSingleResult ? matched[0] ?? null : matched,
        error: null,
      };
    }

    if (this.mode === "delete") {
      const remaining = rows.filter((r) => !this.filters.every((fn) => fn(r)));
      this.store[this.tableName] = remaining;
      return { data: null, error: null };
    }

    const matched = rows.filter((r) => this.filters.every((fn) => fn(r)));
    if (this.singleResult || this.maybeSingleResult) {
      return { data: matched[0] ?? null, error: null };
    }
    return { data: matched, error: null };
  }
}

function createFakeDb() {
  const store = {
    projects: [] as Array<Record<string, unknown>>,
    tasks: [] as Array<Record<string, unknown>>,
    task_assignees: [] as Array<Record<string, unknown>>,
    task_comments: [] as Array<Record<string, unknown>>,
    action_logs: [] as Array<Record<string, unknown>>,
  };

  const client = {
    from: (table: string) =>
      new InMemoryTableQuery(
        table,
        store as Record<string, Array<Record<string, unknown>>>
      ),
  } as unknown as SupabaseClient;

  return { client, store };
}

describe("Phase 4: Projects and Tasks Integration & Permissions", () => {
  it("prevents members from creating projects or tasks while allowing owners/managers", async () => {
    const { client } = createFakeDb();
    const member = makeActor(RAHUL_ID, "member");
    const owner = makeActor(OWNER_ID, "owner");

    await expect(
      createProject(client, member, { name: "Unauthorized Project" })
    ).rejects.toBeInstanceOf(AuthError);

    await expect(
      createTask(client, member, { title: "Unauthorized Task" })
    ).rejects.toBeInstanceOf(AuthError);

    const project = await createProject(client, owner, {
      name: "ASpread Client Portal",
      clientName: "Apex Studio",
      status: "active",
    });
    expect(project.name).toBe("ASpread Client Portal");

    const listed = await listProjects(client, member, { search: "Client" });
    expect(listed).toHaveLength(1);
  });

  it("enforces idempotent task creation and strict member isolation (anti-IDOR)", async () => {
    const { client, store } = createFakeDb();
    const manager = makeActor(OWNER_ID, "manager");
    const rahul = makeActor(RAHUL_ID, "member");
    const kiran = makeActor(KIRAN_ID, "member");

    const first = await createTask(client, manager, {
      title: "Build homepage hero",
      primaryAssigneeId: RAHUL_ID,
      priority: "high",
      dueAt: "2026-12-20",
      idempotencyKey: "task-idem-123",
    });
    expect(first.deduplicated).toBe(false);

    // Duplicate idempotencyKey returns existing task without creating another row
    const second = await createTask(client, manager, {
      title: "Build homepage hero",
      primaryAssigneeId: RAHUL_ID,
      idempotencyKey: "task-idem-123",
    });
    expect(second.deduplicated).toBe(true);
    expect(store.tasks).toHaveLength(1);

    // Rahul sees his task and can update status; Kiran cannot see or mutate Rahul's task
    const rahulTasks = await listTasks(client, rahul);
    expect(rahulTasks).toHaveLength(1);

    const kiranTasks = await listTasks(client, kiran);
    expect(kiranTasks).toHaveLength(0);

    await expect(
      getTaskWithDetails(client, kiran, first.task.id)
    ).rejects.toBeInstanceOf(AuthError);

    await expect(
      updateTask(client, kiran, first.task.id, { status: "done" })
    ).rejects.toBeInstanceOf(AuthError);

    // Rahul cannot reassign his own task to someone else
    await expect(
      updateTask(client, rahul, first.task.id, { primaryAssigneeId: KIRAN_ID })
    ).rejects.toBeInstanceOf(AuthError);

    const updated = await updateTask(client, rahul, first.task.id, {
      status: "in_progress",
    });
    expect(updated.status).toBe("in_progress");
    expect(store.action_logs.length).toBeGreaterThanOrEqual(2);
  });
});
