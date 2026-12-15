export type MemberRole = "owner" | "admin" | "manager" | "member";

export type ProjectStatus =
  | "planning"
  | "active"
  | "on_hold"
  | "completed"
  | "cancelled";

export type MilestoneStatus = "pending" | "in_progress" | "completed";

export type TaskStatus =
  | "todo"
  | "in_progress"
  | "in_review"
  | "blocked"
  | "done";

export type TaskPriority = "low" | "medium" | "high" | "urgent";

export type LeadStatus =
  | "new"
  | "contacted"
  | "qualified"
  | "proposal_pending"
  | "won"
  | "lost";

export type LeadSource = "website" | "whatsapp" | "referral" | "manual";

export type ApprovalActionType =
  | "quotation"
  | "discount"
  | "financial_commitment"
  | "marketing_campaign"
  | "permanent_deletion"
  | "permission_change";

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";

export type ReminderStatus = "scheduled" | "sent" | "failed" | "cancelled";

export type NotificationChannel = "whatsapp" | "in_app";

export type NotificationStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "simulated_mock";

export type AutomationRunStatus = "running" | "success" | "failed" | "skipped";

export type AIToolName =
  | "create_task"
  | "assign_task"
  | "update_task"
  | "get_tasks"
  | "get_project"
  | "create_project"
  | "update_project_status"
  | "get_team_status"
  | "schedule_reminder"
  | "create_lead"
  | "get_leads"
  | "send_whatsapp"
  | "generate_report"
  | "request_approval"
  | "search_knowledge";

export type PermissionKey =
  | "projects:read"
  | "projects:write"
  | "tasks:read"
  | "tasks:write"
  | "tasks:assign"
  | "team:read"
  | "team:manage"
  | "roles:manage"
  | "clients:read"
  | "clients:write"
  | "whatsapp:send"
  | "reminders:schedule"
  | "reports:generate"
  | "automations:manage"
  | "settings:manage"
  | "approvals:decide"
  | "ai:chat";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  job_title: string | null;
  phone_e164: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Membership {
  id: string;
  organization_id: string;
  user_id: string;
  role: MemberRole;
  is_active: boolean;
  joined_at: string;
  created_at: string;
  updated_at: string;
}

export interface Invitation {
  id: string;
  organization_id: string;
  email: string;
  full_name: string;
  role: Exclude<MemberRole, "owner">;
  job_title: string | null;
  phone_e164: string | null;
  token_hash: string;
  invited_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface Project {
  id: string;
  organization_id: string;
  name: string;
  client_name: string | null;
  description: string | null;
  owner_user_id: string | null;
  status: ProjectStatus;
  start_date: string | null;
  deadline_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectMilestone {
  id: string;
  organization_id: string;
  project_id: string;
  title: string;
  description: string | null;
  status: MilestoneStatus;
  due_at: string | null;
  completed_at: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  organization_id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  primary_assignee_id: string | null;
  due_at: string | null;
  blocker_reason: string | null;
  completed_at: string | null;
  created_by: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskAssignee {
  id: string;
  organization_id: string;
  task_id: string;
  user_id: string;
  assigned_by: string | null;
  assigned_at: string;
}

export interface TaskComment {
  id: string;
  organization_id: string;
  task_id: string;
  author_user_id: string;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface ClientLead {
  id: string;
  organization_id: string;
  company_name: string;
  contact_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  requirements: string;
  source: LeadSource;
  status: LeadStatus;
  assigned_user_id: string | null;
  next_follow_up_at: string | null;
  estimated_value_inr: number | null;
  created_by: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface WhatsAppContact {
  id: string;
  organization_id: string;
  user_id: string | null;
  phone_e164: string;
  wa_id: string | null;
  display_name: string;
  is_verified: boolean;
  verified_at: string | null;
  opted_in: boolean;
  last_inbound_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Conversation {
  id: string;
  organization_id: string;
  channel: "web" | "whatsapp";
  user_id: string | null;
  whatsapp_contact_id: string | null;
  title: string;
  last_message_at: string;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  organization_id: string;
  conversation_id: string;
  sender_type: "user" | "assistant" | "system" | "whatsapp_user";
  sender_user_id: string | null;
  body: string;
  tool_calls: Record<string, unknown>[] | null;
  tool_results: Record<string, unknown>[] | null;
  external_message_id: string | null;
  created_at: string;
}

export interface AIPermission {
  id: string;
  organization_id: string;
  role: MemberRole;
  tool_name: AIToolName;
  allowed: boolean;
  requires_owner_approval: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Approval {
  id: string;
  organization_id: string;
  action_type: ApprovalActionType;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  requested_by: string | null;
  status: ApprovalStatus;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface Reminder {
  id: string;
  organization_id: string;
  target_user_id: string;
  task_id: string | null;
  message: string;
  channel: NotificationChannel;
  scheduled_for: string;
  status: ReminderStatus;
  sent_at: string | null;
  created_by: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificationLog {
  id: string;
  organization_id: string;
  recipient_user_id: string | null;
  recipient_phone: string | null;
  channel: NotificationChannel;
  message_type: "text" | "template";
  template_name: string | null;
  body_preview: string;
  provider_message_id: string | null;
  status: NotificationStatus;
  delivery_mode: "live" | "mock";
  error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ActionLog {
  id: string;
  organization_id: string;
  actor_user_id: string | null;
  actor_channel: "web" | "ai_assistant" | "whatsapp" | "n8n" | "system";
  action_name: string;
  entity_type: string | null;
  entity_id: string | null;
  status: "success" | "failed" | "denied" | "pending_approval";
  input_summary: Record<string, unknown>;
  output_summary: Record<string, unknown>;
  error_message: string | null;
  idempotency_key: string | null;
  created_at: string;
}

export interface AutomationConfig {
  id: string;
  organization_id: string;
  workflow_code: string;
  name: string;
  description: string;
  schedule_label: string;
  trigger_type: "webhook" | "cron" | "event";
  is_enabled: boolean;
  last_run_at: string | null;
  last_status: AutomationRunStatus | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AutomationRun {
  id: string;
  organization_id: string;
  workflow_code: string;
  trigger_source: string;
  status: AutomationRunStatus;
  idempotency_key: string | null;
  summary: Record<string, unknown>;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
  created_at: string;
}

export interface BusinessSettings {
  id: string;
  organization_id: string;
  ai_provider: "mock" | "openai" | "anthropic" | "gemini" | "nvidia";
  ai_model: string;
  whatsapp_enabled: boolean;
  whatsapp_phone_number_id: string | null;
  whatsapp_business_account_id: string | null;
  whatsapp_default_template: string;
  daily_report_time_ist: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthenticatedActor {
  userId: string;
  email: string;
  fullName: string;
  jobTitle: string | null;
  organizationId: string;
  organizationName: string;
  role: MemberRole;
  isActive: boolean;
  channel: "web" | "whatsapp" | "n8n";
}
