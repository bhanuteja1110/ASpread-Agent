# ASpread AI — Integration & Environment Configuration Status

**Audit Date**: 2026-12-15 17:58 IST (`Asia/Kolkata`)  
**State Taxonomy**: `CONFIGURED` | `MISSING` | `INVALID` | `UNVERIFIED` | `HEALTHY` | `DEGRADED` | `FAILED`

---

## 1. Summary Matrix

| Integration | Configuration State | Runtime Health State | Notes |
|---|---|---|---|
| **Supabase Auth & Public API** | `CONFIGURED` | `DEGRADED` | `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` set; `/auth/v1/health` returned `200`; `/rest/v1/organizations` returned `401` (`42501`), indicating schema/grants need migration push + verification. |
| **Supabase Server Admin (`SUPABASE_SECRET_KEY`)** | `MISSING` | `FAILED` | Empty in `.env.local` (publishable key was supplied twice). Required for `bootstrap-owner`, `accept-invite`, `action_logs`, webhooks, and n8n callbacks. |
| **AI Provider — NVIDIA NIM** | `CONFIGURED` | `HEALTHY` | `AI_PROVIDER=nvidia`, `NVIDIA_API_KEY`, `NVIDIA_BASE_URL`, `NVIDIA_MODEL=nvidia/nemotron-3-ultra-550b-a55b` set. Live `chat.completions` + `tools` check succeeded. |
| **AI Providers — OpenAI / Anthropic / Gemini** | `MISSING` | `UNVERIFIED` | Optional fallback providers; unset in `.env.local` while `AI_PROVIDER=nvidia` is primary. |
| **WhatsApp Outbound Graph API** | `CONFIGURED` | `HEALTHY` | `WHATSAPP_PHONE_NUMBER_ID` (`1531927440002442`), `WHATSAPP_BUSINESS_ACCOUNT_ID` (`1936573121036513`), `WHATSAPP_ACCESS_TOKEN` verified live (`GET` Graph API `200`, `+1 555-637-2719`). |
| **WhatsApp Webhook Verification & Security** | `CONFIGURED` | `UNVERIFIED` | `WHATSAPP_APP_ID`, `WHATSAPP_APP_SECRET`, and `WHATSAPP_VERIFY_TOKEN` are set and pass local HMAC tests; live Meta callback delivery requires a public HTTPS URL (`ngrok` or Vercel). |
| **n8n Automation Integration** | `CONFIGURED` (Secret only) | `UNVERIFIED` | `N8N_INTERNAL_WEBHOOK_SECRET` is set; `N8N_TRIGGER_WEBHOOK_URL` is unset and no live n8n server has been connected/verified yet. |
| **Internal Token Secrets** | `CONFIGURED` | `HEALTHY` | `INVITE_TOKEN_SECRET` and `CRON_SECRET` are generated in `.env.local`. |

---

## 2. Environment Variable Inventory

| Variable | Exposure | Status | Purpose | Where to Obtain |
|---|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Public | `CONFIGURED` | Base callback & invite URL | Your local URL or Vercel domain |
| `APP_TIMEZONE` | Server | `CONFIGURED` | Operational timezone (`Asia/Kolkata`) | Fixed configuration |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | `CONFIGURED` | Supabase project REST/Auth endpoint | [Supabase Project API Settings](https://supabase.com/dashboard/project/_/settings/api) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | `CONFIGURED` | Client-side publishable key (RLS-scoped) | [Supabase Project API Keys](https://supabase.com/dashboard/project/_/settings/api-keys) |
| `SUPABASE_SECRET_KEY` | **Server Only** | `MISSING` | Privileged server admin key (`sb_secret_...`) | [Supabase Project API Keys](https://supabase.com/dashboard/project/_/settings/api-keys) |
| `AI_PROVIDER` | Server | `CONFIGURED` | Active LLM provider (`nvidia`) | Server config |
| `NVIDIA_API_KEY` | **Server Only** | `CONFIGURED` | NVIDIA NIM inference authentication | [NVIDIA Build API Keys](https://build.nvidia.com/) |
| `NVIDIA_BASE_URL` | Server | `CONFIGURED` | `https://integrate.api.nvidia.com/v1` | [NVIDIA NIM Docs](https://docs.api.nvidia.com/nim/) |
| `NVIDIA_MODEL` | Server | `CONFIGURED` | `nvidia/nemotron-3-ultra-550b-a55b` | [NVIDIA NIM Catalog](https://build.nvidia.com/) |
| `OPENAI_API_KEY` | **Server Only** | `MISSING` | Optional OpenAI provider key | [OpenAI API Keys](https://platform.openai.com/api-keys) |
| `ANTHROPIC_API_KEY` | **Server Only** | `MISSING` | Optional Anthropic Claude key | [Anthropic Console](https://console.anthropic.com/settings/keys) |
| `GEMINI_API_KEY` | **Server Only** | `MISSING` | Optional Google Gemini key | [Google AI Studio](https://aistudio.google.com/apikey) |
| `WHATSAPP_APP_ID` | Server | `CONFIGURED` | Meta App ID (`1436830905198362`) | [Meta App Dashboard](https://developers.facebook.com/apps/) |
| `WHATSAPP_APP_SECRET` | **Server Only** | `CONFIGURED` | Verifies `X-Hub-Signature-256` headers | Meta App Dashboard -> App Settings -> Basic |
| `WHATSAPP_PHONE_NUMBER_ID` | Server | `CONFIGURED` | Meta Cloud API sender number ID | Meta App Dashboard -> WhatsApp -> API Setup |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Server | `CONFIGURED` | WABA account ID (`1936573121036513`) | Meta App Dashboard -> WhatsApp -> API Setup |
| `WHATSAPP_ACCESS_TOKEN` | **Server Only** | `CONFIGURED` | Bearer token for Meta Graph API | Meta Business Manager -> System Users |
| `WHATSAPP_VERIFY_TOKEN` | **Server Only** | `CONFIGURED` | Challenge token for `GET /api/webhooks/whatsapp` | Generated locally; paste into Meta Webhook setup |
| `N8N_INTERNAL_WEBHOOK_SECRET` | **Server Only** | `CONFIGURED` | Signs/verifies `/api/internal/n8n/*` | Generated locally; copy to n8n `$env` |
| `N8N_BASE_URL` | Server | `CONFIGURED` | Base URL of n8n server | Self-hosted n8n or n8n Cloud |
| `N8N_TRIGGER_WEBHOOK_URL` | Server | `MISSING` | Optional outbound trigger endpoint | n8n Webhook trigger URL |
| `INVITE_TOKEN_SECRET` | **Server Only** | `CONFIGURED` | Peppers SHA-256 invite token hashes | Generated locally |
| `CRON_SECRET` | **Server Only** | `CONFIGURED` | Secures scheduled cron invocations | Generated locally |
