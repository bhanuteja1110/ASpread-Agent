# ASpread AI — Master Repair & Upgrade Implementation Plan

## Phase A: Integration Health System & Configuration Docs
1. Create `src/lib/integrations/health.ts` implementing the 7-state health model (`CONFIGURED`, `MISSING`, `INVALID`, `UNVERIFIED`, `HEALTHY`, `DEGRADED`, `FAILED`), exact missing variable descriptions, official obtainment URLs, and safe server-side live connectivity probes (NVIDIA NIM, Supabase Auth/DB, Meta WhatsApp Cloud API, n8n).
2. Expose `GET` / `POST /api/integrations/health` (authenticated for studio members; live probes gated to `settings:manage` + rate-limited) and update `/api/health`.
3. Create `docs/API_CONFIGURATION_GUIDE.md` and `docs/INTEGRATION_HEALTH.md`, and verify `.env.example` covers all variables cleanly.

## Phase B: ASpread Business Knowledge Base & Grounded Retrieval
1. Create all 7 structured documents under `knowledge/`:
   - `knowledge/aspread-company.md`
   - `knowledge/services-and-packages.md`
   - `knowledge/pricing-and-terms.md`
   - `knowledge/projects-and-case-studies.md`
   - `knowledge/faq.md`
   - `knowledge/brand-identity.md`
   - `knowledge/operating-policies.md`
   *(Clearly distinguishing verified baseline company info from `[OWNER TO CONFIRM]` custom items so nothing is fabricated.)*
2. Implement `src/lib/knowledge/retriever.ts` for fast indexed keyword + section scoring retrieval with document citations.
3. Add `search_knowledge` to typed AI tools (`src/lib/tools/schemas.ts`, `executor.ts`, `permissions.ts`) and wire automatic knowledge context injection into `orchestrator.ts` for company/package/pricing/policy questions.

## Phase C: AI Brain Upgrade & Security Hardening
1. Upgrade `src/lib/ai/providers.ts` & `orchestrator.ts`:
   - Proper OpenAI/NVIDIA tool message framing (`assistant` tool_calls + `tool` role outputs) + multi-step reasoning resilience.
   - Provider timeout (`AbortSignal.timeout(25_000)`) and clean error messages without crashing the UI.
   - Strengthened prompt injection defense for WhatsApp and stored lead/task data.
2. Expand `planMockToolCalls` fallback for knowledge queries and multi-pattern studio commands.

## Phase D: Core Bug Fixes, Rate Limiting, Pagination & Error Boundaries
1. Fix `BUG-01` (conversation ownership verification + `DELETE /api/assistant/conversations`).
2. Fix `BUG-02` (`getOverviewSnapshot` automation health, `task_assignees` for `member`, scoped `profiles`).
3. Fix `BUG-03` & `BUG-04` (`whatsappOutboundConfigured` alignment + logging unknown inbound probes by `phone_number_id`).
4. Fix `BUG-07` (`settings` `.maybeSingle()` resilience + auto default model update).
5. Fix `BUG-10` (`recordActionLog` safe error reporting).
6. Add `src/lib/http/rate-limit.ts` (sliding window per actor/IP on AI chat, auth, WhatsApp send, and mutations) + keyset/page pagination support across Projects, Tasks, Clients, and Activity logs.
7. Add `src/app/(dashboard)/error.tsx` and `src/app/global-error.tsx`.

## Phase E: Premium SaaS UI/UX Upgrades
1. Upgrade **Overview**: add Automation Health summary card, refined spacing/typography, and clickable workflow/approval drilldowns.
2. Upgrade **AI Assistant**: Stop generation (`AbortController`), Retry failed messages, Clear conversation button, formatted markdown response rendering, expandable tool execution details.
3. Upgrade **Projects, Tasks, Team, Clients, Automations, Settings**: pagination controls, live Integration Health panel with "Run Live Check" button & exact troubleshooting links, zero voice/audio controls, crisp deep charcoal + white + subtle blue visual consistency.

## Phase F: n8n Workflow Repairs & Documentation
1. Update `n8n/workflows/SAI-01`..`SAI-08` to use `$env` consistently and clean error propagation.
2. Upgrade `src/lib/n8n/engine.ts` so `SAI-05` & `SAI-06` send verified owner alerts/summaries cleanly.
3. Update `docs/N8N_SETUP.md` with n8n env permissions (`NODE_FUNCTION_ALLOW_BUILTIN=crypto`, `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`) and credential steps.

## Phase G: Comprehensive Verification & `FINAL_AUDIT_REPORT.md`
1. Add unit & integration tests for Integration Health state machine, Knowledge Base retrieval & citations, Conversation IDOR fix, Rate limiting, Pagination, and WhatsApp/n8n fixes.
2. Run live safe connection probes against NVIDIA NIM, Meta WhatsApp Cloud API, and Supabase.
3. Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` — verify zero errors.
4. Write `FINAL_AUDIT_REPORT.md` using exact verified statuses (`FIXED`, `TESTED`, `PENDING`, `BLOCKED`, `UNVERIFIED`) and push safe tracked code (excluding `.env.local`) to GitHub.
