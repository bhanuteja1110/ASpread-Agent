const GENERIC_KV_HEADERS = new Set([
  "field",
  "fields",
  "key",
  "attribute",
  "property",
  "item",
  "metric",
  "label",
  "parameter",
  "detail",
  "details",
  "value",
  "values",
  "info",
  "description",
]);

function isTableSeparatorRow(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) =>
    cell
      .trim()
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
  );
}

function formatTableBlock(headers: string[], rows: string[][]): string[] {
  if (rows.length === 0) return [];

  const isKeyValueTable =
    headers.length === 2 &&
    GENERIC_KV_HEADERS.has(headers[0]!.toLowerCase()) &&
    GENERIC_KV_HEADERS.has(headers[1]!.toLowerCase());

  if (isKeyValueTable) {
    return rows
      .filter((cells) => cells.some(Boolean))
      .map((cells) => {
        const key = cells[0] ?? "";
        const val = cells[1] ?? "";
        return key && val ? `${key}: ${val}` : key || val;
      });
  }

  return rows
    .filter((cells) => cells.some(Boolean))
    .map((cells) => {
      const lead = cells[0] ?? "";
      const rest: string[] = [];
      for (let c = 1; c < headers.length; c += 1) {
        const header = headers[c] ?? "";
        const val = cells[c] ?? "";
        if (!val) continue;
        rest.push(header ? `${header}: ${val}` : val);
      }
      if (lead && rest.length > 0) return `- ${lead} (${rest.join(" · ")})`;
      if (lead) return `- ${lead}`;
      return `- ${rest.join(" · ")}`;
    });
}

/** Replace Markdown pipe tables with readable conversational lines/bullets. */
export function convertMarkdownTables(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const headerLine = lines[i] ?? "";
    const sepLine = lines[i + 1] ?? "";
    if (
      headerLine.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorRow(sepLine)
    ) {
      const headers = splitTableRow(headerLine);
      const dataRows: string[][] = [];
      let j = i + 2;
      while (j < lines.length) {
        const candidate = lines[j] ?? "";
        if (!candidate.trim() || !candidate.includes("|")) break;
        dataRows.push(splitTableRow(candidate));
        j += 1;
      }
      const formatted = formatTableBlock(headers, dataRows);
      if (formatted.length > 0) {
        out.push(...formatted);
      }
      i = j - 1;
      continue;
    }
    out.push(headerLine);
  }

  return out.join("\n");
}

/** Normalize LLM output into clean plain text suitable for Telegram chat bubbles. */
export function formatTelegramPlainText(text: string): string {
  const withoutTables = convertMarkdownTables(text);
  return withoutTables
    .split(/\r?\n/)
    .filter((line) => !/^\s*```/.test(line))
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, "")
        .replace(/^\s*[-*]\s+/, "• ")
        .replace(/\*\*([^*\n]+)\*\*/g, "$1")
        .replace(/`([^`\n]+)`/g, "$1")
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Apply channel-appropriate formatting so chat replies stay natural and free of broken syntax. */
export function formatAssistantReplyForChannel(
  text: string,
  channel: "web" | "telegram"
): string {
  const normalized =
    channel === "telegram"
      ? formatTelegramPlainText(text)
      : convertMarkdownTables(text);
  return normalized.replace(/\n{3,}/g, "\n\n").trim();
}
