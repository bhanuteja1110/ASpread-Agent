import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatLabel(raw: string): string {
  return raw
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

const ACTION_LABELS: Record<string, string> = {
  "tool.get_project": "Checked projects",
  "tool.create_project": "Created project",
  "tool.update_project_status": "Updated project status",
  "tool.get_tasks": "Checked tasks",
  "tool.create_task": "Created task",
  "tool.assign_task": "Assigned task",
  "tool.update_task": "Updated task",
  "tool.get_team_status": "Checked team workload",
  "tool.schedule_reminder": "Scheduled reminder",
  "tool.create_lead": "Recorded client lead",
  "tool.get_leads": "Checked client enquiries",
  "tool.send_telegram": "Sent Telegram update",
  "tool.generate_report": "Generated report",
  "tool.request_approval": "Requested approval",
  "tool.search_knowledge": "Referenced company knowledge",
  "telegram.send_live": "Sent Telegram alert",
  "telegram.send_mock": "Simulated Telegram alert",
  "task.create": "Created task",
  "task.update": "Updated task",
  "task.comment": "Added task comment",
  "project.create": "Created project",
  "project.update": "Updated project",
  "lead.create": "Added enquiry",
  "lead.update": "Updated enquiry",
  "approval.decision": "Recorded approval decision",
};

/** Translate internal audit event names into clean user facing action labels. */
export function formatActionName(raw: string): string {
  if (ACTION_LABELS[raw]) return ACTION_LABELS[raw];
  return formatLabel(raw.replace(/^tool\./, "").replace(/\./g, " "));
}
