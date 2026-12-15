import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthenticatedActor, MemberRole } from "@/lib/domain/types";
import { AuthError } from "@/lib/auth/session";
import { createLead, listLeads } from "@/lib/services/leads";
import { generateOperationalReport } from "@/lib/services/reports";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const MANAGER_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";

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

class InMemoryTable {
  private filters: Array<(r: Record<string, unknown>) => boolean> = [];
  private mode: "select" | "insert" = "select";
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

  eq(col: string, val: unknown) {
    this.filters.push((r) => r[col] === val);
    return this;
  }

  order() {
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
        id: `eeee0000-0000-4000-8000-00000000000${rows.length + idx + 1}`.slice(0, 36),
        created_at: new Date().toISOString(),
        ...(item as Record<string, unknown>),
      }));
      rows.push(...added);
      return { data: this.singleFlag ? added[0] : added, error: null };
    }

    const matched = rows.filter((r) => this.filters.every((f) => f(r)));
    return { data: this.singleFlag ? matched[0] ?? null : matched, error: null };
  }
}

function makeFakeDb() {
  const store = {
    projects: [
      {
        id: "10000000-0000-4000-8000-000000000001",
        organization_id: ORG_ID,
        name: "Studio Revamp",
        status: "active",
        deadline_at: "2026-12-25T12:30:00.000Z",
      },
    ] as Array<Record<string, unknown>>,
    tasks: [
      {
        id: "20000000-0000-4000-8000-000000000001",
        organization_id: ORG_ID,
        title: "Design header",
        status: "blocked",
        primary_assignee_id: MEMBER_ID,
        due_at: "2025-01-01T12:30:00.000Z",
      },
    ] as Array<Record<string, unknown>>,
    client_leads: [] as Array<Record<string, unknown>>,
    approvals: [] as Array<Record<string, unknown>>,
    profiles: [
      { id: MEMBER_ID, full_name: "Rahul Sharma" },
    ] as Array<Record<string, unknown>>,
    operational_reports: [] as Array<Record<string, unknown>>,
    action_logs: [] as Array<Record<string, unknown>>,
  };

  const db = {
    from: (table: string) =>
      new InMemoryTable(
        table,
        store as Record<string, Array<Record<string, unknown>>>
      ),
  } as unknown as SupabaseClient;

  return { db, store };
}

function listAllSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listAllSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe("Phase 8: Clients, Reports, Permissions & Text-Only Scope Guard", () => {
  it("enforces lead permissions and isolates unassigned leads from members", async () => {
    const { db } = makeFakeDb();
    const manager = makeActor(MANAGER_ID, "manager");
    const member = makeActor(MEMBER_ID, "member");

    await expect(
      createLead(db, member, {
        companyName: "Blocked Co",
        contactName: "Test",
        requirements: "Unauthorized lead",
      })
    ).rejects.toBeInstanceOf(AuthError);

    const created = await createLead(db, manager, {
      companyName: "Horizon Retail",
      contactName: "Ananya",
      requirements: "Ecommerce storefront and CMS",
      source: "website",
      assignedUserId: MANAGER_ID,
    });
    expect(created.lead.company_name).toBe("Horizon Retail");

    const memberVisible = await listLeads(db, member);
    expect(memberVisible).toHaveLength(0);

    const managerVisible = await listLeads(db, manager);
    expect(managerVisible).toHaveLength(1);
  });

  it("generates operational reports for managers/owners and blocks members", async () => {
    const { db, store } = makeFakeDb();
    const manager = makeActor(MANAGER_ID, "manager");
    const member = makeActor(MEMBER_ID, "member");

    await expect(
      generateOperationalReport(db, member, "daily")
    ).rejects.toBeInstanceOf(AuthError);

    const report = await generateOperationalReport(db, manager, "daily");
    expect(report.summary_markdown).toContain("DAILY Operations Report");
    expect(report.summary_markdown).toContain("1 active");
    expect(store.operational_reports).toHaveLength(1);
  });

  it("contains zero voice, speech recording, STT, TTS, or audio conversation APIs in src/", () => {
    const srcFiles = listAllSourceFiles(path.resolve(process.cwd(), "src"));
    const forbiddenPatterns = [
      "SpeechRecognition",
      "webkitSpeechRecognition",
      "speechSynthesis",
      "MediaRecorder",
      "getUserMedia",
      "<audio",
    ];

    for (const filePath of srcFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      for (const token of forbiddenPatterns) {
        expect(content).not.toContain(token);
      }
    }
  });
});
