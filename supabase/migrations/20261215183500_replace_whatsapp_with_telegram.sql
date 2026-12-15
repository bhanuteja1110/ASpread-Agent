-- Forward migration: Replace WhatsApp operational channel with Telegram Bot API
-- Preserves legacy WhatsApp table/columns and historical rows without data loss,
-- while introducing telegram_contacts, Telegram channel values, RLS policies,
-- and non-secret Telegram workspace settings.

-- 1. Telegram Contacts (verified team targets for Telegram Bot API)
create table if not exists public.telegram_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  telegram_chat_id text check (telegram_chat_id is null or telegram_chat_id ~ '^-?[0-9]{1,20}$'),
  telegram_username text check (telegram_username is null or telegram_username ~ '^[a-zA-Z0-9_]{3,32}$'),
  display_name text not null check (char_length(trim(display_name)) between 1 and 120),
  is_verified boolean not null default false,
  verified_at timestamptz,
  opted_in boolean not null default true,
  last_inbound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint telegram_contacts_identifier_check check (
    telegram_chat_id is not null or telegram_username is not null
  )
);

create index if not exists idx_telegram_contacts_org on public.telegram_contacts (organization_id);
create index if not exists idx_telegram_contacts_user on public.telegram_contacts (user_id);
create unique index if not exists uq_telegram_contacts_org_chat_id
  on public.telegram_contacts (organization_id, telegram_chat_id)
  where telegram_chat_id is not null;
create unique index if not exists uq_telegram_contacts_org_username
  on public.telegram_contacts (organization_id, lower(telegram_username))
  where telegram_username is not null;
create unique index if not exists uq_telegram_contacts_org_user
  on public.telegram_contacts (organization_id, user_id)
  where user_id is not null;
create index if not exists idx_telegram_contacts_chat_verified
  on public.telegram_contacts (telegram_chat_id)
  where is_verified = true and telegram_chat_id is not null;

drop trigger if exists trg_telegram_contacts_updated_at on public.telegram_contacts;
create trigger trg_telegram_contacts_updated_at
  before update on public.telegram_contacts
  for each row execute function private.set_updated_at();

alter table public.telegram_contacts enable row level security;

revoke all on public.telegram_contacts from public, anon;
grant select, insert, update on public.telegram_contacts to authenticated;
grant all privileges on public.telegram_contacts to service_role;

drop policy if exists "telegram_contacts_select_authorized" on public.telegram_contacts;
create policy "telegram_contacts_select_authorized"
  on public.telegram_contacts for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin', 'manager']))
    or (
      (select private.is_org_member(organization_id))
      and user_id = (select auth.uid())
    )
  );

drop policy if exists "telegram_contacts_insert_admin" on public.telegram_contacts;
create policy "telegram_contacts_insert_admin"
  on public.telegram_contacts for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin'])));

drop policy if exists "telegram_contacts_update_admin" on public.telegram_contacts;
create policy "telegram_contacts_update_admin"
  on public.telegram_contacts for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin'])));

-- 2. Conversations: link telegram_contact_id & allow 'telegram' channel
alter table public.conversations
  add column if not exists telegram_contact_id uuid references public.telegram_contacts(id) on delete set null;

create index if not exists idx_conversations_tg_contact
  on public.conversations (telegram_contact_id);

-- 3. Notification Logs: store recipient_telegram_chat_id
alter table public.notification_logs
  add column if not exists recipient_telegram_chat_id text;

-- 4. Business Settings: non-secret Telegram workspace preferences
alter table public.business_settings
  add column if not exists telegram_enabled boolean not null default false,
  add column if not exists telegram_bot_username text;

-- 5. Update CHECK constraints to support 'telegram' while keeping legacy 'whatsapp' rows valid
do $$
declare
  rec record;
begin
  -- client_leads.source
  for rec in
    select conname
    from pg_constraint
    where conrelid = 'public.client_leads'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%whatsapp%'
  loop
    execute format('alter table public.client_leads drop constraint %I', rec.conname);
  end loop;
  alter table public.client_leads
    add constraint client_leads_source_check
    check (source in ('website', 'telegram', 'whatsapp', 'referral', 'manual'));

  -- conversations.channel
  for rec in
    select conname
    from pg_constraint
    where conrelid = 'public.conversations'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%whatsapp%'
  loop
    execute format('alter table public.conversations drop constraint %I', rec.conname);
  end loop;
  alter table public.conversations
    add constraint conversations_channel_check
    check (channel in ('web', 'telegram', 'whatsapp'));

  -- messages.sender_type
  for rec in
    select conname
    from pg_constraint
    where conrelid = 'public.messages'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%whatsapp_user%'
  loop
    execute format('alter table public.messages drop constraint %I', rec.conname);
  end loop;
  alter table public.messages
    add constraint messages_sender_type_check
    check (sender_type in ('user', 'assistant', 'system', 'telegram_user', 'whatsapp_user'));

  -- reminders.channel
  for rec in
    select conname
    from pg_constraint
    where conrelid = 'public.reminders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%whatsapp%'
  loop
    execute format('alter table public.reminders drop constraint %I', rec.conname);
  end loop;
  alter table public.reminders alter column channel set default 'telegram';
  alter table public.reminders
    add constraint reminders_channel_check
    check (channel in ('telegram', 'whatsapp', 'in_app'));

  -- notification_logs.channel
  for rec in
    select conname
    from pg_constraint
    where conrelid = 'public.notification_logs'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%whatsapp%'
  loop
    execute format('alter table public.notification_logs drop constraint %I', rec.conname);
  end loop;
  alter table public.notification_logs
    add constraint notification_logs_channel_check
    check (channel in ('telegram', 'whatsapp', 'in_app'));

  -- action_logs.actor_channel
  for rec in
    select conname
    from pg_constraint
    where conrelid = 'public.action_logs'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%whatsapp%'
  loop
    execute format('alter table public.action_logs drop constraint %I', rec.conname);
  end loop;
  alter table public.action_logs
    add constraint action_logs_actor_channel_check
    check (actor_channel in ('web', 'ai_assistant', 'telegram', 'whatsapp', 'n8n', 'system'));
end $$;

-- 6. Migrate existing AI tool permission overrides from send_whatsapp -> send_telegram
update public.ai_permissions p
set tool_name = 'send_telegram'
where p.tool_name = 'send_whatsapp'
  and not exists (
    select 1
    from public.ai_permissions existing
    where existing.organization_id = p.organization_id
      and existing.role = p.role
      and existing.tool_name = 'send_telegram'
  );

-- 7. Update legacy n8n workflow metadata rows from WhatsApp -> Telegram
update public.automation_configs
set workflow_code = 'SAI-01-Telegram-Incoming',
    name = 'Telegram Incoming Router',
    description = 'Routes verified employee Telegram bot messages into ASpread AI and returns text replies.'
where workflow_code = 'SAI-01-WhatsApp-Incoming'
  and not exists (
    select 1
    from public.automation_configs c2
    where c2.organization_id = automation_configs.organization_id
      and c2.workflow_code = 'SAI-01-Telegram-Incoming'
  );

update public.automation_configs
set description = 'Dispatches verified Telegram assignment alerts when tasks are assigned or reassigned.'
where workflow_code = 'SAI-03-Task-Assignment';

update public.automation_configs
set description = 'Polls due UTC reminders every 5 minutes and sends Telegram or in app notifications.'
where workflow_code = 'SAI-04-Reminder-Engine';
