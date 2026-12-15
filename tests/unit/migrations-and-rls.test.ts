import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

function readMigration(suffix: string): string {
  const files = fs.readdirSync(MIGRATIONS_DIR);
  const match = files.find((f) => f.endsWith(suffix));
  if (!match) {
    throw new Error(`Missing migration ending with ${suffix}`);
  }
  return fs.readFileSync(path.join(MIGRATIONS_DIR, match), "utf8");
}

describe("Phase 2: Supabase schema & RLS security invariants", () => {
  const schemaSql = readMigration("initial_aspread_schema.sql");
  const rlsSql = readMigration("rls_policies_and_grants.sql");
  const storageSql = readMigration("storage_and_realtime.sql");

  it("enables RLS on every created public table", () => {
    const tableMatches = Array.from(
      schemaSql.matchAll(/create table if not exists public\.([a-z0-9_]+)/g)
    ).map((m) => m[1]);

    expect(tableMatches.length).toBeGreaterThanOrEqual(22);

    for (const table of tableMatches) {
      const pattern = new RegExp(
        `alter table public\\.${table} enable row level security;`,
        "i"
      );
      expect(rlsSql).toMatch(pattern);
    }
  });

  it("never uses deprecated auth.role() or unsafe user_metadata in RLS", () => {
    expect(rlsSql.toLowerCase()).not.toContain("auth.role()");
    expect(rlsSql.toLowerCase()).not.toContain("user_metadata");
    expect(rlsSql.toLowerCase()).not.toContain("raw_user_meta_data");
  });

  it("keeps SECURITY DEFINER helpers in private schema with empty search_path", () => {
    expect(rlsSql).not.toMatch(/create (?:or replace )?function public\./i);
    const securityDefinerBlocks = rlsSql.split(/create or replace function/i).slice(1);
    expect(securityDefinerBlocks.length).toBeGreaterThanOrEqual(4);
    for (const block of securityDefinerBlocks) {
      expect(block.toLowerCase()).toContain("security definer");
      expect(block.toLowerCase()).toContain("set search_path = ''");
      expect(block.toLowerCase()).toContain("auth.uid()");
    }
  });

  it("pairs every UPDATE policy with a WITH CHECK clause", () => {
    const updatePolicies = Array.from(
      rlsSql.matchAll(/create policy "[^"]+"\s+on [^\n]+\s+for update[\s\S]*?;/gi)
    ).map((m) => m[0]);

    expect(updatePolicies.length).toBeGreaterThanOrEqual(10);
    for (const policy of updatePolicies) {
      expect(policy.toLowerCase()).toContain("with check");
    }
  });

  it("explicitly revokes public/anon grants and prohibits audio MIME types in storage", () => {
    expect(rlsSql.toLowerCase()).toContain(
      "revoke all on all tables in schema public from public, anon;"
    );
    const sqlWithoutComments = storageSql
      .replace(/--.*$/gm, "")
      .toLowerCase();
    expect(sqlWithoutComments).not.toContain("audio/");
    expect(sqlWithoutComments).not.toContain("voice");
  });

  it("enables RLS, revokes public/anon grants, and guards updates on telegram_contacts", () => {
    const tgMigration = readMigration("replace_whatsapp_with_telegram.sql");
    expect(tgMigration.toLowerCase()).toContain(
      "alter table public.telegram_contacts enable row level security;"
    );
    expect(tgMigration.toLowerCase()).toContain(
      "revoke all on public.telegram_contacts from public, anon;"
    );
    expect(tgMigration.toLowerCase()).toContain(
      'create policy "telegram_contacts_update_admin"'
    );
    expect(tgMigration.toLowerCase()).toContain("with check");
  });

  it("adds composite query indexes and RLS-enforced background_jobs table", () => {
    const perfSql = readMigration("performance_indexes_and_background_jobs.sql");
    expect(perfSql.toLowerCase()).toContain(
      "create index if not exists idx_conversations_org_user_last"
    );
    expect(perfSql.toLowerCase()).toContain(
      "create index if not exists idx_messages_org_conv_created_desc"
    );
    expect(perfSql.toLowerCase()).toContain(
      "alter table public.background_jobs enable row level security;"
    );
    expect(perfSql.toLowerCase()).toContain(
      "revoke all on public.background_jobs from public, anon;"
    );
    expect(perfSql.toLowerCase()).toContain("private.has_org_role");
  });
});
