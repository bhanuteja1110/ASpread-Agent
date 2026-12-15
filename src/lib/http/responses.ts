import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "@/lib/auth/session";
import { RateLimitError } from "@/lib/http/rate-limit";

function sanitizeServerMessage(raw: string): string {
  return raw
    .replace(/\b(nvapi|sk|AIza)-[A-Za-z0-9_-]{8,}\b/gi, "[REDACTED]")
    .replace(/\b\d{8,12}:[A-Za-z0-9_-]{20,}\b/g, "[REDACTED]")
    .trim();
}

export function apiErrorResponse(error: unknown): NextResponse {
  if (error instanceof RateLimitError) {
    return NextResponse.json(
      { error: error.message },
      {
        status: 429,
        headers: { "Retry-After": String(error.retryAfterSeconds) },
      }
    );
  }

  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.statusCode }
    );
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  const referenceId = `ERR-${Date.now().toString(36).toUpperCase()}`;
  const rawMessage =
    error instanceof Error ? error.message : "Unexpected internal server error";
  console.error(`[ASpread API Error ${referenceId}]`, rawMessage);

  const safeMessage = sanitizeServerMessage(rawMessage);
  const isUserFacingDomainError =
    safeMessage.startsWith("AI provider error") ||
    safeMessage.startsWith("Invalid JSON") ||
    safeMessage.startsWith("Blocked:");

  return NextResponse.json(
    {
      error: isUserFacingDomainError
        ? safeMessage
        : "An unexpected server error occurred. Try again or contact an administrator.",
      referenceId,
    },
    { status: 500 }
  );
}

export async function parseJsonBody<T>(
  request: Request,
  schema: { parse: (data: unknown) => T }
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new Error("Invalid JSON request body");
  }
  return schema.parse(raw);
}
