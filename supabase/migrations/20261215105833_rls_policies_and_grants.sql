-- ASpread AI — Row Level Security Policies, Private Helpers, and Explicit Role Grants

-- =============================================================================
-- 1. Private Security Definer Helpers (not exposed via PostgREST)
-- =============================================================================

create or replace function private.is_org_member(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = target_org_id
      and m.user_id = (select auth.uid())
      and m.is_active = true
  );
$$;

create or replace function private.has_org_role(target_org_id uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.organization_id = target_org_id
      and m.user_id = (select auth.uid())
      and m.is_active = true
      and m.role = any(allowed_roles)
  );
$$;

create or replace function private.shares_org_with_user(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships self_m
    join public.memberships other_m
      on other_m.organization_id = self_m.organization_id
    where self_m.user_id = (select auth.uid())
      and self_m.is_active = true
      and other_m.user_id = target_user_id
  );
$$;

create or replace function private.can_access_task(target_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tasks t
    join public.memberships m
      on m.organization_id = t.organization_id
     and m.user_id = (select auth.uid())
     and m.is_active = true
    where t.id = target_task_id
      and (
        m.role in ('owner', 'admin', 'manager')
        or t.primary_assignee_id = (select auth.uid())
        or t.created_by = (select auth.uid())
        or exists (
          select 1
          from public.task_assignees ta
          where ta.task_id = t.id
            and ta.user_id = (select auth.uid())
        )
      )
  );
$$;

revoke execute on function private.is_org_member(uuid) from public, anon;
revoke execute on function private.has_org_role(uuid, text[]) from public, anon;
revoke execute on function private.shares_org_with_user(uuid) from public, anon;
revoke execute on function private.can_access_task(uuid) from public, anon;

grant execute on function private.is_org_member(uuid) to authenticated, service_role;
grant execute on function private.has_org_role(uuid, text[]) to authenticated, service_role;
grant execute on function private.shares_org_with_user(uuid) to authenticated, service_role;
grant execute on function private.can_access_task(uuid) to authenticated, service_role;

-- =============================================================================
-- 2. Enable RLS & Explicit Least-Privilege Grants on All Exposed Tables
-- =============================================================================

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.projects enable row level security;
alter table public.project_milestones enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_comments enable row level security;
alter table public.client_leads enable row level security;
alter table public.whatsapp_contacts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.ai_permissions enable row level security;
alter table public.approvals enable row level security;
alter table public.reminders enable row level security;
alter table public.notification_logs enable row level security;
alter table public.action_logs enable row level security;
alter table public.automation_configs enable row level security;
alter table public.automation_runs enable row level security;
alter table public.business_settings enable row level security;
alter table public.idempotency_keys enable row level security;
alter table public.operational_reports enable row level security;

-- Revoke all default privileges from public and anon
revoke all on all tables in schema public from public, anon;
grant usage on schema public to authenticated, service_role;

-- Explicit minimal grants for authenticated role (service_role retains admin privileges)
grant select, update on public.organizations to authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.memberships to authenticated;
grant select, insert, update on public.invitations to authenticated;
grant select, insert, update on public.projects to authenticated;
grant select, insert, update on public.project_milestones to authenticated;
grant select, insert, update on public.tasks to authenticated;
grant select, insert, delete on public.task_assignees to authenticated;
grant select, insert on public.task_comments to authenticated;
grant select, insert, update on public.client_leads to authenticated;
grant select, insert, update on public.whatsapp_contacts to authenticated;
grant select, insert, update on public.conversations to authenticated;
grant select, insert on public.messages to authenticated;
grant select, insert, update on public.ai_permissions to authenticated;
grant select, insert, update on public.approvals to authenticated;
grant select, insert, update on public.reminders to authenticated;
grant select on public.notification_logs to authenticated;
grant select on public.action_logs to authenticated;
grant select, update on public.automation_configs to authenticated;
grant select on public.automation_runs to authenticated;
grant select, update on public.business_settings to authenticated;
grant select on public.operational_reports to authenticated;

-- idempotency_keys is strictly server-side only (service_role)
revoke all on public.idempotency_keys from authenticated;

grant all privileges on all tables in schema public to service_role;

-- =============================================================================
-- 3. RLS Policies
-- =============================================================================

-- organizations
create policy "organizations_select_member"
  on public.organizations for select
  to authenticated
  using ((select private.is_org_member(id)));

create policy "organizations_update_owner"
  on public.organizations for update
  to authenticated
  using ((select private.has_org_role(id, array['owner'])))
  with check ((select private.has_org_role(id, array['owner'])));

-- profiles
create policy "profiles_select_same_org_or_self"
  on public.profiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or (select private.shares_org_with_user(id))
  );

create policy "profiles_update_self"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- memberships (only owner can change roles or active status)
create policy "memberships_select_org"
  on public.memberships for select
  to authenticated
  using ((select private.is_org_member(organization_id)));

create policy "memberships_update_owner_only"
  on public.memberships for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner'])))
  with check ((select private.has_org_role(organization_id, array['owner'])));

-- invitations
create policy "invitations_select_admin"
  on public.invitations for select
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin'])));

create policy "invitations_insert_admin"
  on public.invitations for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin'])));

create policy "invitations_update_admin"
  on public.invitations for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin'])));

-- projects
create policy "projects_select_member"
  on public.projects for select
  to authenticated
  using ((select private.is_org_member(organization_id)));

create policy "projects_insert_manager_up"
  on public.projects for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

create policy "projects_update_manager_up"
  on public.projects for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

-- project_milestones
create policy "milestones_select_member"
  on public.project_milestones for select
  to authenticated
  using ((select private.is_org_member(organization_id)));

create policy "milestones_insert_manager_up"
  on public.project_milestones for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

create policy "milestones_update_manager_up"
  on public.project_milestones for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

-- tasks (members only see/update assigned or self-created tasks; managers+ see all org tasks)
create policy "tasks_select_authorized"
  on public.tasks for select
  to authenticated
  using ((select private.can_access_task(id)));

create policy "tasks_insert_manager_up"
  on public.tasks for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

create policy "tasks_update_authorized"
  on public.tasks for update
  to authenticated
  using ((select private.can_access_task(id)))
  with check (
    (select private.has_org_role(organization_id, array['owner', 'admin', 'manager']))
    or (
      (select private.is_org_member(organization_id))
      and primary_assignee_id = (select auth.uid())
    )
  );

-- task_assignees
create policy "task_assignees_select_authorized"
  on public.task_assignees for select
  to authenticated
  using ((select private.can_access_task(task_id)));

create policy "task_assignees_insert_manager_up"
  on public.task_assignees for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

create policy "task_assignees_delete_manager_up"
  on public.task_assignees for delete
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

-- task_comments
create policy "task_comments_select_authorized"
  on public.task_comments for select
  to authenticated
  using ((select private.can_access_task(task_id)));

create policy "task_comments_insert_authorized"
  on public.task_comments for insert
  to authenticated
  with check (
    author_user_id = (select auth.uid())
    and (select private.can_access_task(task_id))
  );

-- client_leads
create policy "client_leads_select_authorized"
  on public.client_leads for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin', 'manager']))
    or (
      (select private.is_org_member(organization_id))
      and assigned_user_id = (select auth.uid())
    )
  );

create policy "client_leads_insert_manager_up"
  on public.client_leads for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

create policy "client_leads_update_manager_up"
  on public.client_leads for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

-- whatsapp_contacts
create policy "whatsapp_contacts_select_authorized"
  on public.whatsapp_contacts for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin', 'manager']))
    or (
      (select private.is_org_member(organization_id))
      and user_id = (select auth.uid())
    )
  );

create policy "whatsapp_contacts_insert_admin"
  on public.whatsapp_contacts for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin'])));

create policy "whatsapp_contacts_update_admin"
  on public.whatsapp_contacts for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin'])));

-- conversations
create policy "conversations_select_authorized"
  on public.conversations for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin']))
    or (
      (select private.is_org_member(organization_id))
      and user_id = (select auth.uid())
    )
  );

create policy "conversations_insert_own"
  on public.conversations for insert
  to authenticated
  with check (
    (select private.is_org_member(organization_id))
    and user_id = (select auth.uid())
  );

create policy "conversations_update_own"
  on public.conversations for update
  to authenticated
  using (
    (select private.is_org_member(organization_id))
    and user_id = (select auth.uid())
  )
  with check (
    (select private.is_org_member(organization_id))
    and user_id = (select auth.uid())
  );

-- messages
create policy "messages_select_conversation_member"
  on public.messages for select
  to authenticated
  using (
    exists (
      select 1
      from public.conversations c
      where c.id = messages.conversation_id
        and c.organization_id = messages.organization_id
        and (
          (select private.has_org_role(c.organization_id, array['owner', 'admin']))
          or c.user_id = (select auth.uid())
        )
    )
  );

create policy "messages_insert_own_conversation"
  on public.messages for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.conversations c
      where c.id = messages.conversation_id
        and c.organization_id = messages.organization_id
        and c.user_id = (select auth.uid())
    )
  );

-- ai_permissions (owner-only modifications)
create policy "ai_permissions_select_member"
  on public.ai_permissions for select
  to authenticated
  using ((select private.is_org_member(organization_id)));

create policy "ai_permissions_insert_owner"
  on public.ai_permissions for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner'])));

create policy "ai_permissions_update_owner"
  on public.ai_permissions for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner'])))
  with check ((select private.has_org_role(organization_id, array['owner'])));

-- approvals
create policy "approvals_select_authorized"
  on public.approvals for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin']))
    or (
      (select private.is_org_member(organization_id))
      and requested_by = (select auth.uid())
    )
  );

create policy "approvals_insert_member"
  on public.approvals for insert
  to authenticated
  with check (
    (select private.is_org_member(organization_id))
    and requested_by = (select auth.uid())
    and status = 'pending'
  );

create policy "approvals_update_owner_only"
  on public.approvals for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner'])))
  with check ((select private.has_org_role(organization_id, array['owner'])));

-- reminders
create policy "reminders_select_authorized"
  on public.reminders for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin', 'manager']))
    or (
      (select private.is_org_member(organization_id))
      and target_user_id = (select auth.uid())
    )
  );

create policy "reminders_insert_manager_up"
  on public.reminders for insert
  to authenticated
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

create policy "reminders_update_manager_up"
  on public.reminders for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

-- notification_logs
create policy "notification_logs_select_authorized"
  on public.notification_logs for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin', 'manager']))
    or (
      (select private.is_org_member(organization_id))
      and recipient_user_id = (select auth.uid())
    )
  );

-- action_logs
create policy "action_logs_select_authorized"
  on public.action_logs for select
  to authenticated
  using (
    (select private.has_org_role(organization_id, array['owner', 'admin', 'manager']))
    or (
      (select private.is_org_member(organization_id))
      and actor_user_id = (select auth.uid())
    )
  );

-- automation_configs
create policy "automation_configs_select_member"
  on public.automation_configs for select
  to authenticated
  using ((select private.is_org_member(organization_id)));

create policy "automation_configs_update_admin"
  on public.automation_configs for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin'])));

-- automation_runs
create policy "automation_runs_select_manager_up"
  on public.automation_runs for select
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));

-- business_settings
create policy "business_settings_select_member"
  on public.business_settings for select
  to authenticated
  using ((select private.is_org_member(organization_id)));

create policy "business_settings_update_admin"
  on public.business_settings for update
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin'])))
  with check ((select private.has_org_role(organization_id, array['owner', 'admin'])));

-- operational_reports
create policy "operational_reports_select_manager_up"
  on public.operational_reports for select
  to authenticated
  using ((select private.has_org_role(organization_id, array['owner', 'admin', 'manager'])));
