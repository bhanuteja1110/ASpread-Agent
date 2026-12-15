# ASpread AI — Integration Health State System

ASpread AI reports configuration and live connectivity across 7 explicit states in [health.ts](file:///d:/Aspread%20Agent/src/lib/integrations/health.ts), surfaced via `GET/POST /api/integrations/health` and the **Settings -> Integration Health** panel.

## Health State Definitions

| State | Meaning |
|---|---|
| `CONFIGURED` | Required environment variables exist and pass static format validation. |
| `MISSING` | One or more required environment variables are absent or still placeholders. |
| `INVALID` | Provided credential or URL format is malformed (for example, a publishable key placed in `SUPABASE_SECRET_KEY` or an API returning HTTP `401`). |
| `UNVERIFIED` | Credentials are configured statically, but no live provider response has confirmed connectivity yet. |
| `HEALTHY` | Live safe probe against the provider API succeeded. |
| `DEGRADED` | Core service is partially operational (for example, Auth works while `SUPABASE_SECRET_KEY` or DB migrations are incomplete, or AI runs in mock fallback). |
| `FAILED` | Live probe failed with a network error, HTTP 5xx, or rejected authorization. |

## Running Live Health Probes

- **Dashboard UI**: Open **Settings -> Integration Health** and click **Run Live Check**.
- **API**: Authenticated studio admins/owners call `POST /api/integrations/health` (secrets are never returned in responses).
