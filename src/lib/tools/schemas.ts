import { z } from "zod";
import {
  approvalActionTypeSchema,
  e164PhoneSchema,
  leadSourceSchema,
  leadStatusSchema,
  projectStatusSchema,
  taskPrioritySchema,
  taskStatusSchema,
  uuidSchema,
} from "@/lib/domain/schemas";
import type { AIToolName } from "@/lib/domain/types";

export const aiToolSchemas = {
  create_task: z.object({
    title: z.string().trim().min(2).max(200),
    assigneeNameOrId: z.string().trim().min(1).max(120).optional(),
    projectNameOrId: z.string().trim().min(1).max(160).optional(),
    dueAt: z.string().trim().min(1).max(80).optional(),
    priority: taskPrioritySchema.default("medium"),
    description: z.string().trim().max(2000).optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
  }),
  assign_task: z.object({
    taskIdOrTitle: z.string().trim().min(2).max(200),
    assigneeNameOrId: z.string().trim().min(1).max(120),
  }),
  update_task: z.object({
    taskIdOrTitle: z.string().trim().min(2).max(200),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    blockerReason: z.string().trim().max(500).optional(),
    dueAt: z.string().trim().max(80).optional(),
  }),
  get_tasks: z.object({
    status: taskStatusSchema.optional(),
    assigneeNameOrId: z.string().trim().max(120).optional(),
    projectNameOrId: z.string().trim().max(160).optional(),
    overdueOnly: z.boolean().default(false),
    search: z.string().trim().max(160).optional(),
  }),
  get_project: z.object({
    projectIdOrName: z.string().trim().max(160).optional(),
    status: projectStatusSchema.optional(),
    overdueOnly: z.boolean().default(false),
  }),
  create_project: z.object({
    name: z.string().trim().min(2).max(160),
    clientName: z.string().trim().max(160).optional(),
    description: z.string().trim().max(2000).optional(),
    status: projectStatusSchema.default("active"),
    deadlineAt: z.string().trim().max(80).optional(),
  }),
  update_project_status: z.object({
    projectIdOrName: z.string().trim().min(2).max(160),
    status: projectStatusSchema,
  }),
  get_team_status: z.object({
    memberNameOrId: z.string().trim().max(120).optional(),
  }),
  schedule_reminder: z.object({
    recipientNameOrId: z.string().trim().min(1).max(120),
    message: z.string().trim().min(2).max(1000),
    scheduledFor: z.string().trim().min(1).max(80).default("tomorrow"),
    taskId: uuidSchema.optional(),
    channel: z.enum(["whatsapp", "in_app"]).default("whatsapp"),
    idempotencyKey: z.string().trim().max(120).optional(),
  }),
  create_lead: z.object({
    companyName: z.string().trim().min(2).max(160),
    contactName: z.string().trim().min(2).max(120),
    requirements: z.string().trim().min(4).max(2000),
    contactEmail: z.string().trim().email().max(180).optional(),
    contactPhone: e164PhoneSchema.optional(),
    source: leadSourceSchema.default("manual"),
    nextFollowUpAt: z.string().trim().max(80).optional(),
    estimatedValueInr: z.number().nonnegative().optional(),
  }),
  get_leads: z.object({
    status: leadStatusSchema.optional(),
    search: z.string().trim().max(160).optional(),
  }),
  send_whatsapp: z.object({
    recipientNameOrId: z.string().trim().min(1).max(120),
    message: z.string().trim().min(1).max(2000),
    messageType: z.enum(["text", "template"]).default("text"),
    templateName: z.string().trim().max(120).optional(),
  }),
  generate_report: z.object({
    reportType: z.enum(["daily", "weekly", "custom"]).default("daily"),
  }),
  request_approval: z.object({
    actionType: approvalActionTypeSchema,
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().min(4).max(2000),
    payload: z.record(z.string(), z.unknown()).optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
  }),
  search_knowledge: z.object({
    query: z.string().trim().min(2).max(300),
    maxResults: z.number().int().min(1).max(8).default(4),
  }),
} as const;

export interface AIToolSpec {
  name: AIToolName;
  description: string;
  jsonSchema: Record<string, unknown>;
}

export const AI_TOOL_SPECS: readonly AIToolSpec[] = [
  {
    name: "create_task",
    description:
      "Create a new operational task, optionally assigning an employee by name or UUID, linking a project, and setting a priority or deadline (e.g., Friday, 2026-12-20).",
    jsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        assigneeNameOrId: { type: "string" },
        projectNameOrId: { type: "string" },
        dueAt: { type: "string" },
        priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
        description: { type: "string" },
      },
      required: ["title"],
    },
  },
  {
    name: "assign_task",
    description: "Assign or reassign an existing task to a team member.",
    jsonSchema: {
      type: "object",
      properties: {
        taskIdOrTitle: { type: "string" },
        assigneeNameOrId: { type: "string" },
      },
      required: ["taskIdOrTitle", "assigneeNameOrId"],
    },
  },
  {
    name: "update_task",
    description: "Update a task status, priority, deadline, or blocker reason.",
    jsonSchema: {
      type: "object",
      properties: {
        taskIdOrTitle: { type: "string" },
        status: {
          type: "string",
          enum: ["todo", "in_progress", "in_review", "blocked", "done"],
        },
        priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
        blockerReason: { type: "string" },
        dueAt: { type: "string" },
      },
      required: ["taskIdOrTitle"],
    },
  },
  {
    name: "get_tasks",
    description:
      "List tasks filtered by status, assignee name/UUID, project name/UUID, overdue flag, or search text.",
    jsonSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["todo", "in_progress", "in_review", "blocked", "done"],
        },
        assigneeNameOrId: { type: "string" },
        projectNameOrId: { type: "string" },
        overdueOnly: { type: "boolean" },
        search: { type: "string" },
      },
    },
  },
  {
    name: "get_project",
    description:
      "Get project details or list projects filtered by status or overdue deadline.",
    jsonSchema: {
      type: "object",
      properties: {
        projectIdOrName: { type: "string" },
        status: {
          type: "string",
          enum: ["planning", "active", "on_hold", "completed", "cancelled"],
        },
        overdueOnly: { type: "boolean" },
      },
    },
  },
  {
    name: "create_project",
    description: "Create a new client or internal studio project.",
    jsonSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        clientName: { type: "string" },
        description: { type: "string" },
        status: {
          type: "string",
          enum: ["planning", "active", "on_hold", "completed", "cancelled"],
        },
        deadlineAt: { type: "string" },
      },
      required: ["name"],
    },
  },
  {
    name: "update_project_status",
    description: "Update the status of an existing studio project.",
    jsonSchema: {
      type: "object",
      properties: {
        projectIdOrName: { type: "string" },
        status: {
          type: "string",
          enum: ["planning", "active", "on_hold", "completed", "cancelled"],
        },
      },
      required: ["projectIdOrName", "status"],
    },
  },
  {
    name: "get_team_status",
    description:
      "Inspect studio team members, active tasks, overdue tasks, and WhatsApp verification status.",
    jsonSchema: {
      type: "object",
      properties: {
        memberNameOrId: { type: "string" },
      },
    },
  },
  {
    name: "schedule_reminder",
    description:
      "Schedule a WhatsApp or in app reminder for an employee at a specified time or natural date.",
    jsonSchema: {
      type: "object",
      properties: {
        recipientNameOrId: { type: "string" },
        message: { type: "string" },
        scheduledFor: { type: "string" },
        channel: { type: "string", enum: ["whatsapp", "in_app"] },
      },
      required: ["recipientNameOrId", "message"],
    },
  },
  {
    name: "create_lead",
    description: "Record a new client lead or website enquiry.",
    jsonSchema: {
      type: "object",
      properties: {
        companyName: { type: "string" },
        contactName: { type: "string" },
        requirements: { type: "string" },
        contactEmail: { type: "string" },
        contactPhone: { type: "string" },
        source: {
          type: "string",
          enum: ["website", "whatsapp", "referral", "manual"],
        },
        nextFollowUpAt: { type: "string" },
      },
      required: ["companyName", "contactName", "requirements"],
    },
  },
  {
    name: "get_leads",
    description: "List client leads filtered by follow up status or search text.",
    jsonSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: [
            "new",
            "contacted",
            "qualified",
            "proposal_pending",
            "won",
            "lost",
          ],
        },
        search: { type: "string" },
      },
    },
  },
  {
    name: "send_whatsapp",
    description:
      "Send a verified WhatsApp text or template notification to an active team member.",
    jsonSchema: {
      type: "object",
      properties: {
        recipientNameOrId: { type: "string" },
        message: { type: "string" },
        messageType: { type: "string", enum: ["text", "template"] },
        templateName: { type: "string" },
      },
      required: ["recipientNameOrId", "message"],
    },
  },
  {
    name: "generate_report",
    description:
      "Generate and persist a daily or weekly operational report with IST timestamps.",
    jsonSchema: {
      type: "object",
      properties: {
        reportType: { type: "string", enum: ["daily", "weekly", "custom"] },
      },
    },
  },
  {
    name: "request_approval",
    description:
      "Submit an owner approval request for restricted actions such as quotations, discounts, financial commitments, marketing campaigns, permanent deletions, or permission changes.",
    jsonSchema: {
      type: "object",
      properties: {
        actionType: {
          type: "string",
          enum: [
            "quotation",
            "discount",
            "financial_commitment",
            "marketing_campaign",
            "permanent_deletion",
            "permission_change",
          ],
        },
        title: { type: "string" },
        description: { type: "string" },
      },
      required: ["actionType", "title", "description"],
    },
  },
  {
    name: "search_knowledge",
    description:
      "Search ASpread's official internal knowledge documents (services, packages, pricing policy, FAQs, brand identity, operating policies, and case-study rules) before answering studio-specific questions.",
    jsonSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        maxResults: { type: "integer", minimum: 1, maximum: 8 },
      },
      required: ["query"],
    },
  },
];
