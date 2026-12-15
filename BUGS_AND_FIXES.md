# ASpread AI — Bugs and Gaps Discovered During Audit

Every entry below was directly observed in the inspected codebase prior to repair.

---

## BUG-01: IDOR Risk in `GET /api/assistant/conversations?conversationId=...`
- **Location**: [route.ts](file:///d:/Aspread%20Agent/src/app/api/assistant/conversations/route.ts#L28-L38)
- **Expected**: Non-admin users may only fetch messages from conversations they own (`conversation.user_id === actor.userId`).
- **Actual**: Route queries `messages` directly by `conversation_id` + `organization_id` without checking `conversations.user_id` first.
- **Root Cause**: Missing explicit server-side conversation ownership verification before selecting messages.
- **Planned Fix**: Verify conversation row ownership (`owner`/`admin` or `user_id === actor.userId`) before loading messages; add `DELETE /api/assistant/conversations` for clear/delete controls.

## BUG-02: `OverviewSnapshot` Misses Automation Health and `task_assignees` for Members
- **Location**: [queries.ts](file:///d:/Aspread%20Agent/src/lib/db/queries.ts#L44-L120)
- **Expected**: Overview dashboard shows live automation health (`automation_configs` / `automation_runs`), and `member` role sees tasks where they are listed in `task_assignees`, with `profiles` scoped to org members.
- **Actual**: `automation_configs` and `automation_runs` are never queried; `member` task query checks only `primary_assignee_id` and `created_by`; `profiles` query fetches without `.in("id", memberIds)`.
- **Root Cause**: Omitted queries and incomplete member assignee filter.
- **Planned Fix**: Query `automation_configs` + recent `automation_runs` for Overview, include `task_assignees` for `member` role, and scope `profiles` query with `.in("id", memberUserIds)`.

## BUG-03: WhatsApp Outbound Mode Flag Mismatch on 24h Window Error Path
- **Location**: [client.ts](file:///d:/Aspread%20Agent/src/lib/whatsapp/client.ts#L146-L152)
- **Expected**: `delivery_mode` reflects `whatsappOutboundConfigured` consistently across all paths.
- **Actual**: Lines 146 & 151 still reference `env.whatsappLiveConfigured` while line 166 checks `env.whatsappOutboundConfigured`.
- **Root Cause**: Partial update when separating outbound token checks from webhook secret checks.
- **Planned Fix**: Unify outbound delivery mode detection cleanly using `env.whatsappOutboundConfigured`.

## BUG-04: Unverified Inbound WhatsApp Probes Not Logged When Sender Unknown
- **Location**: [webhook.ts](file:///d:/Aspread%20Agent/src/lib/whatsapp/webhook.ts#L113-L126)
- **Expected**: Unauthorized or unregistered WhatsApp messages reaching a studio's `phone_number_id` are recorded safely in `action_logs` for security auditing.
- **Actual**: If `contact` is null, `contact?.organization_id` is undefined, so nothing is recorded in `action_logs`.
- **Root Cause**: No lookup by `value.metadata.phone_number_id` against `business_settings.whatsapp_phone_number_id`.
- **Planned Fix**: Resolve `organization_id` from `business_settings` by `phone_number_id` when sender is unknown and log `whatsapp.inbound_unregistered` cleanly.

## BUG-05: Missing ASpread Business Knowledge Base & Grounded Retrieval
- **Location**: Missing `knowledge/` directory and AI retrieval tool.
- **Expected**: AI retrieves accurate ASpread company, services, packages, pricing, terms, FAQ, brand, and policy documents before answering company queries, citing sources and never inventing figures.
- **Actual**: No knowledge base files or retrieval tool exist.
- **Root Cause**: Not yet implemented.
- **Planned Fix**: Create all 7 `knowledge/*.md` files, build `src/lib/knowledge/retriever.ts`, add `search_knowledge` AI tool, and ground system prompts with retrieved context.

## BUG-06: AI Chat Missing Retry, Stop Generation, Clear Controls, and Native Tool Framing
- **Location**: [AssistantChatClient.tsx](file:///d:/Aspread%20Agent/src/components/modules/assistant/AssistantChatClient.tsx) & [providers.ts](file:///d:/Aspread%20Agent/src/lib/ai/providers.ts)
- **Expected**: Chat supports Stop generation, Retry failed messages, Clear conversation, formatted markdown output, and proper OpenAI/NVIDIA/Anthropic/Gemini multi-step tool response framing + error handling.
- **Actual**: Missing Stop/Retry/Clear buttons; failed sends leave orphaned user bubble; `providers.ts` passes round-2 tool results as plain `system` string without proper error catching.
- **Root Cause**: Minimal initial chat implementation.
- **Planned Fix**: Upgrade `AssistantChatClient.tsx` with `AbortController`, retry/clear actions, markdown-safe renderer, and upgrade `providers.ts` + `orchestrator.ts` with native tool framing & safe API error handling.

## BUG-07: Missing Integration Health State Machine & Settings Resilience
- **Location**: [env.ts](file:///d:/Aspread%20Agent/src/lib/env.ts), [settings/page.tsx](file:///d:/Aspread%20Agent/src/app/(dashboard)/settings/page.tsx), [SettingsClient.tsx](file:///d:/Aspread%20Agent/src/components/modules/settings/SettingsClient.tsx)
- **Expected**: Standardized health states (`CONFIGURED`, `MISSING`, `INVALID`, `UNVERIFIED`, `HEALTHY`, `DEGRADED`, `FAILED`), live connectivity diagnostics, resilient `.maybeSingle()` queries, and auto-suggested default model when switching AI provider.
- **Actual**: Boolean flags only; `.single()` throws on missing settings row; model input does not update when switching AI provider.
- **Root Cause**: Initial config screen lacked state machine and live provider probe endpoint.
- **Planned Fix**: Implement `src/lib/integrations/health.ts` + `POST /api/integrations/health`, use `.maybeSingle()` with safe defaults, and add interactive connection checks in Settings.

## BUG-08: Missing Rate Limiting, Pagination, and Error Boundaries
- **Location**: API routes (`src/app/api/**`), list services, and App Router layouts.
- **Expected**: API routes enforce sliding-window rate limiting; Projects/Tasks/Clients/Activity support pagination; `error.tsx` & `global-error.tsx` catch runtime UI faults gracefully.
- **Actual**: No rate limiter, flat unpaginated queries, and no `error.tsx` / `global-error.tsx`.
- **Root Cause**: Omitted in initial build.
- **Planned Fix**: Add `src/lib/http/rate-limit.ts` enforced across AI, auth, and mutation routes; add pagination parameters & UI pagination controls; add `error.tsx` and `global-error.tsx`.

## BUG-09: `n8n` Workflows Mix `process.env` vs `$env` and `SAI-05`/`SAI-06` Do Not Notify Owner
- **Location**: `n8n/workflows/SAI-01`..`SAI-08`, [engine.ts](file:///d:/Aspread%20Agent/src/lib/n8n/engine.ts)
- **Expected**: Consistent `$env` usage in Code nodes, `SAI-05` & `SAI-06` optionally alert verified owner when overdue/blocked issues or daily reports are produced, and `SAI-01` routes verified text commands cleanly.
- **Actual**: Code nodes mix `process.env` and `$env`; `SAI-05`/`SAI-06` only record `automation_runs`.
- **Root Cause**: Initial workflow templates kept minimal.
- **Planned Fix**: Standardize `$env` in all 8 workflow JSONs, add verified-owner notification dispatch in `SAI-05`/`SAI-06`, and update `docs/N8N_SETUP.md`.

## BUG-10: `recordActionLog` Silently Drops DB Insert Errors Without Logging
- **Location**: [audit.ts](file:///d:/Aspread%20Agent/src/lib/services/audit.ts#L17-L34)
- **Expected**: Capture insert failures (such as missing `SUPABASE_SECRET_KEY`) and emit safe diagnostic warning without leaking secrets or crashing read paths.
- **Actual**: Awaits `.insert()` without reading `{ error }`.
- **Root Cause**: Missing error check on Supabase insert response.
- **Planned Fix**: Inspect `{ error }` in `recordActionLog` and log safe diagnostic context (`console.error` with action name only, never secrets).
