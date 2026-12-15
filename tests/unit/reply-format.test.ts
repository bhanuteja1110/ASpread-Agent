import { describe, expect, it } from "vitest";
import {
  convertMarkdownTables,
  formatAssistantReplyForChannel,
  formatTelegramPlainText,
} from "@/lib/ai/format";

describe("Natural conversational formatting for Telegram and Web chat", () => {
  it("converts vertical Field/Details tables into natural clean lines on Telegram", () => {
    const raw = [
      "Yes — there is currently **1 active project**:",
      "",
      "| Field | Details |",
      "|-------|---------|",
      "| **Project** | Famous Fashion Hub |",
      "| **Client** | Saiman |",
      "| **Status** | Active |",
      "| **Deadline** | 18 Dec 2026 |",
      "| **Overdue** | No |",
    ].join("\n");

    const telegramText = formatAssistantReplyForChannel(raw, "telegram");
    expect(telegramText).not.toContain("|");
    expect(telegramText).not.toContain("**");
    expect(telegramText).toContain("Yes — there is currently 1 active project:");
    expect(telegramText).toContain("Project: Famous Fashion Hub");
    expect(telegramText).toContain("Client: Saiman");
    expect(telegramText).toContain("Deadline: 18 Dec 2026");
  });

  it("converts multi-column tables cleanly while preserving web bold styling", () => {
    const raw = [
      "Here are the **active tasks**:",
      "",
      "| Title | Status | Assignee | Due |",
      "|---|---|---|---|",
      "| Homepage UI | in_progress | Rahul | Friday |",
      "| API Integration | todo | Kiran | Monday |",
    ].join("\n");

    const webText = formatAssistantReplyForChannel(raw, "web");
    expect(webText).toContain("**active tasks**");
    expect(webText).not.toContain("|");
    expect(webText).toContain("- Homepage UI (Status: in_progress · Assignee: Rahul · Due: Friday)");

    const tgText = formatTelegramPlainText(raw);
    expect(tgText).not.toContain("**");
    expect(tgText).toContain("• Homepage UI (Status: in_progress · Assignee: Rahul · Due: Friday)");
  });

  it("preserves URLs and Telegram @handles untouched in plain text normalization", () => {
    const raw =
      "Use https://aspread-agent.vercel.app/invite/abc_123 and message `@aspread1_bot` to connect.";
    const formatted = formatTelegramPlainText(raw);
    expect(formatted).toContain("https://aspread-agent.vercel.app/invite/abc_123");
    expect(formatted).toContain("@aspread1_bot");
    expect(formatted).not.toContain("`");

    // Non-table plain text passes convertMarkdownTables unchanged
    expect(convertMarkdownTables("All good, 2 tasks are due tomorrow.")).toBe(
      "All good, 2 tasks are due tomorrow."
    );
  });
});
