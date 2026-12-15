# ASpread AI — Performance Engineering & Optimization Report

**Date (IST):** 2026-12-15
**Build Target:** Next.js `16.5.1` (App Router, React `19.3.1`, TypeScript, Turbopack)
**Scope Preserved:** Text Chat + Official Telegram Bot API (`@aspread1_bot`) only; zero voice/audio controls; all Supabase RLS, RBAC, n8n, and audit guarantees intact.

---

## 1. Original Performance Measurements (Baseline)

Collected prior to optimization against a production build (`next start` on loopback) and live NVIDIA NIM API (`integrate.api.nvidia.com/v1`):

- **`.next/static` Output:** `46` files totaling **`1,455.0 KB`** (largest chunks: `3xuoxeejevsea.js` `268.3 KB`, `2dmw69hv50z9a.js` `229.3 KB`, `2fsdub_j281jj.js` `161.7 KB`, `0cz1d0mv5g_q7.js` `110.0 KB`; CSS `242eerp-p8kzi.css` `49.8 KB`).
- **Route Latency (10 sequential requests each, cold start included):**
  - `GET /api/health`: `min: 10 ms`, `P50: 12 ms`, `P95: 717 ms`, `max: 717 ms`
  - `GET /login`: `min: 11 ms`, `P50: 15 ms`, `P95: 328 ms`, `max: 328 ms`
- **NVIDIA NIM Baseline Models (`integrate.api.nvidia.com/v1`):**
  - `nvidia/nemotron-3.5-super-vl-120b-a12b`: streaming TTFT `1,729 ms`, streaming total `2,049 ms` (`184` chars), non-streamed tool-call planning `5,856 ms` (accurate tool args).
  - `qwen/qwen4-35b-a3b`: streaming TTFT `1,223 ms`, streaming total `1,661 ms` (`228` chars), non-streamed tool-call planning `3,374 ms` (accurate `create_task` args).
  - `nvidia/nemotron-3.5-lightning-30b-a3b`: streaming TTFT `5,170 ms`, streaming total `5,645 ms` (`327` chars), non-streamed tool-call planning `2,497 ms` (guessed stale date `2025-08-15` without context).

---

## 2. Major Bottlenecks Identified

1. **Duplicate Server Authentication Roundtrips (`DashboardLayout` + RSC Pages):** `getAuthenticatedActor()` created a fresh Supabase SSR cookie client and queried Supabase Auth + `memberships` + `profiles` + `organizations` separately in layout and child RSC pages.
2. **Global Unscoped `profiles` Table Scans:** `src/lib/services/reports.ts` and `src/app/(dashboard)/team/page.tsx` queried `profiles` without scoping to the active organization's member user IDs, transferring unnecessary rows and increasing latency as tenant counts grow.
3. **Full-Column `select("*")` Over-Fetching & Unbounded Scans:** `src/lib/db/queries.ts`, `src/app/api/assistant/conversations/route.ts`, and `src/app/api/search/route.ts` pulled entire JSON payloads/descriptions instead of selective projections.
4. **Sequential History Ordering Bug & Extra Queries in AI Orchestrator:** `src/lib/ai/orchestrator.ts` fetched `.order("created_at", { ascending: true }).limit(20)`, which pulled the *oldest* 20 messages rather than the most recent window, and ran `messages` + `business_settings` sequentially; brand-new conversations also queried empty message history unnecessarily.
5. **Sequential Repeated AI Tool Lookups:** `src/lib/tools/executor.ts` re-queried `ai_permissions`, team memberships, projects, and tasks independently across multiple tool calls in a single assistant turn, and executed read-only tools one by one.
6. **Non-Streamed 2-Turn LLM Blocking + Post-Message Conversation Refetch:** `/api/assistant/chat` blocked until both LLM rounds completed before sending any UI tokens, and `AssistantChatClient` performed an extra `GET /api/assistant/conversations` request after every single message.
7. **Missing Composite Indexes & Long-Running Synchronous Tasks:** Hot queries lacked composite `(organization_id, ...)` ordering indexes, and workflow batches lacked a tracked async job queue with progress, timeouts, deduplication, and retries.
8. **Eager Modal Bundling in Shared Shell:** `DashboardShell.tsx` bundled the `Quick Command and Search` modal (`ModalDialog`, search state, debounced `/api/search` effects) on every dashboard route regardless of whether search was opened.

---

## 3. Files & Components Changed

### Added Files
- `src/lib/perf/metrics.ts` — Non-PII rolling runtime telemetry buffer (`computePercentile`, `recordPerfSample`, `buildServerTimingHeader`, `getPerfSummarySnapshot`, `createCorrelationId`, `clearPerfSamplesForTest`).
- `src/lib/jobs/runner.ts` — Background job runner (`enqueueBackgroundJob`, `executeBackgroundJob`, `getBackgroundJob`, `listBackgroundJobs`, `retryFailedBackgroundJob`) supporting unique job IDs, `queued` / `running` / `completed` / `failed` states, progress percentage, `idempotencyKey` deduplication, exponential backoff retries, timeouts, and org/role isolation.
- `src/app/api/jobs/route.ts` — Authenticated `GET` (list org/user jobs) and `POST` (enqueue automation batch or operational report job) endpoints with `Server-Timing`.
- `src/app/api/jobs/[id]/route.ts` — Authenticated `GET` (poll status) and `POST` (manual safe retry for failed jobs).
- `src/app/api/perf/route.ts` — Owner/Admin-only (`settings:manage`) `GET` P50/P95 runtime telemetry endpoint (`Cache-Control: no-store`).
- `src/components/layout/GlobalSearchModal.tsx` — Extracted command/search modal loaded lazily via `next/dynamic(..., { ssr: false })`.
- `supabase/migrations/20261215233000_performance_indexes_and_background_jobs.sql` — 5 composite indexes + RLS-enabled `public.background_jobs` table.
- `tests/unit/perf-and-routing.test.ts` — Unit tests for P50/P95 math, prompt complexity routing, conversation compression, and token streaming TTFT.
- `tests/integration/jobs-and-streaming.test.ts` — Integration tests for background job idempotency, retries, timeouts, cross-org isolation, and AI turn streaming/history optimizations.

### Modified Files
- `src/lib/auth/session.ts` & `src/lib/db/server-context.ts` — Added `withRequestCache` (`React.cache` with test-safe fallback) for `getCachedServerSupabaseClient` and `getAuthenticatedActor`.
- `src/lib/db/queries.ts`, `src/lib/services/reports.ts`, `src/app/(dashboard)/team/page.tsx`, `src/app/api/assistant/conversations/route.ts`, `src/app/api/search/route.ts`, `src/app/api/health/route.ts` — Scoped `profiles` lookups to org member IDs, converted hot queries to selective column lists, bounded thread history to latest 80 messages, and added `Server-Timing` + `X-Request-Id` telemetry.
- `src/lib/domain/schemas.ts` — Added optional `stream: z.boolean()` to `assistantChatRequestSchema`.
- `src/lib/tools/executor.ts` — Added `createToolExecutionContext` per-turn read caching (`ai_permissions`, team, projects, tasks) with automatic invalidation on write operations + tool timing metrics.
- `src/lib/ai/providers.ts` — Added `NVIDIA_FAST_MODEL` (`"qwen/qwen4-35b-a3b"`), `classifyPromptComplexity`, `selectRoutedNvidiaModel`, and real OpenAI/NVIDIA `stream: true` incremental token + tool-call delta accumulation (`ttftMs`, `abortSignal`).
- `src/lib/ai/orchestrator.ts` — Added `compressConversationHistory`, newest-first bounded history loading (`limit(14)` + chronological sort), skipped history fetch on new conversations, concurrent DB loading & user message persistence, parallel read-only tool batching + call deduplication, streaming lifecycle hooks (`onStatus`, `onResetStream`, `onToolResults`, `onToken`), returned `conversation` summary metadata, and recorded AI/DB timing metrics.
- `src/app/api/assistant/chat/route.ts` — Added SSE streaming (`text/event-stream`) while preserving JSON responses and adding `Server-Timing` headers.
- `src/components/modules/assistant/AssistantChatClient.tsx` — Upgraded `sendMessage` to consume live SSE frames incrementally (`status`, `tools`, `reset`, `token`, `done`, `error`), display live stage indicators, and upsert `done.conversation` directly into sidebar state instead of refetching `/api/assistant/conversations`.
- `src/components/modules/automations/AutomationsClient.tsx` — Added non-blocking `Queue Background` workflow trigger, progress polling (`0–100%`), and failed job retry button.
- `src/components/modules/settings/SettingsClient.tsx` — Added admin-only `Runtime Latency (P50 / P95)` diagnostics panel inside Settings -> Integration Health.
- `src/components/layout/DashboardShell.tsx` — Lazy-loaded `GlobalSearchModal` via `next/dynamic(..., { ssr: false })` only when `searchOpen` is true.
- `tests/unit/migrations-and-rls.test.ts` — Added migration assertions for composite indexes, `background_jobs` RLS, `revoke all`, and org policies.

---

## 4. Frontend Improvements

- Extracted `GlobalSearchModal` from `DashboardShell.tsx` and deferred loading with `next/dynamic(..., { ssr: false })`, eliminating `ModalDialog`, search state, and `/api/search` listeners until `Cmd/Ctrl+K` or clicking Search.
- Upgraded `AssistantChatClient` to consume live SSE token chunks incrementally instead of waiting for complete server responses before starting a client timer, displaying live execution stages (`Understanding request...`, `Executing operations...`, `Preparing response...`).
- Eliminated the redundant `GET /api/assistant/conversations` network roundtrip after every assistant reply by returning conversation metadata directly in the `done` event.
- Eliminated a `react-hooks/set-state-in-effect` render cycle in `SettingsClient` by fetching `/api/perf` explicitly on switching to the `Integration Health` tab or clicking refresh.

---

## 5. Backend Improvements

- Request-scoped deduplication of `getCachedServerSupabaseClient()` and `getAuthenticatedActor()` via React `cache(...)` prevents duplicate Supabase Auth + membership/profile queries across `DashboardLayout` and nested RSC pages.
- Scoped `profiles` lookups strictly to active org member IDs in `reports.ts` and `team/page.tsx`.
- Parallelized independent DB reads in `/api/search`, `/api/assistant/conversations`, `queries.ts`, `reports.ts`, and `orchestrator.ts`.
- Added standardized `Server-Timing` and `X-Request-Id` response headers alongside rolling P50/P95 telemetry (`GET /api/perf`, admin/owner gated).
- Added a DB-backed + resilience-fallback background job queue (`/api/jobs`, `/api/jobs/[id]`) with `idempotencyKey` deduplication, exponential backoff retries, timeouts, and cross-org isolation.

---

## 6. AI Execution Improvements

- **Complexity Routing:** Added `classifyPromptComplexity` and `selectRoutedNvidiaModel`: when configured on the default NVIDIA model (`nvidia/nemotron-3.5-super-vl-120b-a12b`), read-only queries (`"Show overdue projects"`, `"What is Rahul working on?"`) and Round-2 tool synthesis turns automatically route to `qwen/qwen4-35b-a3b`, reserving `120B` for initial complex multi-step tool planning (`create`, `assign`, `schedule`, `approval`, etc.) while still honoring explicit non-default model overrides.
- **True Token & Tool Streaming:** Added OpenAI/NVIDIA `stream: true` parsing emitting tokens incrementally with safe `onResetStream` clearing if Round-1 emits filler text before `tool_calls`.
- **Context Compression & Bounded History:** Fetches the newest 14 messages (fixing the earlier `ascending: true, limit(20)` bug), sorts chronologically, and compresses older turns beyond the latest 8 into `[Earlier conversation summary (...)]` via `compressConversationHistory`.
- **Parallel Read Tools + Per-Turn Caching:** `createToolExecutionContext` caches `ai_permissions`, team options, projects, and tasks per turn (invalidating on mutations), deduplicates identical tool calls, and runs contiguous read-only tools concurrently via `Promise.all`.

---

## 7. Database Improvements

- Created migration `supabase/migrations/20261215233000_performance_indexes_and_background_jobs.sql`:
  - `idx_conversations_org_user_last (organization_id, user_id, last_message_at desc)`
  - `idx_messages_org_conv_created_desc (organization_id, conversation_id, created_at desc)`
  - `idx_action_logs_org_actor_created (organization_id, actor_user_id, created_at desc)`
  - `idx_notification_logs_org_recipient_created (organization_id, recipient_user_id, created_at desc)`
  - `idx_automation_runs_org_status_created (organization_id, status, created_at desc)`
  - `public.background_jobs` table with `idx_background_jobs_org_status_created`, partial unique `uq_background_jobs_org_idempotency`, `updated_at` trigger, `enable row level security`, `revoke all ... from public, anon`, `grant select ... to authenticated`, and org-isolated RLS policies using `private.has_org_role` / `private.is_org_member`.
- Switched broad `select("*")` projections across hot paths (`queries.ts`, `search/route.ts`, `conversations/route.ts`, `orchestrator.ts`, `reports.ts`) to explicit narrow columns and bounded `.limit(...)` windows.

---

## 8. Model Performance Comparison (Live NVIDIA NIM Measurements)

| Model | Role | Streaming TTFT (Baseline -> After Run) | Streaming Total (Baseline -> After Run) | Non-Streamed Tool-Call Time (Baseline) | Accuracy Notes |
| --- | --- | --- | --- | --- | --- |
| `nvidia/nemotron-3.5-super-vl-120b-a12b` | Complex tool planning (default) | `1,729 ms` -> `1,663 ms` | `2,049 ms` -> `1,724 ms` | `5,856 ms` | Reliable argument extraction (`create_task`) |
| `qwen/qwen4-35b-a3b` | Routed fast model (simple reads & Round-2 synthesis) | `1,223 ms` -> `2,094 ms` | `1,661 ms` -> `2,151 ms` | `3,374 ms` | Fast synthesis & accurate tool args; subject to ~`1.2–2.1 s` upstream NIM variance |
| `nvidia/nemotron-3.5-lightning-30b-a3b` | Fallback candidate only (`#3` in chain) | `5,170 ms` | `5,645 ms` | `2,497 ms` | Higher streaming TTFT (`5.17 s`) and guessed wrong date in planning probe — kept only as fallback |

*Note: Upstream NIM latencies reflect single live samples across different network windows rather than fixed averages.*

---

## 9. Before-and-After Performance Results

| Metric | Before Optimization | After Optimization | Notes / Context |
| --- | --- | --- | --- |
| Production routes (`GET /api/health`, 10 reqs) | `min 10 ms`, `P50 12 ms`, `P95 717 ms`, `max 717 ms` | `min 6 ms`, `P50 11 ms`, `P95 17 ms`, `max 112 ms` | Post-warmup production run; emits `Server-Timing` + `X-Request-Id` |
| Page route (`GET /login`, 10 reqs) | `min 11 ms`, `P50 15 ms`, `P95 328 ms`, `max 328 ms` | `min 12 ms`, `P50 14 ms`, `P95 153 ms`, `max 187 ms` | Post-warmup production run (`200 OK`) |
| Unauth guard latency (`GET /api/perf`, `GET /api/jobs`) | N/A | `P50 3 ms`, `P95 4 ms` (`401`) | Fast permission rejection with zero DB leak |
| Concurrency check (5 parallel `GET /api/health`) | Not measured | `5/5` succeeded in `19 ms` total | Zero errors under parallel burst |
| `.next/static` total bundle assets | `46` files / `1,455.0 KB` | `49` files / `1,469.8 KB` | `+14.8 KB` total across new async chunks (Perf table + Jobs UI + split `GlobalSearchModal` deferred until opened) |
| Post-message conversation list refetch | `1` extra HTTP `GET` per reply | `0` extra HTTP requests | Returned inside `done` SSE event |
| New conversation history DB read | `1` unnecessary `messages` query | `0` `messages` queries | Skipped cleanly when `conversationId` is absent |
| Unit & integration test suite (`vitest run`) | Baseline passing prior to changes | `14` files / `57` tests passed (`5.22 s`) | Added unit & integration coverage for routing, P50/P95, jobs, and RLS migration |

---

## 10. Remaining Bottlenecks & Unverified Areas

1. **Migration Application on Remote Supabase:** `supabase/migrations/20261215233000_performance_indexes_and_background_jobs.sql` has been validated by static SQL/RLS unit tests, **not yet applied to the live remote Supabase Postgres instance** (no `SUPABASE_SECRET_KEY` / direct DB CLI session configured locally). Until applied, `/api/jobs` safely operates via its org-isolated in-memory fallback per Node worker; `background_jobs` persistence requires applying the migration.
2. **In-Memory Telemetry Scope (`metrics.ts`):** Rolling P50/P95 metrics store the latest `240` samples per serverless worker instance in memory rather than external Redis/ClickHouse (zero added infrastructure cost, non-persistent across cold restarts).
3. **Authenticated Dashboard / Live E2E Benchmarks:** Live authenticated dashboard page load timings (Overview, Projects, Tasks, streaming Assistant chat against live Supabase + NVIDIA NIM in browser) were not timed against production Supabase locally because no `SUPABASE_SECRET_KEY` or authenticated session was exercised in the automated browser check.
4. **Upstream NIM Network Latency:** Time to first token against `integrate.api.nvidia.com/v1` remains governed by external NVIDIA inference queue latency (~`1.2 s–2.1 s` observed), though true SSE streaming now renders tokens immediately upon arrival instead of blocking until full multi-turn completion.

---

## 11. Security & Reliability Checks

- **TypeScript (`npx tsc --noEmit`):** Passed with `0` errors.
- **ESLint (`npx eslint src tests`):** Passed with `0` errors and `0` warnings.
- **Vitest (`npx vitest run`):** `14/14` test files passed, `57/57` tests passed, covering:
  - Migration & RLS invariants (including `background_jobs` RLS, `revoke all`, `private.has_org_role`, composite indexes).
  - Job idempotency deduplication, exponential backoff retry logic, timeouts, and strict cross-organization / role boundaries.
  - Prompt complexity routing, conversation compression, P50/P95 percentile math, and streaming TTFT delta handling.
  - Pre-existing RBAC, AI tool permissions, approval gates, Telegram bot verification, and n8n automation suites.
- **Live Auth Boundary Check (HTTP `401` / Redirects):** Verified `/api/perf` and `/api/jobs` reject unauthenticated calls with `401`; browser inspection confirmed unauthenticated `/assistant` and `/settings` cleanly redirect to `/login?next=...` with zero console errors or `500` responses, zero horizontal overflow across `1280x800` desktop and `390x844` mobile `/login`.
- **Secret Hygiene:** No API keys, tokens, or private user text are logged in telemetry or committed (`NEXT_PUBLIC_` vars contain zero backend keys; `.env.local` stays excluded from Git).

---

## 12. Production Build & Deployment Status

- **Production Build (`npx next build`):** Succeeded (`49` routes compiled cleanly under Next.js `16.5.1` Turbopack).
- **Manual Owner Action Before Full Production Activation:**
  1. Apply `supabase/migrations/20261215233000_performance_indexes_and_background_jobs.sql` via Supabase SQL Editor or `supabase db push` so the 5 composite indexes and `background_jobs` table are live in Postgres.
  2. Deploy/push commits to Vercel (`aspread-agent.vercel.app`) where live production environment variables (`SUPABASE_SECRET_KEY`, `NVIDIA_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `N8N_WEBHOOK_SECRET`) are configured.
