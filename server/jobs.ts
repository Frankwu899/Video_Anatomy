import type { Job, JobStatus } from '../shared/types.ts';
import { newId, now, q } from './db.ts';

/**
 * Long-running work (recognition, analysis, generation, rendering) runs as a
 * job the user can watch and stop. Jobs never restart on their own: after a
 * crash or restart they are marked `interrupted` and wait for an explicit retry.
 */

export class StoppedError extends Error {
  constructor() {
    super('Stopped');
  }
}

export interface JobContext {
  job: Job;
  signal: AbortSignal;
  progress(fraction: number, message?: string): void;
  setMeta(meta: Record<string, unknown>): void;
  /** Throws StoppedError once the user pressed Stop. Call between paid steps. */
  check(): void;
}

const controllers = new Map<string, AbortController>();
const running = new Map<string, Promise<void>>();

export function startJob(
  spec: { projectId: string | null; type: string; targetId?: string | null; label: string; meta?: Record<string, unknown> },
  work: (ctx: JobContext) => Promise<JobStatus | void>,
  hooks: { onSettled?: (status: JobStatus, error: string | null) => void } = {},
): Job {
  const job: Job = {
    id: newId('job'),
    projectId: spec.projectId,
    type: spec.type,
    targetId: spec.targetId ?? null,
    label: spec.label,
    status: 'processing',
    progress: 0,
    message: '',
    error: null,
    meta: spec.meta ?? {},
    createdAt: now(),
    updatedAt: now(),
  };
  q.insert('jobs', job);
  const controller = new AbortController();
  controllers.set(job.id, controller);

  const ctx: JobContext = {
    job,
    signal: controller.signal,
    progress(fraction, message) {
      job.progress = Math.max(0, Math.min(1, fraction));
      if (message !== undefined) job.message = message;
      q.update('jobs', job.id, { progress: job.progress, message: job.message, updatedAt: now() });
    },
    setMeta(meta) {
      job.meta = { ...job.meta, ...meta };
      q.update('jobs', job.id, { meta: job.meta, updatedAt: now() });
    },
    check() {
      if (controller.signal.aborted) throw new StoppedError();
    },
  };

  const promise = (async () => {
    let status: JobStatus = 'completed';
    let error: string | null = null;
    try {
      status = (await work(ctx)) ?? 'completed';
      if (controller.signal.aborted && status === 'completed') status = 'stopped';
    } catch (err) {
      if (controller.signal.aborted || err instanceof StoppedError) status = 'stopped';
      else {
        status = 'failed';
        error = plainError(err);
      }
    }
    q.update('jobs', job.id, {
      status,
      error,
      progress: status === 'completed' ? 1 : job.progress,
      meta: job.meta,
      updatedAt: now(),
    });
    controllers.delete(job.id);
    running.delete(job.id);
    try {
      hooks.onSettled?.(status, error);
    } catch {
      /* settle hooks must never crash the server */
    }
  })();
  running.set(job.id, promise);
  return job;
}

export function stopJob(id: string) {
  controllers.get(id)?.abort();
}

export function stopJobsFor(targetId: string) {
  for (const job of q.all<Job>(`SELECT * FROM jobs WHERE target_id = ? AND status = 'processing'`, targetId)) stopJob(job.id);
}

export function isRunning(type: string, targetId: string) {
  return q
    .all<Job>(`SELECT * FROM jobs WHERE type = ? AND target_id = ? AND status = 'processing'`, type, targetId)
    .some((j) => controllers.has(j.id));
}

/** For tests: wait until a job has settled. */
export async function waitForJob(id: string) {
  await running.get(id);
  return q.byId<Job>('jobs', id)!;
}

export async function waitForAllJobs() {
  await Promise.all([...running.values()]);
}

/** Startup recovery — nothing is replayed silently (PRD §8). */
export function markInterrupted() {
  const t = now();
  q.run(`UPDATE jobs SET status = 'interrupted', updated_at = ? WHERE status IN ('queued','processing')`, t);
  q.run(`UPDATE rec_tasks SET status = 'interrupted', updated_at = ? WHERE status IN ('queued','processing')`, t);
  q.run(`UPDATE messages SET status = 'interrupted' WHERE status = 'pending'`);
  q.run(`UPDATE analyses SET status = 'interrupted' WHERE status = 'processing'`);
  q.run(`UPDATE generations SET status = 'interrupted' WHERE status IN ('queued','processing')`);
  q.run(`UPDATE drafts SET status = 'interrupted' WHERE status = 'processing'`);
  q.run(`UPDATE discovery_runs SET status = 'interrupted' WHERE status = 'processing'`);
  q.run(`UPDATE candidates SET status = 'candidate' WHERE status = 'acquiring'`);
  q.run(`UPDATE acquisitions SET status = 'stopped', note = 'Interrupted when the app closed', updated_at = ? WHERE status IN ('queued','downloading')`, t);
  q.run(`UPDATE video_analyses SET status = 'interrupted' WHERE status = 'processing'`);
  q.run(`UPDATE blueprints SET status = 'interrupted' WHERE status = 'processing'`);
}

/** Plain-language error text. Never includes credentials or request bodies. */
export function plainError(err: unknown): string {
  const anyErr = err as { status?: number; code?: string; message?: string; recovery?: string };
  const status = anyErr?.status;
  if (status === 401) return 'The AI provider rejected the API key. Check the key in Settings.';
  if (status === 429) return 'The AI provider is rate-limiting or the account is out of quota. Wait a moment, or check billing with the provider.';
  if (status === 404 && /model/i.test(anyErr?.message ?? '')) return 'The configured model is not available to this API key. Choose another model in Settings.';
  if (anyErr?.code === 'ENOTFOUND' || anyErr?.code === 'ECONNREFUSED' || /fetch failed|Connection error|network/i.test(anyErr?.message ?? ''))
    return 'Could not reach the service. This step needs an internet connection.';
  const message = String(anyErr?.message ?? err ?? 'Unknown error').replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-…');
  return message.length > 400 ? `${message.slice(0, 400)}…` : message;
}
