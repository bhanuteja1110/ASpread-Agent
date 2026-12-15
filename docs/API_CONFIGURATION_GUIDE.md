# ASpread AI — API Configuration Guide

Every credential below belongs in `.env.local` (for local development) or encrypted Vercel/hosting Environment Variables (for production). Never expose server-only keys via `NEXT_PUBLIC_*` and never commit `.env.local` to Git.

---

## 1. Supabase (PostgreSQL, Auth, RLS, Storage, Realtime)

| Variable | Visibility | Purpose | Where to Obtain |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Project API endpoint | Supabase Dashboard -> Project Settings -> API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | Browser/SSR publishable key (`sb_publishable_...`) | Supabase Dashboard -> Project Settings -> API Keys |
| `SUPABASE_SECRET_KEY` | **Server Only** | Admin key (`sb_secret_...` / `service_role`) for owner bootstrap, invites, webhooks, n8n, audit logs | Supabase Dashboard -> Project Settings -> API Keys |

---

## 2. AI Provider Configuration

Set `AI_PROVIDER` to one of: `nvidia`, `openai`, `anthropic`, `gemini`, or `mock`.

| Provider | Required Variables | Official Portal |
|---|---|---|
| `nvidia` | `NVIDIA_API_KEY`, `NVIDIA_BASE_URL` (`https://integrate.api.nvidia.com/v1`), `NVIDIA_MODEL` (`nvidia/nemotron-3-ultra-550b-a55b`) | [build.nvidia.com](https://build.nvidia.com/) |
| `openai` | `OPENAI_API_KEY`, `OPENAI_MODEL` (optional `OPENAI_BASE_URL`) | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| `anthropic` | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) |
| `gemini` | `GEMINI_API_KEY`, `GEMINI_MODEL` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| `mock` | None | Built-in deterministic tool planner |

---

## 3. Official Meta WhatsApp Business Cloud API

| Variable | Visibility | Purpose | Where to Obtain |
|---|---|---|---|
| `WHATSAPP_APP_ID` | Server | Meta App identifier | Meta App Dashboard -> App Settings -> Basic |
| `WHATSAPP_APP_SECRET` | **Server Only** | Verifies `X-Hub-Signature-256` HMAC on incoming webhooks | Meta App Dashboard -> App Settings -> Basic |
| `WHATSAPP_PHONE_NUMBER_ID` | Server | Cloud API Phone Number ID | Meta App Dashboard -> WhatsApp -> API Setup |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Server | WABA identifier | Meta App Dashboard -> WhatsApp -> API Setup |
| `WHATSAPP_ACCESS_TOKEN` | **Server Only** | System User permanent bearer token | Meta Business Manager -> System Users |
| `WHATSAPP_VERIFY_TOKEN` | **Server Only** | Random secret string matched on `GET /api/webhooks/whatsapp` | Generate locally (`openssl rand -hex 32`) and paste in Meta Webhooks |
| `WHATSAPP_DEV_MOCK` | Server | Set `false` for live API only, `true` to allow labeled mock mode when keys are absent | Environment setting |

---

## 4. n8n & Internal Authentication Secrets

| Variable | Visibility | Purpose |
|---|---|---|
| `N8N_INTERNAL_WEBHOOK_SECRET` | **Server Only** | Shared HMAC-SHA256 key between n8n workflows and `/api/internal/n8n/*` |
| `N8N_BASE_URL` | Server | Base URL of your n8n instance (`http://localhost:5678` or cloud URL) |
| `N8N_TRIGGER_WEBHOOK_URL` | Server | Optional outbound trigger URL in n8n |
| `INVITE_TOKEN_SECRET` | **Server Only** | Server pepper for hashing invitation tokens |
| `CRON_SECRET` | **Server Only** | Secret for scheduled cron calls |
