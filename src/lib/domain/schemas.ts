import { z } from "zod";

export const memberRoleSchema = z.enum(["owner", "admin", "manager", "member"]);
export const inviteRoleSchema = z.enum(["admin", "manager", "member"]);

export const projectStatusSchema = z.enum([
  "planning",
  "active",
  "on_hold",
  "completed",
  "cancelled",
]);

export const milestoneStatusSchema = z.enum([
  "pending",
  "in_progress",
  "completed",
]);

export const taskStatusSchema = z.enum([
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
]);

export const taskPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);

export const leadStatusSchema = z.enum([
  "new",
  "contacted",
  "qualified",
  "proposal_pending",
  "won",
  "lost",
]);

export const leadSourceSchema = z.enum([
  "website",
  "telegram",
  "referral",
  "manual",
]);

export const telegramChatIdSchema = z
  .string()
  .trim()
  .regex(/^-?\d{1,20}$/, "Telegram Chat ID must be numeric (e.g. 123456789)");

export const telegramUsernameSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@/, ""))
  .pipe(
    z
      .string()
      .regex(
        /^[a-zA-Z0-9_]{3,32}$/,
        "Telegram username must be 3-32 letters, numbers, or underscores"
      )
  );

export const approvalActionTypeSchema = z.enum([
  "quotation",
  "discount",
  "financial_commitment",
  "marketing_campaign",
  "permanent_deletion",
  "permission_change",
]);

export const e164PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, "Phone number must be in E.164 format (e.g. +919876543210)");

export const uuidSchema = z.string().uuid("Must be a valid UUID");

export const bootstrapOwnerSchema = z.object({
  organizationName: z.string().trim().min(2).max(120),
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(180),
  password: z.string().min(8).max(128),
  phoneE164: e164PhoneSchema.optional().or(z.literal("")),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().email().max(180),
  fullName: z.string().trim().min(2).max(100),
  role: inviteRoleSchema,
  jobTitle: z.string().trim().max(100).optional().nullable(),
  phoneE164: e164PhoneSchema.optional().nullable(),
});

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(16).max(256),
  fullName: z.string().trim().min(2).max(100),
  password: z.string().min(8).max(128),
  phoneE164: e164PhoneSchema.optional().or(z.literal("")),
});

export const updateMemberRoleSchema = z.object({
  role: memberRoleSchema.optional(),
  isActive: z.boolean().optional(),
  jobTitle: z.string().trim().max(100).optional().nullable(),
  phoneE164: e164PhoneSchema.optional().nullable(),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(160),
  clientName: z.string().trim().max(160).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  ownerUserId: uuidSchema.optional().nullable(),
  status: projectStatusSchema.default("planning"),
  startDate: z.string().trim().optional().nullable(),
  deadlineAt: z.string().trim().optional().nullable(),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  clientName: z.string().trim().max(160).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  ownerUserId: uuidSchema.optional().nullable(),
  status: projectStatusSchema.optional(),
  startDate: z.string().trim().optional().nullable(),
  deadlineAt: z.string().trim().optional().nullable(),
});

export const createMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  status: milestoneStatusSchema.default("pending"),
  dueAt: z.string().trim().optional().nullable(),
  sortOrder: z.number().int().min(0).max(500).default(0),
});

export const updateMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  status: milestoneStatusSchema.optional(),
  dueAt: z.string().trim().optional().nullable(),
});

export const createTaskSchema = z.object({
  projectId: uuidSchema.optional().nullable(),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).optional().nullable(),
  status: taskStatusSchema.default("todo"),
  priority: taskPrioritySchema.default("medium"),
  primaryAssigneeId: uuidSchema.optional().nullable(),
  assigneeIds: z.array(uuidSchema).max(20).optional(),
  dueAt: z.string().trim().optional().nullable(),
  blockerReason: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().trim().max(120).optional(),
});

export const updateTaskSchema = z.object({
  projectId: uuidSchema.optional().nullable(),
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(4000).optional().nullable(),
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  primaryAssigneeId: uuidSchema.optional().nullable(),
  assigneeIds: z.array(uuidSchema).max(20).optional(),
  dueAt: z.string().trim().optional().nullable(),
  blockerReason: z.string().trim().max(500).optional().nullable(),
});

export const createTaskCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

export const createLeadSchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  contactName: z.string().trim().min(2).max(120),
  contactEmail: z.string().trim().email().max(180).optional().nullable(),
  contactPhone: e164PhoneSchema.optional().nullable(),
  requirements: z.string().trim().min(4).max(4000),
  source: leadSourceSchema.default("manual"),
  status: leadStatusSchema.default("new"),
  assignedUserId: uuidSchema.optional().nullable(),
  nextFollowUpAt: z.string().trim().optional().nullable(),
  estimatedValueInr: z.number().nonnegative().max(1000000000).optional().nullable(),
  idempotencyKey: z.string().trim().max(120).optional(),
});

export const updateLeadSchema = z.object({
  companyName: z.string().trim().min(2).max(160).optional(),
  contactName: z.string().trim().min(2).max(120).optional(),
  contactEmail: z.string().trim().email().max(180).optional().nullable(),
  contactPhone: e164PhoneSchema.optional().nullable(),
  requirements: z.string().trim().min(4).max(4000).optional(),
  status: leadStatusSchema.optional(),
  assignedUserId: uuidSchema.optional().nullable(),
  nextFollowUpAt: z.string().trim().optional().nullable(),
  estimatedValueInr: z.number().nonnegative().max(1000000000).optional().nullable(),
});

export const registerTelegramContactSchema = z
  .object({
    userId: uuidSchema.optional().nullable(),
    telegramChatId: telegramChatIdSchema.optional().nullable(),
    telegramUsername: telegramUsernameSchema.optional().nullable(),
    displayName: z.string().trim().min(2).max(120),
    isVerified: z.boolean().default(false),
    optedIn: z.boolean().default(true),
  })
  .refine(
    (v) => Boolean(v.telegramChatId || v.telegramUsername),
    "Provide either a Telegram Chat ID or @username"
  );

export const sendTelegramRequestSchema = z.object({
  recipientUserId: uuidSchema.optional(),
  recipientChatId: telegramChatIdSchema.optional(),
  recipientUsername: telegramUsernameSchema.optional(),
  body: z.string().trim().min(1).max(4096),
  parseMode: z.enum(["HTML", "MarkdownV2"]).optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
});

export const assistantChatRequestSchema = z.object({
  conversationId: uuidSchema.optional(),
  message: z.string().trim().min(1).max(4000),
  stream: z.boolean().optional(),
});

export const approvalDecisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(1000).optional(),
});

export const updateBusinessSettingsSchema = z.object({
  organizationName: z.string().trim().min(2).max(120).optional(),
  aiProvider: z.enum(["mock", "openai", "anthropic", "gemini", "nvidia"]).optional(),
  aiModel: z.string().trim().min(2).max(120).optional(),
  telegramEnabled: z.boolean().optional(),
  telegramBotUsername: z
    .string()
    .trim()
    .max(64)
    .transform((value) => (value ? value.replace(/^@/, "") : value))
    .optional()
    .nullable(),
  dailyReportTimeIst: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Must be HH:MM in 24-hour format")
    .optional(),
});

export const updateAIPermissionSchema = z.object({
  role: memberRoleSchema,
  toolName: z.enum([
    "create_task",
    "assign_task",
    "update_task",
    "get_tasks",
    "get_project",
    "create_project",
    "update_project_status",
    "get_team_status",
    "schedule_reminder",
    "create_lead",
    "get_leads",
    "send_telegram",
    "generate_report",
    "request_approval",
    "search_knowledge",
  ]),
  allowed: z.boolean(),
  requiresOwnerApproval: z.boolean(),
});

export const toggleAutomationSchema = z.object({
  workflowCode: z.string().trim().min(3).max(60),
  isEnabled: z.boolean(),
});
