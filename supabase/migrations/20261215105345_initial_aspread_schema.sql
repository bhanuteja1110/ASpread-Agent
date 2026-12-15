-- ASpread AI — Initial Operational Database Schema
-- All timestamps are stored as UTC (timestamptz) and formatted in Asia/Kolkata at presentation boundaries.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

revoke execute on function private.set_updated_at() from public, anon;
grant execute on function private.set_updated_at() to authenticated, service_role;

-- 1. Organizations
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_organizations_updated_at
  before update on public.organizations
  for each row execute function private.set_updated_at();

-- 2. Profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  job_title text,
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- 3. Memberships
create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'manager', 'member')),
  is_active boolean not null default true,
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint memberships_org_user_unique unique (organization_id, user_id)
);

create index if not exists idx_memberships_org_id on public.memberships (organization_id);
create index if not exists idx_memberships_user_id on public.memberships (user_id);
create index if not exists idx_memberships_active_lookup
  on public.memberships (user_id, organization_id, role)
  where is_active = true;

create trigger trg_memberships_updated_at
  before update on public.memberships
  for each row execute function private.set_updated_at();

-- 4. Invitations (invitation-only employee onboarding)
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  role text not null check (role in ('admin', 'manager', 'member')),
  job_title text,
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  token_hash text not null unique,
  invited_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_invitations_org_id on public.invitations (organization_id);
create index if not exists idx_invitations_invited_by on public.invitations (invited_by);
create index if not exists idx_invitations_pending
  on public.invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;

-- 5. Projects
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 160),
  client_name text,
  description text,
  owner_user_id uuid references public.profiles(id) on delete set null,
  status text not null default 'planning' check (status in ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  start_date timestamptz,
  deadline_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_projects_org_status_deadline on public.projects (organization_id, status, deadline_at);
create index if not exists idx_projects_owner_user on public.projects (owner_user_id);
create index if not exists idx_projects_created_by on public.projects (created_by);

create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function private.set_updated_at();

-- 6. Project Milestones
create table if not exists public.project_milestones (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 160),
  description text,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  due_at timestamptz,
  completed_at timestamptz,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_milestones_org_id on public.project_milestones (organization_id);
create index if not exists idx_milestones_project_order on public.project_milestones (project_id, sort_order);

create trigger trg_project_milestones_updated_at
  before update on public.project_milestones
  for each row execute function private.set_updated_at();

-- 7. Tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null check (char_length(trim(title)) between 2 and 200),
  description text,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'in_review', 'blocked', 'done')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  primary_assignee_id uuid references public.profiles(id) on delete set null,
  due_at timestamptz,
  blocker_reason text,
  completed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tasks_org_status_due on public.tasks (organization_id, status, due_at);
create index if not exists idx_tasks_org_assignee_status on public.tasks (organization_id, primary_assignee_id, status);
create index if not exists idx_tasks_project_id on public.tasks (project_id);
create index if not exists idx_tasks_created_by on public.tasks (created_by);
create unique index if not exists uq_tasks_org_idempotency
  on public.tasks (organization_id, idempotency_key)
  where idempotency_key is not null;

create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function private.set_updated_at();

-- 8. Task Assignees (multi-assignee support)
create table if not exists public.task_assignees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  constraint task_assignees_task_user_unique unique (task_id, user_id)
);

create index if not exists idx_task_assignees_org_id on public.task_assignees (organization_id);
create index if not exists idx_task_assignees_user_id on public.task_assignees (user_id);
create index if not exists idx_task_assignees_assigned_by on public.task_assignees (assigned_by);

-- 9. Task Comments
create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_task_comments_org_id on public.task_comments (organization_id);
create index if not exists idx_task_comments_task_created on public.task_comments (task_id, created_at asc);
create index if not exists idx_task_comments_author on public.task_comments (author_user_id);

create trigger trg_task_comments_updated_at
  before update on public.task_comments
  for each row execute function private.set_updated_at();

-- 10. Client Leads
create table if not exists public.client_leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  company_name text not null check (char_length(trim(company_name)) between 2 and 160),
  contact_name text not null check (char_length(trim(contact_name)) between 2 and 120),
  contact_email text,
  contact_phone text check (contact_phone is null or contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  requirements text not null check (char_length(trim(requirements)) between 4 and 4000),
  source text not null default 'manual' check (source in ('website', 'whatsapp', 'referral', 'manual')),
  status text not null default 'new' check (status in ('new', 'contacted', 'qualified', 'proposal_pending', 'won', 'lost')),
  assigned_user_id uuid references public.profiles(id) on delete set null,
  next_follow_up_at timestamptz,
  estimated_value_inr numeric(14, 2) check (estimated_value_inr is null or estimated_value_inr >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_client_leads_org_status on public.client_leads (organization_id, status, next_follow_up_at);
create index if not exists idx_client_leads_assigned on public.client_leads (assigned_user_id);
create index if not exists idx_client_leads_created_by on public.client_leads (created_by);
create unique index if not exists uq_client_leads_org_idempotency
  on public.client_leads (organization_id, idempotency_key)
  where idempotency_key is not null;

create trigger trg_client_leads_updated_at
  before update on public.client_leads
  for each row execute function private.set_updated_at();

-- 11. WhatsApp Contacts
create table if not exists public.whatsapp_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  wa_id text,
  display_name text not null check (char_length(trim(display_name)) between 1 and 120),
  is_verified boolean not null default false,
  verified_at timestamptz,
  opted_in boolean not null default true,
  last_inbound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint whatsapp_contacts_org_phone_unique unique (organization_id, phone_e164)
);

create index if not exists idx_whatsapp_contacts_user on public.whatsapp_contacts (user_id);
create index if not exists idx_whatsapp_contacts_phone_verified
  on public.whatsapp_contacts (phone_e164)
  where is_verified = true;

create trigger trg_whatsapp_contacts_updated_at
  before update on public.whatsapp_contacts
  for each row execute function private.set_updated_at();

-- 12. Conversations (text chat & WhatsApp 1:1 threads)
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  channel text not null check (channel in ('web', 'whatsapp')),
  user_id uuid references public.profiles(id) on delete set null,
  whatsapp_contact_id uuid references public.whatsapp_contacts(id) on delete set null,
  title text not null default 'ASpread AI Session',
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_conversations_org_last on public.conversations (organization_id, last_message_at desc);
create index if not exists idx_conversations_user on public.conversations (user_id);
create index if not exists idx_conversations_wa_contact on public.conversations (whatsapp_contact_id);

create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function private.set_updated_at();

-- 13. Messages (text-only messages & structured tool call metadata)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_type text not null check (sender_type in ('user', 'assistant', 'system', 'whatsapp_user')),
  sender_user_id uuid references public.profiles(id) on delete set null,
  body text not null,
  tool_calls jsonb,
  tool_results jsonb,
  external_message_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_org_id on public.messages (organization_id);
create index if not exists idx_messages_conversation_created on public.messages (conversation_id, created_at asc);
create index if not exists idx_messages_sender_user on public.messages (sender_user_id);
create unique index if not exists uq_messages_org_external_id
  on public.messages (organization_id, external_message_id)
  where external_message_id is not null;

-- 14. AI Permissions
create table if not exists public.ai_permissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'manager', 'member')),
  tool_name text not null,
  allowed boolean not null default false,
  requires_owner_approval boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_permissions_org_role_tool_unique unique (organization_id, role, tool_name)
);

create index if not exists idx_ai_permissions_updated_by on public.ai_permissions (updated_by);

create trigger trg_ai_permissions_updated_at
  before update on public.ai_permissions
  for each row execute function private.set_updated_at();

-- 15. Approvals (owner authorization gate)
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  action_type text not null check (action_type in (
    'quotation',
    'discount',
    'financial_commitment',
    'marketing_campaign',
    'permanent_deletion',
    'permission_change'
  )),
  title text not null check (char_length(trim(title)) between 2 and 200),
  description text not null,
  payload jsonb not null default '{}'::jsonb,
  requested_by uuid references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'expired')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_approvals_org_status on public.approvals (organization_id, status, created_at desc);
create index if not exists idx_approvals_requested_by on public.approvals (requested_by);
create index if not exists idx_approvals_decided_by on public.approvals (decided_by);
create unique index if not exists uq_approvals_org_idempotency
  on public.approvals (organization_id, idempotency_key)
  where idempotency_key is not null;

create trigger trg_approvals_updated_at
  before update on public.approvals
  for each row execute function private.set_updated_at();

-- 16. Reminders
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  message text not null check (char_length(trim(message)) between 1 and 1000),
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'in_app')),
  scheduled_for timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'failed', 'cancelled')),
  sent_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_reminders_org_target on public.reminders (organization_id, target_user_id);
create index if not exists idx_reminders_task on public.reminders (task_id);
create index if not exists idx_reminders_created_by on public.reminders (created_by);
create index if not exists idx_reminders_due_scheduled
  on public.reminders (scheduled_for)
  where status = 'scheduled';
create unique index if not exists uq_reminders_org_idempotency
  on public.reminders (organization_id, idempotency_key)
  where idempotency_key is not null;

create trigger trg_reminders_updated_at
  before update on public.reminders
  for each row execute function private.set_updated_at();

-- 17. Notification Logs
create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  recipient_user_id uuid references public.profiles(id) on delete set null,
  recipient_phone text,
  channel text not null check (channel in ('whatsapp', 'in_app')),
  message_type text not null default 'text' check (message_type in ('text', 'template')),
  template_name text,
  body_preview text not null,
  provider_message_id text,
  status text not null check (status in ('queued', 'sent', 'delivered', 'read', 'failed', 'simulated_mock')),
  delivery_mode text not null default 'mock' check (delivery_mode in ('live', 'mock')),
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_notification_logs_org_created on public.notification_logs (organization_id, created_at desc);
create index if not exists idx_notification_logs_recipient on public.notification_logs (recipient_user_id);
create index if not exists idx_notification_logs_provider_msg on public.notification_logs (provider_message_id) where provider_message_id is not null;

create trigger trg_notification_logs_updated_at
  before update on public.notification_logs
  for each row execute function private.set_updated_at();

-- 18. Action Logs (append-only audit ledger)
create table if not exists public.action_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_channel text not null check (actor_channel in ('web', 'ai_assistant', 'whatsapp', 'n8n', 'system')),
  action_name text not null,
  entity_type text,
  entity_id text,
  status text not null check (status in ('success', 'failed', 'denied', 'pending_approval')),
  input_summary jsonb not null default '{}'::jsonb,
  output_summary jsonb not null default '{}'::jsonb,
  error_message text,
  idempotency_key text,
  created_at timestamptz not null default now()
);

create index if not exists idx_action_logs_org_created on public.action_logs (organization_id, created_at desc);
create index if not exists idx_action_logs_actor on public.action_logs (actor_user_id);
create index if not exists idx_action_logs_action_status on public.action_logs (organization_id, action_name, status);

-- 19. Automation Configs (SAI-01 .. SAI-08 controls)
create table if not exists public.automation_configs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  workflow_code text not null,
  name text not null,
  description text not null,
  schedule_label text not null,
  trigger_type text not null check (trigger_type in ('webhook', 'cron', 'event')),
  is_enabled boolean not null default true,
  last_run_at timestamptz,
  last_status text check (last_status is null or last_status in ('running', 'success', 'failed', 'skipped')),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint automation_configs_org_code_unique unique (organization_id, workflow_code)
);

create index if not exists idx_automation_configs_updated_by on public.automation_configs (updated_by);

create trigger trg_automation_configs_updated_at
  before update on public.automation_configs
  for each row execute function private.set_updated_at();

-- 20. Automation Runs
create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  workflow_code text not null,
  trigger_source text not null,
  status text not null check (status in ('running', 'success', 'failed', 'skipped')),
  idempotency_key text,
  summary jsonb not null default '{}'::jsonb,
  error_message text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_automation_runs_org_code_created
  on public.automation_runs (organization_id, workflow_code, created_at desc);
create unique index if not exists uq_automation_runs_org_code_idem
  on public.automation_runs (organization_id, workflow_code, idempotency_key)
  where idempotency_key is not null;

-- 21. Business Settings (non-secret workspace preferences; API secrets live server-side)
create table if not exists public.business_settings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  ai_provider text not null default 'mock' check (ai_provider in ('mock', 'openai', 'anthropic', 'gemini')),
  ai_model text not null default 'deterministic-mock-v1',
  whatsapp_enabled boolean not null default false,
  whatsapp_phone_number_id text,
  whatsapp_business_account_id text,
  whatsapp_default_template text not null default 'aspread_task_notification',
  daily_report_time_ist text not null default '19:00' check (daily_report_time_ist ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_business_settings_updated_by on public.business_settings (updated_by);

create trigger trg_business_settings_updated_at
  before update on public.business_settings
  for each row execute function private.set_updated_at();

-- 22. Idempotency Keys (webhook & replay guard)
create table if not exists public.idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  scope text not null,
  idempotency_key text not null,
  request_hash text,
  response_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  constraint idempotency_keys_scope_key_unique unique (scope, idempotency_key)
);

create index if not exists idx_idempotency_keys_org on public.idempotency_keys (organization_id);
create index if not exists idx_idempotency_keys_expires on public.idempotency_keys (expires_at);

-- 23. Operational Reports
create table if not exists public.operational_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  report_type text not null check (report_type in ('daily', 'weekly', 'custom')),
  period_start_utc timestamptz not null,
  period_end_utc timestamptz not null,
  summary_markdown text not null,
  metrics jsonb not null default '{}'::jsonb,
  generated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_operational_reports_org_created
  on public.operational_reports (organization_id, created_at desc);
create index if not exists idx_operational_reports_generated_by
  on public.operational_reports (generated_by);
