export interface WorkflowDefinition {
  workflow_code: string;
  name: string;
  description: string;
  schedule_label: string;
  trigger_type: "webhook" | "cron" | "event";
  default_enabled: boolean;
}

export const SAI_WORKFLOWS: readonly WorkflowDefinition[] = [
  {
    workflow_code: "SAI-01-Telegram-Incoming",
    name: "Telegram Incoming Router",
    description:
      "Routes verified employee Telegram bot messages into ASpread AI and returns text replies.",
    schedule_label: "Webhook event driven",
    trigger_type: "webhook",
    default_enabled: true,
  },
  {
    workflow_code: "SAI-02-Task-Create",
    name: "Task Creation Automator",
    description:
      "Processes structured task creation events and triggers downstream audit logging.",
    schedule_label: "Event webhook",
    trigger_type: "event",
    default_enabled: true,
  },
  {
    workflow_code: "SAI-03-Task-Assignment",
    name: "Task Assignment Notifier",
    description:
      "Dispatches verified Telegram assignment alerts when tasks are assigned or reassigned.",
    schedule_label: "Event webhook",
    trigger_type: "event",
    default_enabled: true,
  },
  {
    workflow_code: "SAI-04-Reminder-Engine",
    name: "Scheduled Reminder Engine",
    description:
      "Polls due UTC reminders every 5 minutes and sends Telegram or in app notifications.",
    schedule_label: "Every 5 minutes",
    trigger_type: "cron",
    default_enabled: true,
  },
  {
    workflow_code: "SAI-05-Progress-Tracking",
    name: "Overdue and Blocker Monitor",
    description:
      "Checks overdue tasks, blocked items, and stale projects during studio hours in IST.",
    schedule_label: "Every 2 hours (10:00 to 20:00 IST)",
    trigger_type: "cron",
    default_enabled: true,
  },
  {
    workflow_code: "SAI-06-Daily-Report",
    name: "Daily Studio Summary",
    description:
      "Generates and sends the daily operational summary to the owner at 19:00 IST.",
    schedule_label: "Daily at 19:00 IST",
    trigger_type: "cron",
    default_enabled: true,
  },
  {
    workflow_code: "SAI-07-Client-Enquiry",
    name: "Client Enquiry Intake",
    description:
      "Captures validated website or form enquiries, creates client leads, and notifies managers.",
    schedule_label: "Webhook event driven",
    trigger_type: "webhook",
    default_enabled: true,
  },
  {
    workflow_code: "SAI-08-Error-Handler",
    name: "Automation Error Handler",
    description:
      "Captures failed n8n workflow runs, records structured diagnostics, and alerts the owner.",
    schedule_label: "Error trigger",
    trigger_type: "event",
    default_enabled: true,
  },
];
