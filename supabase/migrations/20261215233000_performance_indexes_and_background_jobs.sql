-- ============================================================================
-- Migration: Performance Composite Indexes + Background Jobs Execution Table
-- Preserves existing RLS boundaries & org-level isolation cleanly.
-- ============================================================================

-- 1. Composite indexes matching real observed query patterns
create index if not exists idx_conversations_org_user_last
  on public.conversations (organization_id, user_id, last_message_at desc);

create index if not exists idx_messages_org_conv_created_desc
  on public.messages (organization_id, conversation_id, created_at desc);

create index if not exists idx_action_logs_org_actor_created
  on public.action_logs (organization_id, actor_user_id, created_at desc);

create index if not exists idx_notification_logs_org_recipient_created
  on public.notification_logs (organization_id, recipient_user_id, created_at desc);

create index if not exists idx_automation_runs_org_status_created
  on public.automation_runs (organization_id, status, created_at desc);

-- 2. Background Jobs table for non-blocking long operations & auditability
create table if not exists public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  requested_by uuid references public.profiles(id) on delete set null,
  job_type text not null,
  status text not null check (status in ('queued', 'running', 'completed', 'failed')),
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  idempotency_key text,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  payload jsonb not null default '{}'::jsonb,
  result_summary jsonb,
  error_message text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_background_jobs_org_status_created
  on public.background_jobs (organization_id, status, created_at desc);

create unique index if not exists uq_background_jobs_org_idempotency
  on public.background_jobs (organization_id, idempotency_key)
  where idempotency_key is not null;

create trigger trg_background_jobs_updated_at
  before update on public.background_jobs
  for each row execute function private.set_updated_at();

alter table public.background_jobs enable row level security;

revoke all on public.background_jobs from public, anon;
grant select on public.background_jobs to authenticated;

create policy "background_jobs_select_authorized"
  on public.background_jobs for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin', 'manager']))
    or (
      (select private.is_org_member(organization_id))
      and requested_by = (select auth.uid())
    )
  );
