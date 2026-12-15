export const DISPLAY_TIMEZONE = "Asia/Kolkata";

const IST_OFFSET_MINUTES = 330; // UTC+05:30

const istDateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: DISPLAY_TIMEZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const istDateFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: DISPLAY_TIMEZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const istTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: DISPLAY_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const istKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: DISPLAY_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function nowUtcIso(): string {
  return new Date().toISOString();
}

export function toUtcIso(input: string | Date): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date value: ${String(input)}`);
  }
  return date.toISOString();
}

export function formatISTDateTime(
  input: string | Date | null | undefined
): string {
  if (!input) return "Not scheduled";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "Invalid date";

  return istDateTimeFormatter.format(date);
}

export function formatISTDate(input: string | Date | null | undefined): string {
  if (!input) return "No date";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "Invalid date";

  return istDateFormatter.format(date);
}

export function formatISTTime(input: string | Date | null | undefined): string {
  if (!input) return "";
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "";

  return istTimeFormatter.format(date);
}

export function getISTDateKey(reference: Date = new Date()): string {
  const parts = istKeyFormatter.formatToParts(reference);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getISTDayBoundsUtc(dateKey?: string): {
  startUtc: string;
  endUtc: string;
  dateKey: string;
} {
  const key = dateKey ?? getISTDateKey();
  const [yStr, mStr, dStr] = key.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!y || !m || !d) {
    throw new Error(`Invalid IST date key: ${key}`);
  }
  // Midnight IST in UTC = 00:00 minus 05:30
  const startMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0) - IST_OFFSET_MINUTES * 60_000;
  const endMs = startMs + 24 * 60 * 60_000 - 1;
  return {
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
    dateKey: key,
  };
}

export function isExpiredTimestamp(
  expiresAt: string | null | undefined,
  referenceMs: number = Date.now()
): boolean {
  if (!expiresAt) return true;
  const parsed = new Date(expiresAt).getTime();
  if (Number.isNaN(parsed)) return true;
  return parsed < referenceMs;
}

export function isOverdue(
  dueAt: string | null | undefined,
  status: string,
  now: Date = new Date()
): boolean {
  if (!dueAt) return false;
  if (status === "done" || status === "completed" || status === "cancelled") {
    return false;
  }
  const dueDate = new Date(dueAt);
  if (Number.isNaN(dueDate.getTime())) return false;
  return dueDate.getTime() < now.getTime();
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

/**
 * Resolves natural language deadlines like "today", "tomorrow", "by Friday",
 * or explicit ISO strings into a UTC ISO timestamp anchored to 18:00 IST.
 */
export function resolveNaturalDeadline(
  phrase: string,
  referenceNow: Date = new Date()
): string | null {
  const trimmed = phrase.trim();
  if (!trimmed) return null;

  // Check explicit ISO date or datetime first
  if (/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(trimmed)) {
    if (trimmed.length === 10) {
      const [y, m, d] = trimmed.split("-").map(Number);
      if (!y || !m || !d) return null;
      const ms = Date.UTC(y, m - 1, d, 18, 0, 0, 0) - IST_OFFSET_MINUTES * 60_000;
      return new Date(ms).toISOString();
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  const lower = trimmed.toLowerCase();
  const istShifted = new Date(
    referenceNow.getTime() + IST_OFFSET_MINUTES * 60_000
  );
  const istYear = istShifted.getUTCFullYear();
  const istMonth = istShifted.getUTCMonth();
  const istDay = istShifted.getUTCDate();
  const istWeekday = istShifted.getUTCDay();

  const buildIstEveningUtc = (dayDelta: number): string => {
    const ms =
      Date.UTC(istYear, istMonth, istDay + dayDelta, 18, 0, 0, 0) -
      IST_OFFSET_MINUTES * 60_000;
    return new Date(ms).toISOString();
  };

  if (lower.includes("today") || lower.includes("tonight")) {
    return buildIstEveningUtc(0);
  }
  if (lower.includes("tomorrow")) {
    return buildIstEveningUtc(1);
  }
  if (lower.includes("next week")) {
    return buildIstEveningUtc(7);
  }

  for (const [name, targetDay] of Object.entries(WEEKDAYS)) {
    const regex = new RegExp(`\\b${name}\\b`, "i");
    if (regex.test(lower)) {
      let delta = (targetDay - istWeekday + 7) % 7;
      if (delta === 0 && lower.includes("next")) {
        delta = 7;
      } else if (delta === 0) {
        // Same weekday default: today if before 18:00 IST else next week
        const currentHour = istShifted.getUTCHours();
        if (currentHour >= 18) delta = 7;
      }
      return buildIstEveningUtc(delta);
    }
  }

  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}
