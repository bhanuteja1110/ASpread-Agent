export type PerfMetricCategory =
  | "api"
  | "ai"
  | "db"
  | "tool"
  | "job"
  | "route";

export interface PerfMetricSample {
  id: string;
  requestId: string;
  category: PerfMetricCategory;
  operation: string;
  durationMs: number;
  ttftMs?: number;
  dbMs?: number;
  toolMs?: number;
  retryCount?: number;
  ok: boolean;
  timestampUtc: string;
}

export interface OperationPerfStats {
  operation: string;
  category: PerfMetricCategory;
  count: number;
  failures: number;
  retries: number;
  p50Ms: number;
  p95Ms: number;
  avgTtftMs: number | null;
}

export interface PerfSummarySnapshot {
  totalSamples: number;
  overallP50Ms: number;
  overallP95Ms: number;
  failureRatePct: number;
  operations: OperationPerfStats[];
  recentSamples: PerfMetricSample[];
}

const MAX_SAMPLES = 240;
const samplesBuffer: PerfMetricSample[] = [];
let seqCounter = 0;

export function createCorrelationId(prefix = "req"): string {
  seqCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${seqCounter.toString(36)}`;
}

export function computePercentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor((sorted.length - 1) * p))
  );
  return Math.round(sorted[idx] ?? 0);
}

/** Record an internal non-PII execution timing sample for P50/P95 observability. */
export function recordPerfSample(
  input: Omit<PerfMetricSample, "id" | "timestampUtc">
): PerfMetricSample {
  const sample: PerfMetricSample = {
    ...input,
    id: createCorrelationId("perf"),
    durationMs: Math.max(0, Math.round(input.durationMs)),
    ttftMs:
      input.ttftMs !== undefined ? Math.max(0, Math.round(input.ttftMs)) : undefined,
    dbMs: input.dbMs !== undefined ? Math.max(0, Math.round(input.dbMs)) : undefined,
    toolMs:
      input.toolMs !== undefined ? Math.max(0, Math.round(input.toolMs)) : undefined,
    timestampUtc: new Date().toISOString(),
  };

  samplesBuffer.push(sample);
  if (samplesBuffer.length > MAX_SAMPLES) {
    samplesBuffer.splice(0, samplesBuffer.length - MAX_SAMPLES);
  }
  return sample;
}

/** Build a W3C Server-Timing header string without leaking sensitive details. */
export function buildServerTimingHeader(parts: Array<{ name: string; durMs: number }>): string {
  return parts
    .filter((p) => Number.isFinite(p.durMs) && p.durMs >= 0)
    .map((p) => `${p.name.replace(/[^a-zA-Z0-9_-]/g, "_")};dur=${Math.round(p.durMs)}`)
    .join(", ");
}

export function getPerfSummarySnapshot(): PerfSummarySnapshot {
  const durations = samplesBuffer.map((s) => s.durationMs);
  const failures = samplesBuffer.filter((s) => !s.ok).length;

  const grouped = new Map<string, PerfMetricSample[]>();
  for (const s of samplesBuffer) {
    const key = `${s.category}:${s.operation}`;
    const list = grouped.get(key) ?? [];
    list.push(s);
    grouped.set(key, list);
  }

  const operations: OperationPerfStats[] = [];
  for (const [, list] of grouped.entries()) {
    const first = list[0]!;
    const ttfts = list
      .map((s) => s.ttftMs)
      .filter((n): n is number => typeof n === "number");

    operations.push({
      operation: first.operation,
      category: first.category,
      count: list.length,
      failures: list.filter((s) => !s.ok).length,
      retries: list.reduce((acc, s) => acc + (s.retryCount ?? 0), 0),
      p50Ms: computePercentile(
        list.map((s) => s.durationMs),
        0.5
      ),
      p95Ms: computePercentile(
        list.map((s) => s.durationMs),
        0.95
      ),
      avgTtftMs:
        ttfts.length > 0
          ? Math.round(ttfts.reduce((a, b) => a + b, 0) / ttfts.length)
          : null,
    });
  }

  operations.sort((a, b) => b.p95Ms - a.p95Ms);

  return {
    totalSamples: samplesBuffer.length,
    overallP50Ms: computePercentile(durations, 0.5),
    overallP95Ms: computePercentile(durations, 0.95),
    failureRatePct:
      samplesBuffer.length > 0
        ? Math.round((failures / samplesBuffer.length) * 1000) / 10
        : 0,
    operations: operations.slice(0, 12),
    recentSamples: [...samplesBuffer].slice(-12).reverse(),
  };
}

export function clearPerfSamplesForTest(): void {
  samplesBuffer.length = 0;
}
