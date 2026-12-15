export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  username?: string;
  first_name?: string;
  last_name?: string;
}

export interface TelegramMessage {
  message_id: number;
  date: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
  voice?: Record<string, unknown>;
  audio?: Record<string, unknown>;
  video_note?: Record<string, unknown>;
  document?: Record<string, unknown>;
  photo?: unknown[];
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
}

export interface SendTelegramParams {
  organizationId: string;
  recipientUserId?: string | null;
  recipientChatId?: string | null;
  recipientUsername?: string | null;
  body: string;
  parseMode?: "HTML" | "MarkdownV2";
  actorUserId?: string | null;
  actorChannel?: "web" | "ai_assistant" | "telegram" | "n8n" | "system";
  idempotencyKey?: string | null;
}

export interface SendTelegramResult {
  ok: boolean;
  deliveryMode: "live" | "mock";
  status: "sent" | "simulated_mock" | "failed";
  providerMessageId: string | null;
  notificationLogId: string | null;
  recipientChatId: string;
  recipientLabel: string;
  error?: string;
}
