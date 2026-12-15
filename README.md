# ASpread AI

ASpread AI is an internal AI Operations Assistant built for ASpread Studio. It enables the owner and authorized team members to manage projects, tasks, deadlines, client enquiries, reminders, notifications, reports, and automations through **text chat** and the **official Meta WhatsApp Business Cloud API**.

> **Scope Guardrail**: This platform supports **text chat and official WhatsApp Business Cloud API text/template messaging only**. Voice recording, microphone controls, speech-to-text, text-to-speech, and audio conversations are intentionally excluded.

---

## Architecture Overview

- **Trusted Boundary**: Next.js 16 App Router Server Components and API Route Handlers (`src/app/api/**`) enforce authentication, RBAC, Zod validation, idempotency, and audit logging. The browser never calls privileged database mutations or AI tools directly.
- **Database & Security**: Supabase PostgreSQL with 23 operational and audit tables (`supabase/migrations/`), Row Level Security (`RLS`) enabled on all exposed tables, least-privilege `GRANT`s, private schema `SECURITY DEFINER` helpers, UTC storage (`timestamptz`), and `Asia/Kolkata` display formatting.
- **AI Orchestration**: Configurable LLM provider (`mock`, `openai`, `anthropic`, `gemini`, `nvidia`) executing 14 typed backend tools (`src/lib/tools/`) with per-call DB permission verification and mandatory owner approval gates for quotations, discounts, financial commitments, marketing campaigns, permanent deletions, and permission changes.
- **WhatsApp Cloud API**: Official Meta Graph API client (`src/lib/whatsapp/`) with raw-body `X-Hub-Signature-256` verification, `GET` webhook challenge verification, 24-hour messaging window + approved template enforcement, verified employee phone checks, replay deduplication, and explicitly labeled development mock mode.
- **n8n Automations**: 8 exportable workflows (`SAI-01` through `SAI-08` in `n8n/workflows/`) calling HMAC-signed Next.js endpoints (`/api/internal/n8n/*`) with 5-minute replay protection and idempotency keys.

---

## Directory Structure

```text
src/
├── app/
│   ├── (auth)/login, invite/[token]
│   ├── (dashboard)/               # Overview, AI Assistant, Projects, Tasks, Team, Clients, Automations, Reports, Activity, Settings
│   ├── auth/callback/route.ts
│   └── api/                       # Auth, Projects, Tasks, Team, Clients, Reports, Settings, Approvals, Assistant, WhatsApp, n8n
├── components/
│   ├── layout/                    # Responsive sidebar + mobile drawer shell
│   ├── modules/                   # Feature client views
│   └── ui/                        # Reusable deep-charcoal UI primitives
├── lib/
│   ├── ai/                        # Provider adapter & multi-turn orchestrator
│   ├── auth/                      # Session verification, RBAC matrix, crypto helpers
│   ├── db/                        # Supabase SSR, browser, admin clients & query helpers
│   ├── domain/                    # Types, Zod schemas, IST/UTC date utilities, workflow catalog
│   ├── n8n/                       # HMAC verification & automation engine
│   ├── services/                  # Shared business logic (projects, tasks, leads, reminders, reports, audit)
│   ├── tools/                     # 14 typed AI backend tools + Zod schemas
│   └── whatsapp/                  # Meta Cloud API sender & webhook handler
└── proxy.ts                       # Next.js 16 SSR cookie refresh & route protection
supabase/migrations/               # Ordered PostgreSQL schema, RLS, grants, storage, realtime
n8n/workflows/                     # SAI-01 through SAI-08 JSON exports
docs/                              # Implementation checklist & n8n credential guide
tests/                             # Vitest unit, integration, and permission tests
```

---

## Prerequisites

- Node.js `v22+` and npm `10+`
- Supabase project (hosted or local via Supabase CLI + Docker)
- Optional for live external integrations:
  - LLM API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `NVIDIA_API_KEY`), or leave `AI_PROVIDER=mock` for deterministic local tool orchestration
  - Meta WhatsApp Business Cloud API credentials (or leave `WHATSAPP_DEV_MOCK=true` for explicitly labeled mock mode)
  - Self-hosted or cloud n8n instance

---

## Installation & Environment Setup

1. Install pinned dependencies using the committed lockfile:

```bash
npm ci
```

2. Create `.env.local` from the template:

```bash
cp .env.example .env.local
```

3. Configure required Supabase variables in `.env.local`:

```env
NEXT_PUBLIC_APP_URL=http://localhost:3000
APP_TIMEZONE=Asia/Kolkata
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
INVITE_TOKEN_SECRET=replace-with-random-64-char-hex
N8N_INTERNAL_WEBHOOK_SECRET=replace-with-random-64-char-hex
```

Never commit `.env.local` or secret keys to Git.

---

## Database Migrations (Supabase)

Apply all three migrations in timestamp order using the Supabase CLI or the Supabase Dashboard SQL Editor:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Migration files:
1. `supabase/migrations/20261215105345_initial_aspread_schema.sql` — 23 tables, UUID primary keys, foreign keys, UTC timestamps, constraints, composite/partial indexes, `private` schema.
2. `supabase/migrations/20261215105833_rls_policies_and_grants.sql` — `private` `SECURITY DEFINER` role helpers, RLS enabled on every table, explicit role `GRANT`s, owner-only role/permission mutation policies.
3. `supabase/migrations/20261215105959_storage_and_realtime.sql` — Private `project-assets` storage bucket (no audio MIME types) and Realtime publications.

---

## First-Time Onboarding

1. Start the development server:

```bash
npm run dev
```

2. Visit `http://localhost:3000/login`. When no organization exists in `public.organizations`, the page presents the **Create Initial Owner Workspace** setup flow (`POST /api/auth/bootstrap-owner`).
3. Once the owner workspace is created, public owner registration automatically locks (`403 Forbidden`).
4. Invite additional team members (`admin`, `manager`, `member`) from **Team -> Invite Member**. Each invite generates a hashed one-time onboarding URL (`/invite/<token>`).

---

## Official WhatsApp Business Cloud API Setup

1. In Meta for Developers, configure your WhatsApp app webhook URL to:
   `https://<your-domain>/api/webhooks/whatsapp`
2. Set `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, and `WHATSAPP_ACCESS_TOKEN` in `.env.local` (and set `WHATSAPP_DEV_MOCK=false` for production).
3. Register and verify employee E.164 phone numbers under **Team -> Register and Verify Employee WhatsApp**.
4. Incoming webhooks verify `X-Hub-Signature-256` over raw request bytes, deduplicate `message.id`, verify active membership, refresh the 24-hour window, and route text commands through ASpread AI. Outside the 24-hour window, outbound notifications require an approved WhatsApp template.

---

## n8n Workflows

See [docs/N8N_SETUP.md](docs/N8N_SETUP.md) for environment variables (`ASPREAD_APP_URL`, `ASPREAD_ORGANIZATION_ID`, `N8N_INTERNAL_WEBHOOK_SECRET`), credential setup, and import instructions for `SAI-01` through `SAI-08` in `n8n/workflows/`.

---

## Testing & Verification

Run all automated verification checks:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Test coverage includes:
- `tests/unit/auth-and-dates.test.ts` — UTC/IST conversion, natural deadline parsing, Meta HMAC & RBAC helpers
- `tests/unit/migrations-and-rls.test.ts` — SQL RLS coverage, `private` schema safety, `WITH CHECK` enforcement, audio MIME exclusion
- `tests/unit/whatsapp-cloud.test.ts` — Signature verification, replay deduplication, 24h window & template rules, mock vs live sender
- `tests/integration/projects-and-tasks.test.ts` — Project/task CRUD, idempotency, member IDOR isolation
- `tests/integration/ai-tools-and-chat.test.ts` — 14 AI tools, natural language commands, ambiguity clarification, approval gates, prompt injection resistance
- `tests/integration/n8n-automations.test.ts` — n8n HMAC/replay protection, idempotency, disabled workflow skipping, all 8 exported workflow JSONs
- `tests/integration/clients-reports-and-scope.test.ts` — Client lead isolation, IST operational reports, strict text-only codebase scan
- `tests/integration/rbac-boundaries.test.ts` — Comprehensive role permission boundary verification

---

## Deployment (Vercel)

1. Push the repository to a private Git repo (ensuring `.env.local` is untracked).
2. Import the project into Vercel (`vercel.json` is configured with `bom1` Mumbai region and security headers including `Permissions-Policy: microphone=()`).
3. Set all environment variables from `.env.example` in Vercel Project Settings (including `NEXT_PUBLIC_APP_URL=https://aspread-agent.vercel.app`; keep `SUPABASE_SECRET_KEY`, LLM API keys, Meta tokens, and `N8N_INTERNAL_WEBHOOK_SECRET` server-only).
4. In Supabase Dashboard -> **Authentication** -> **URL Configuration**, set Site URL to `https://aspread-agent.vercel.app` and add `https://aspread-agent.vercel.app/**` to Redirect URLs so onboarding and auth callbacks match your production domain.
5. Deploy only after verifying live Supabase migrations, Meta webhook callback URL (`https://aspread-agent.vercel.app/api/webhooks/whatsapp`), and n8n webhook URLs with the owner's explicit approval.
