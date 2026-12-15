import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { hasPermission } from "@/lib/auth/permissions";
import { AuthError } from "@/lib/auth/session";
import type { AuthenticatedActor } from "@/lib/domain/types";
import {
  runDailyReportBatch,
  runDueRemindersBatch,
  runProgressCheckBatch,
} from "@/lib/n8n/engine";
import { createCorrelationId, recordPerfSample } from "@/lib/perf/metrics";
import { generateOperationalReport } from "@/lib/services/reports";

export type BackgroundJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed";

export const createBackgroundJobSchema = z.discriminatedUnion("jobType", [
  z.object({
    jobType: z.literal("automation_batch"),
    payload: z.object({
      workflowCode: z.enum([
        "SAI-04-Reminder-Engine",
        "SAI-05-Progress-Tracking",
        "SAI-06-Daily-Report",
      ]),
    }),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    maxAttempts: z.number().int().min(1).max(3).optional(),
    runAsync: z.boolean().optional(),
  }),
  z.object({
    jobType: z.literal("operational_report"),
    payload: z.object({
      reportType: z.enum(["daily", "weekly"]),
    }),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    maxAttempts: z.number().int().min(1).max(3).optional(),
    runAsync: z.boolean().optional(),
  }),
]);

export type CreateBackgroundJobInput = z.infer<typeof createBackgroundJobSchema>;

export interface BackgroundJobRecord {
  id: string;
  organization_id: string;
  requested_by: string | null;
  job_type: "automation_batch" | "operational_report";
  status: BackgroundJobStatus;
  progress: number;
  idempotency_key: string | null;
  attempts: number;
  max_attempts: number;
  payload: Record<string, unknown>;
  result_summary: Record<string, unknown> | null;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

const memoryJobs = new Map<string, BackgroundJobRecord>();
const activeJobExecutions = new Set<string>();

function isRetryableJobError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err);
  return (
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("429") ||
    msg.includes("502") ||
    msg.includes("503") ||
    msg.includes("504") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("fetch failed")
  );
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs} ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message ?? "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    msg.includes("background_jobs") ||
    msg.includes("schema cache") ||
    msg.includes("does not exist") ||
    msg.includes("permission denied")
  );
}

function storeMemoryJob(job: BackgroundJobRecord): BackgroundJobRecord {
  memoryJobs.set(job.id, job);
  if (memoryJobs.size > 150) {
    const oldestKey = memoryJobs.keys().next().value;
    if (oldestKey) memoryJobs.delete(oldestKey);
  }
  return job;
}

async function saveJobPatch(
  db: SupabaseClient,
  jobId: string,
  organizationId: string,
  patch: Partial<BackgroundJobRecord>
): Promise<BackgroundJobRecord | null> {
  const updatedPatch = {
    ...patch,
    updated_at: new Date().toISOString(),
  };

  const memExisting = memoryJobs.get(jobId);
  if (memExisting && memExisting.organization_id === organizationId) {
    const merged = { ...memExisting, ...updatedPatch };
    storeMemoryJob(merged);
  }

  const { data, error } = await db
    .from("background_jobs")
    .update(updatedPatch)
    .eq("id", jobId)
    .eq("organization_id", organizationId)
    .select("*")
    .maybeSingle();

  if (error) {
    return memoryJobs.get(jobId) ?? null;
  }
  if (data) {
    const record = data as BackgroundJobRecord;
    storeMemoryJob(record);
    return record;
  }
  return memoryJobs.get(jobId) ?? null;
}

export async function listBackgroundJobs(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  limit = 20
): Promise<BackgroundJobRecord[]> {
  if (!hasPermission(actor.role, "tasks:read")) {
    throw new AuthError("Forbidden", 403);
  }

  let query = db
    .from("background_jobs")
    .select("*")
    .eq("organization_id", actor.organizationId)
    .order("created_at", { ascending: false })
    .limit(Math.min(limit, 50));

  if (actor.role === "member") {
    query = query.eq("requested_by", actor.userId);
  }

  const { data, error } = await query;
  if (!error && Array.isArray(data)) {
    return data as BackgroundJobRecord[];
  }

  return Array.from(memoryJobs.values())
    .filter(
      (j) =>
        j.organization_id === actor.organizationId &&
        (actor.role !== "member" || j.requested_by === actor.userId)
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, limit);
}

export async function getBackgroundJob(
  db: SupabaseClient,
  actor: AuthenticatedActor,
  jobId: string
): Promise<BackgroundJobRecord | null> {
  if (!hasPermission(actor.role, "tasks:read")) {
    throw new AuthError("Forbidden", 403);
  }

  const { data, error } = await db
    .from("background_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("organization_id", actor.organizationId)
    .maybeSingle();

  const record =
    !error && data
      ? (data as BackgroundJobRecord)
      : (memoryJobs.get(jobId) ?? null);

  if (!record || record.organization_id !== actor.organizationId) {
    return null;
  }
  if (actor.role === "member" && record.requested_by !== actor.userId) {
    throw new AuthError("Forbidden", 403);
  }
  return record;
}

export async function executeBackgroundJob(params: {
  db: SupabaseClient;
  actor: AuthenticatedActor;
  job: BackgroundJobRecord;
  timeoutMs?: number;
  retryBaseDelayMs?: number;
  customRunner?: (
    job: BackgroundJobRecord,
    attempt: number
  ) => Promise<Record<string, unknown>>;
}): Promise<BackgroundJobRecord> {
  const {
    db,
    actor,
    job,
    timeoutMs = 30_000,
    retryBaseDelayMs = 350,
    customRunner,
  } = params;

  if (activeJobExecutions.has(job.id)) {
    return job;
  }
  activeJobExecutions.add(job.id);
  const jobT0 = performance.now();
  const requestId = createCorrelationId("job");
  const baseAttempts = job.attempts;
  let latest = { ...job };
  let attemptsUsed = baseAttempts;

  try {
    const startIso = job.started_at ?? new Date().toISOString();
    latest =
      (await saveJobPatch(db, job.id, actor.organizationId, {
        status: "running",
        progress: 20,
        started_at: startIso,
        error_message: null,
      })) ?? {
        ...latest,
        status: "running",
        progress: 20,
        started_at: startIso,
        error_message: null,
      };

    for (let attempt = 1; attempt <= job.max_attempts; attempt += 1) {
      attemptsUsed = baseAttempts + attempt;
      try {
        await saveJobPatch(db, job.id, actor.organizationId, {
          attempts: attemptsUsed,
          progress: Math.min(85, 30 + attempt * 20),
        });

        const executeOnce = async (): Promise<Record<string, unknown>> => {
          if (customRunner) {
            return customRunner(latest, attempt);
          }
          if (job.job_type === "automation_batch") {
            const workflowCode = String(job.payload.workflowCode ?? "");
            const batchKey = `job:${job.id}:a${attempt}`;
            if (workflowCode === "SAI-04-Reminder-Engine") {
              return (await runDueRemindersBatch(
                db,
                actor.organizationId,
                `job:${actor.userId}`,
                batchKey
              )) as unknown as Record<string, unknown>;
            }
            if (workflowCode === "SAI-05-Progress-Tracking") {
              return (await runProgressCheckBatch(
                db,
                actor.organizationId,
                `job:${actor.userId}`,
                batchKey,
                actor.userId
              )) as unknown as Record<string, unknown>;
            }
            if (workflowCode === "SAI-06-Daily-Report") {
              return (await runDailyReportBatch(
                db,
                actor.organizationId,
                `job:${actor.userId}`,
                batchKey,
                actor.userId
              )) as unknown as Record<string, unknown>;
            }
            throw new Error(`Unsupported workflow batch: ${workflowCode}`);
          }

          if (job.job_type === "operational_report") {
            const reportType =
              job.payload.reportType === "weekly" ? "weekly" : "daily";
            const report = await generateOperationalReport(
              db,
              actor,
              reportType,
              "web"
            );
            return {
              reportId: report.id,
              reportType: report.report_type,
              metrics: report.metrics,
            };
          }

          throw new Error(`Unsupported job type: ${String(job.job_type)}`);
        };

        const summary = await withTimeout(
          executeOnce(),
          timeoutMs,
          `Job ${job.job_type}`
        );

        const finishedIso = new Date().toISOString();
        latest =
          (await saveJobPatch(db, job.id, actor.organizationId, {
            status: "completed",
            progress: 100,
            attempts: attemptsUsed,
            result_summary: summary,
            error_message: null,
            finished_at: finishedIso,
          })) ?? {
            ...latest,
            status: "completed",
            progress: 100,
            attempts: attemptsUsed,
            result_summary: summary,
            error_message: null,
            finished_at: finishedIso,
          };

        recordPerfSample({
          requestId,
          category: "job",
          operation: `job.${job.job_type}`,
          durationMs: performance.now() - jobT0,
          retryCount: attempt - 1,
          ok: true,
        });
        return latest;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Background job failed";
        if (attempt < job.max_attempts && isRetryableJobError(err)) {
          const backoffMs = Math.min(retryBaseDelayMs * 2 ** (attempt - 1), 4000);
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
          continue;
        }

        const finishedIso = new Date().toISOString();
        latest =
          (await saveJobPatch(db, job.id, actor.organizationId, {
            status: "failed",
            attempts: attemptsUsed,
            error_message: message.slice(0, 500),
            finished_at: finishedIso,
          })) ?? {
            ...latest,
            status: "failed",
            attempts: attemptsUsed,
            error_message: message.slice(0, 500),
            finished_at: finishedIso,
          };

        recordPerfSample({
          requestId,
          category: "job",
          operation: `job.${job.job_type}`,
          durationMs: performance.now() - jobT0,
          retryCount: attempt - 1,
          ok: false,
        });
        return latest;
      }
    }

    return latest;
  } finally {
    activeJobExecutions.delete(job.id);
  }
}

export async function enqueueBackgroundJob(params: {
  db: SupabaseClient;
  actor: AuthenticatedActor;
  input: CreateBackgroundJobInput;
  timeoutMs?: number;
  retryBaseDelayMs?: number;
  scheduleBackgroundWork?: (task: () => Promise<void>) => void;
  customRunner?: (
    job: BackgroundJobRecord,
    attempt: number
  ) => Promise<Record<string, unknown>>;
}): Promise<{ job: BackgroundJobRecord; deduplicated: boolean }> {
  const {
    db,
    actor,
    input,
    timeoutMs,
    retryBaseDelayMs,
    scheduleBackgroundWork,
    customRunner,
  } = params;

  if (input.jobType === "automation_batch") {
    if (!hasPermission(actor.role, "automations:manage")) {
      throw new AuthError("Your role cannot execute workflow batches", 403);
    }
  } else if (input.jobType === "operational_report") {
    if (!hasPermission(actor.role, "reports:generate")) {
      throw new AuthError("Your role cannot generate reports", 403);
    }
  }

  // Deduplicate existing queued/running/completed job for identical idempotency key
  if (input.idempotencyKey) {
    const { data: existingDb } = await db
      .from("background_jobs")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();

    if (existingDb) {
      return { job: existingDb as BackgroundJobRecord, deduplicated: true };
    }

    for (const memJob of memoryJobs.values()) {
      if (
        memJob.organization_id === actor.organizationId &&
        memJob.idempotency_key === input.idempotencyKey
      ) {
        return { job: memJob, deduplicated: true };
      }
    }
  }

  const nowIso = new Date().toISOString();
  const initialRecord: BackgroundJobRecord = {
    id: crypto.randomUUID(),
    organization_id: actor.organizationId,
    requested_by: actor.userId,
    job_type: input.jobType,
    status: "queued",
    progress: 0,
    idempotency_key: input.idempotencyKey ?? null,
    attempts: 0,
    max_attempts: input.maxAttempts ?? 2,
    payload: input.payload as Record<string, unknown>,
    result_summary: null,
    error_message: null,
    started_at: null,
    finished_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const { data: inserted, error: insertError } = await db
    .from("background_jobs")
    .insert({
      id: initialRecord.id,
      organization_id: initialRecord.organization_id,
      requested_by: initialRecord.requested_by,
      job_type: initialRecord.job_type,
      status: initialRecord.status,
      progress: initialRecord.progress,
      idempotency_key: initialRecord.idempotency_key,
      attempts: initialRecord.attempts,
      max_attempts: initialRecord.max_attempts,
      payload: initialRecord.payload,
    })
    .select("*")
    .maybeSingle();

  let jobRecord: BackgroundJobRecord;
  const persistedToDb = Boolean(!insertError && inserted);
  if (persistedToDb) {
    jobRecord = inserted as BackgroundJobRecord;
    storeMemoryJob(jobRecord);
  } else if (!insertError || isMissingTableError(insertError)) {
    jobRecord = storeMemoryJob(initialRecord);
  } else {
    throw new Error(insertError.message);
  }

  // Only defer async execution if backed by durable DB storage; otherwise run inline
  // so serverless deployments never lose state across instances.
  if (input.runAsync && persistedToDb) {
    const runTask = async () => {
      await executeBackgroundJob({
        db,
        actor,
        job: jobRecord,
        timeoutMs,
        retryBaseDelayMs,
        customRunner,
      });
    };
    if (scheduleBackgroundWork) {
      scheduleBackgroundWork(runTask);
    } else {
      void runTask();
    }
    return { job: jobRecord, deduplicated: false };
  }

  const completed = await executeBackgroundJob({
    db,
    actor,
    job: jobRecord,
    timeoutMs,
    retryBaseDelayMs,
    customRunner,
  });
  return { job: completed, deduplicated: false };
}

export async function retryFailedBackgroundJob(params: {
  db: SupabaseClient;
  actor: AuthenticatedActor;
  jobId: string;
  timeoutMs?: number;
  retryBaseDelayMs?: number;
  customRunner?: (
    job: BackgroundJobRecord,
    attempt: number
  ) => Promise<Record<string, unknown>>;
}): Promise<BackgroundJobRecord> {
  const { db, actor, jobId, timeoutMs, retryBaseDelayMs, customRunner } = params;
  const existing = await getBackgroundJob(db, actor, jobId);
  if (!existing) {
    throw new AuthError("Background job not found", 404);
  }
  if (existing.status === "completed") {
    return existing;
  }
  if (existing.status === "running") {
    throw new Error("Background job is already running");
  }
  if (existing.job_type === "automation_batch" && !hasPermission(actor.role, "automations:manage")) {
    throw new AuthError("Your role cannot retry workflow batches", 403);
  }

  return executeBackgroundJob({
    db,
    actor,
    job: existing,
    timeoutMs,
    retryBaseDelayMs,
    customRunner,
  });
}

export function clearBackgroundJobsMemoryForTest(): void {
  memoryJobs.clear();
  activeJobExecutions.clear();
}
