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
| `nvidia` | `NVIDIA_API_KEY`, `NVIDIA_BASE_URL` (`https://integrate.api.nvidia.com/v1`), `NVIDIA_MODEL` (`nvidia/nemotron-3.5-super-vl-120b-a12b`) | [build.nvidia.com](https://build.nvidia.com/) |
| `openai` | `OPENAI_API_KEY`, `OPENAI_MODEL` (optional `OPENAI_BASE_URL`) | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| `anthropic` | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) |
| `gemini` | `GEMINI_API_KEY`, `GEMINI_MODEL` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| `mock` | None | Built-in deterministic tool planner |

---

## 3. Official Telegram Bot API & App Credentials

| Variable | Visibility | Purpose | Where to Obtain |
|---|---|---|---|
| `TELEGRAM_BOT_TOKEN` | **Server Only** | Official Bot API token (`123456:ABC...`) for sending & webhook setup | Message [`@BotFather`](https://t.me/BotFather) on Telegram (`/newbot`) |
| `TELEGRAM_BOT_USERNAME` | Server | Optional handle without `@` shown in Settings & health cards | `@BotFather` bot handle |
| `TELEGRAM_WEBHOOK_SECRET` | **Server Only** | Verifies `X-Telegram-Bot-Api-Secret-Token` on `POST /api/webhooks/telegram` | Generated locally (`openssl rand -hex 32`) |
| `TELEGRAM_API_ID` | Server | Telegram app `api_id` for optional MTProto / Local Bot API server | [my.telegram.org/apps](https://my.telegram.org/apps) |
| `TELEGRAM_API_HASH` | **Server Only** | Telegram app `api_hash` paired with `TELEGRAM_API_ID` | [my.telegram.org/apps](https://my.telegram.org/apps) |
| `TELEGRAM_DEV_MOCK` | Server | Set `false` for live API only, `true` to allow labeled mock mode when bot token is absent | Environment setting |

---

## 4. n8n & Internal Authentication Secrets

| Variable | Visibility | Purpose |
|---|---|---|
| `N8N_INTERNAL_WEBHOOK_SECRET` | **Server Only** | Shared HMAC-SHA256 key between n8n workflows and `/api/internal/n8n/*` |
| `N8N_BASE_URL` | Server | Base URL of your n8n instance (`http://localhost:5678` or cloud URL) |
| `N8N_TRIGGER_WEBHOOK_URL` | Server | Optional outbound trigger URL in n8n |
| `INVITE_TOKEN_SECRET` | **Server Only** | Server pepper for hashing invitation tokens |
| `CRON_SECRET` | **Server Only** | Secret for scheduled cron calls |
