# ASpread AI — n8n Workflows & Credential Setup Guide

ASpread AI uses n8n for scheduled and event-driven operational workflows (`SAI-01` through `SAI-08`), while keeping the Next.js backend as the **trusted security and permission boundary**. n8n never receives database credentials or bypasses RBAC.

## 1. Environment Variables Required in n8n

Configure these environment variables on your n8n host/container before activating any workflow:

| Variable | Description | Example |
|---|---|---|
| `ASPREAD_APP_URL` | Base URL of your Next.js deployment | `https://aspread-ops.vercel.app` |
| `ASPREAD_ORGANIZATION_ID` | Studio UUID from `public.organizations` | `11111111-1111-4111-8111-111111111111` |
| `N8N_INTERNAL_WEBHOOK_SECRET` | Shared 32+ byte hex secret matching `.env.local` | `openssl rand -hex 32` |
| `NODE_FUNCTION_ALLOW_BUILTIN` | Allows `crypto` module inside n8n Code nodes | `crypto` |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | Allows Code nodes to read `$env.*` secrets | `false` |

> **Security Note**: Every n8n Code node computes `x-aspread-signature: sha256=HMAC_SHA256($env.N8N_INTERNAL_WEBHOOK_SECRET, "${timestamp}.${rawBody}")` along with `x-aspread-timestamp` (5-minute replay window) and `x-idempotency-key`.

## 2. Exported Workflows (`n8n/workflows/`)

| Workflow File | Trigger | Backend Endpoint | Purpose |
|---|---|---|---|
| `SAI-01-WhatsApp-Incoming.json` | Webhook (`POST`) | `/api/internal/n8n/events` | Logs & routes relayed WhatsApp events |
| `SAI-02-Task-Create.json` | Webhook (`POST`) | `/api/internal/n8n/events` | Idempotent external task creation |
| `SAI-03-Task-Assignment.json` | Webhook (`POST`) | `/api/internal/n8n/events` | WhatsApp notification on task assignment |
| `SAI-04-Reminder-Engine.json` | Cron (`*/5 * * * *`) | `/api/internal/n8n/reminders` | Processes scheduled UTC reminders |
| `SAI-05-Progress-Tracking.json` | Cron (`0 10,12,14,16,18,20 * * 1-6` IST) | `/api/internal/n8n/progress` | Scans overdue and blocked tasks |
| `SAI-06-Daily-Report.json` | Cron (`0 19 * * 1-6` IST) | `/api/internal/n8n/daily-report` | Generates daily studio report |
| `SAI-07-Client-Enquiry.json` | Webhook (`POST`) | `/api/internal/n8n/events` | Captures website/form client leads |
| `SAI-08-Error-Handler.json` | Error Trigger | `/api/internal/n8n/events` | Logs workflow failures into `action_logs` |

## 3. Import & Activation Steps

1. In n8n, go to **Workflows -> Import from File** and import `SAI-08-Error-Handler.json` first, then `SAI-01` through `SAI-07`.
2. Ensure `SAI-08-Error-Handler` is selected as the Error Workflow in `SAI-01`..`SAI-07` workflow settings.
3. Set the three environment variables above in n8n.
4. Test `SAI-04`, `SAI-05`, or `SAI-06` manually inside n8n and verify execution logs appear in ASpread AI under **Automations**.
5. Workflows can be paused or re-enabled at any time from the **Automations** page inside ASpread AI (`automation_configs.is_enabled`).
