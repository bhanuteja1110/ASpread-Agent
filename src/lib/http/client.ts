export interface ApiFieldIssue {
  path?: string;
  message?: string;
}

export interface SafeFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  fieldErrors: Record<string, string>;
  aborted: boolean;
  referenceId?: string;
}

/** Strip secrets, raw stack traces, and excessive upstream JSON blobs from user-facing messages. */
export function sanitizeDisplayError(raw: string): string {
  const cleaned = raw
    .replace(/\b(nvapi|sk|AIza)-[A-Za-z0-9_-]{8,}\b/gi, "[REDACTED]")
    .replace(/\b\d{8,12}:[A-Za-z0-9_-]{20,}\b/g, "[REDACTED]")
    .replace(/\s+at\s+[^\n]+/g, "")
    .trim();

  if (!cleaned) {
    return "Something went wrong. Please try again.";
  }

  // Convert accidental JSON payload fragments into plain readable text
  const jsonIdx = cleaned.indexOf("{");
  if (jsonIdx >= 0 && cleaned.includes("}")) {
    try {
      const parsed = JSON.parse(cleaned.slice(jsonIdx)) as {
        detail?: string;
        title?: string;
        message?: string;
        error?: string | { message?: string };
      };
      const extracted =
        parsed.detail ||
        (typeof parsed.error === "object" ? parsed.error?.message : parsed.error) ||
        parsed.message ||
        parsed.title;
      if (typeof extracted === "string" && extracted.trim()) {
        return extracted.trim().slice(0, 220);
      }
    } catch {
      // Fall back to sanitized text below
    }
  }

  return cleaned.slice(0, 240);
}

function defaultStatusMessage(status: number): string {
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have permission to perform this action.";
  if (status === 404) return "The requested record could not be found.";
  if (status === 429) return "Too many requests. Wait a moment and try again.";
  if (status >= 502 && status <= 504) {
    return "Service is temporarily unavailable. Please try again shortly.";
  }
  return "Request could not be completed. Please try again.";
}

/** Safely invoke JSON APIs without unhandled rejections, raw HTML/JSON crashes, or secret leaks. */
export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<SafeFetchResult<T>> {
  try {
    const response = await fetch(input, init);
    const rawText = await response.text();

    let parsed: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    const fieldErrors: Record<string, string> = {};
    if (parsed && Array.isArray(parsed.details)) {
      for (const issue of parsed.details as ApiFieldIssue[]) {
        if (issue.path && issue.message && !fieldErrors[issue.path]) {
          fieldErrors[issue.path] = issue.message;
        }
      }
    }

    if (!response.ok) {
      const serverError =
        parsed && typeof parsed.error === "string"
          ? sanitizeDisplayError(parsed.error)
          : defaultStatusMessage(response.status);
      const firstFieldMsg = Object.values(fieldErrors)[0];
      const message =
        serverError === "Validation failed" && firstFieldMsg
          ? firstFieldMsg
          : serverError;

      const referenceId =
        parsed && typeof parsed.referenceId === "string"
          ? parsed.referenceId
          : undefined;

      return {
        ok: false,
        status: response.status,
        data: (parsed as T | null) ?? null,
        error: referenceId ? `${message} (Ref: ${referenceId})` : message,
        fieldErrors,
        aborted: false,
        referenceId,
      };
    }

    return {
      ok: true,
      status: response.status,
      data: (parsed as T | null) ?? null,
      error: null,
      fieldErrors,
      aborted: false,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        ok: false,
        status: 0,
        data: null,
        error: null,
        fieldErrors: {},
        aborted: true,
      };
    }

    return {
      ok: false,
      status: 0,
      data: null,
      error: "Connection error. Check your network and try again.",
      fieldErrors: {},
      aborted: false,
    };
  }
}

export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return "Email address is required.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return "Enter a valid work email address.";
  }
  return null;
}

export function validateOptionalPhone(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return null;
  if (!/^\+[1-9]\d{6,14}$/.test(trimmed)) {
    return "Use international format with country code, for example +919876543210.";
  }
  return null;
}

export function validateTimeHHMM(value: string): string | null {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) {
    return "Use 24 hour time format HH:MM, for example 19:00.";
  }
  return null;
}
