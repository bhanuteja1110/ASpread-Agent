# ASpread AI — Implementation Checklist

Status tracking across all 9 phases (`[x]` finished, `[ ]` pending, `[!]` blocked on external credentials/services).

## Phase 1: Foundation and Authentication
- [x] Inspect workspace and initialize Git with `.gitignore` keeping `.env.local` excluded
- [x] Pin exact package versions in `package.json` and commit `package-lock.json`
- [x] Create `.env.example` with Supabase, LLM, WhatsApp Cloud API, and n8n placeholders
- [x] Implement UTC storage / `Asia/Kolkata` formatting helpers, Zod schemas, and domain types
- [x] Implement `@supabase/ssr` client helpers, Next.js 16 `proxy.ts`, and `getUser()` actor resolver
- [x] Implement `/login`, `/invite/[token]`, `/auth/callback`, `/api/health`, `/api/auth/bootstrap-owner`, `/api/auth/accept-invite`, `/api/auth/signout`

## Phase 2: Database and RLS
- [x] Write SQL migrations for all core tables, UUID primary keys, foreign keys, indexes, constraints, and Storage bucket policies
- [x] Enable RLS, explicit role `GRANT`s, and `private` schema helper functions on all exposed tables
- [x] Write automated schema/RLS static verification tests

## Phase 3: Dashboard and Overview
- [x] Build deep charcoal + white + subtle blue layout shell with desktop sidebar and mobile drawer
- [x] Build Overview page with active projects, task counts, overdue items, approvals, team workload, and recent activity

## Phase 4: Projects and Task Management
- [x] Build Projects CRUD, search/filter, milestones, and detail views + API routes
- [x] Build Tasks CRUD, multi-assignees, comments, blockers, priorities, and detail views + API routes

## Phase 5: Official WhatsApp Business Cloud API
- [x] Implement raw-body `X-Hub-Signature-256` verification and `GET` webhook challenge
- [x] Implement incoming text handling, verified contact verification, delivery status tracking, 24h window + template sender, and dev mock mode

## Phase 6: AI Tools and Text Chat
- [x] Implement all 14 Zod-validated, permission-checked, action-logged backend AI tools
- [x] Implement owner approval gate (`approvals`) and approval decision API
- [x] Implement configurable LLM provider adapter (`openai`, `anthropic`, `gemini`, `mock`)
- [x] Build `/assistant` text-only chat UI (no voice/audio controls)

## Phase 7: n8n Automations
- [x] Implement HMAC-authenticated `/api/internal/n8n/*` routes with replay and idempotency protection
- [x] Export `SAI-01` through `SAI-08` n8n workflow JSONs and setup guide
- [x] Build `/automations` UI with toggle, run history, and failure alerts

## Phase 8: Clients, Reports, Activity, Settings
- [x] Build `/clients` lead intake, status workflow, and project conversion
- [x] Build `/reports` daily/weekly operational summaries in IST
- [x] Build `/activity` auditable action/notification/approval history
- [x] Build `/team` member management, invites, and WhatsApp verification
- [x] Build `/settings` organization config, AI provider, WhatsApp, n8n, and owner-only role/AI permission matrix

## Phase 9: Verification and Documentation
- [x] Run full Vitest suite (unit, integration, permission tests)
- [x] Run `npm run lint`, `npm run typecheck`, and `npm run build`
- [x] Update `README.md` and `docs/N8N_SETUP.md`
- [!] Live end-to-end tests against hosted Supabase, Meta Cloud API, LLM API, and n8n instance (blocked until real credentials are supplied in `.env.local`)
