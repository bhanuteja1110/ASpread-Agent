interface RateWindow {
  timestamps: number[];
}

const buckets = new Map<string, RateWindow>();

export class RateLimitError extends Error {
  retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  nowMs: number = Date.now()
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const cutoff = nowMs - windowMs;
  const existing = buckets.get(bucketKey) ?? { timestamps: [] };
  existing.timestamps = existing.timestamps.filter((t) => t > cutoff);

  if (existing.timestamps.length >= maxRequests) {
    const oldest = existing.timestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + windowMs - nowMs) / 1000)
    );
    buckets.set(bucketKey, existing);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  existing.timestamps.push(nowMs);
  buckets.set(bucketKey, existing);

  // Prevent unbounded growth on long-lived servers
  if (buckets.size > 5000) {
    for (const [key, val] of buckets.entries()) {
      if (val.timestamps.every((t) => t <= cutoff)) {
        buckets.delete(key);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function enforceRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): void {
  const res = checkRateLimit(bucketKey, maxRequests, windowMs);
  if (!res.allowed) {
    throw new RateLimitError(
      `Too many requests. Please wait ${res.retryAfterSeconds} seconds before trying again.`,
      res.retryAfterSeconds
    );
  }
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}

export function clearRateLimitBucketsForTest(): void {
  buckets.clear();
}
