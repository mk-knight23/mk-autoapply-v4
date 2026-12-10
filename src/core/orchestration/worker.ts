/**
 * The worker loop.
 *
 * One worker owns exactly one platform: its own queue slice, its own throttle,
 * its own retry budget, its own error log. A worker that dies cannot take the
 * batch with it, which is the property V2 only approximated with separate OS
 * processes.
 *
 * The handler is injected. Phase 5 supplies platform adapters; this file owns the
 * guarantees:
 *   - a panic stop is checked before the first claim
 *   - a dry-run worker can never reach SUBMITTED
 *   - a thrown error fails one application, not the batch
 *   - a failed application goes back on the queue with exponential backoff
 *   - anything that reached a submit is completed, never silently retried
 */
import type { AutoApplyDB } from '../database/db';
import type { ApplicationState, QueueItem } from '../schemas/application';
import { isTerminal } from '../schemas/application';
import type { BlockReason } from '../schemas/common';
import { backoffMs, shouldRetry } from './backoff';
import { claimNext, complete, release } from './queue';
import { isPanicked } from './session';
import { transition, type TransitionOptions } from './transition';

export type WorkerOutcome =
  | { kind: 'done' }
  | { kind: 'needsUser'; reason: string; blockReason?: BlockReason }
  | { kind: 'retry'; reason: string; blockReason?: BlockReason };

export interface WorkerContext {
  applicationId: string;
  platform: string;
  dryRun: boolean;
  /** Legal, audited state advance. Throws on an illegal edge or a dry-run submit. */
  step(to: ApplicationState, opts?: TransitionOptions): Promise<void>;
}

export interface ThrottleLike {
  canRun(atMs: number): boolean;
  record(atMs: number): void;
  nextDelayMs(atMs: number, random?: () => number): number;
}

export interface WorkerOptions {
  platform: string;
  handler: (item: QueueItem, ctx: WorkerContext) => Promise<WorkerOutcome>;
  at?: string;
  now?: () => number;
  maxItems?: number;
  dryRun?: boolean;
  throttle?: ThrottleLike;
  isStopped?: () => boolean | Promise<boolean>;
  maxAttempts?: number;
  sessionId?: string | null;
}

export type StopReason = 'empty' | 'throttled' | 'stopped' | 'panic' | 'max_items' | 'error' | '';

export interface WorkerReport {
  platform: string;
  processed: number;
  submitted: number;
  failed: number;
  needsUser: number;
  unknownResult: number;
  skipped: number;
  stopReason: StopReason;
  errors: { applicationId: string; message: string }[];
}

export class DryRunSubmitError extends Error {
  constructor(applicationId: string) {
    super(`dry-run worker attempted to submit application ${applicationId}`);
    this.name = 'DryRunSubmitError';
  }
}

export async function runWorker(db: AutoApplyDB, opts: WorkerOptions): Promise<WorkerReport> {
  const platform = opts.platform;
  const at = opts.at ?? new Date().toISOString();
  const nowMs = opts.now ?? (() => Date.parse(at));
  const maxItems = opts.maxItems ?? Number.POSITIVE_INFINITY;
  const maxAttempts = opts.maxAttempts ?? 5;

  const report: WorkerReport = {
    platform,
    processed: 0,
    submitted: 0,
    failed: 0,
    needsUser: 0,
    unknownResult: 0,
    skipped: 0,
    stopReason: '',
    errors: [],
  };

  if (await isPanicked(db)) {
    report.stopReason = 'panic';
    return report;
  }

  while (report.processed < maxItems) {
    if (opts.isStopped && (await opts.isStopped())) {
      report.stopReason = 'stopped';
      break;
    }
    if (await isPanicked(db)) {
      report.stopReason = 'panic';
      break;
    }
    if (opts.throttle && !opts.throttle.canRun(nowMs())) {
      report.stopReason = 'throttled';
      break;
    }

    const item = await claimNext(db, { at: new Date(nowMs()).toISOString(), platform });
    if (!item) {
      report.stopReason = 'empty';
      break;
    }

    report.processed += 1;
    const application = await db.applications.get(item.applicationId);
    if (!application) {
      await db.queue.delete(item.id);
      report.errors.push({ applicationId: item.applicationId, message: 'application record missing' });
      continue;
    }

    const dryRun = opts.dryRun ?? application.dryRun;

    // Claiming is the start of PREPARING. Recording it keeps recovery honest:
    // a crash before the first step is visible as PREPARING, not as QUEUED.
    if (application.state === 'QUEUED') {
      await transition(db, application.id, 'PREPARING', { at, sessionId: opts.sessionId });
    }

    const ctx: WorkerContext = {
      applicationId: application.id,
      platform,
      dryRun,
      step: async (to, stepOpts = {}) => {
        if (dryRun && to === 'SUBMITTED') throw new DryRunSubmitError(application.id);
        await transition(db, application.id, to, {
          at: stepOpts.at ?? at,
          sessionId: opts.sessionId,
          ...stepOpts,
        });
        const current = await db.queue.get(item.id);
        if (current) await db.queue.put({ ...current, state: to });
      },
    };

    let outcome: WorkerOutcome;
    try {
      outcome = await opts.handler(item, ctx);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      report.errors.push({ applicationId: application.id, message });
      report.failed += 1;
      await failAndRequeue(db, item, report, message, at, maxAttempts);
      continue;
    }

    if (outcome.kind === 'needsUser') {
      await transition(db, application.id, 'NEEDS_USER', {
        at,
        reason: outcome.reason,
        blockReason: outcome.blockReason ?? 'UNKNOWN',
        sessionId: opts.sessionId,
      });
      await complete(db, item.id);
      report.needsUser += 1;
      continue;
    }

    if (outcome.kind === 'retry') {
      const message = outcome.reason;
      report.errors.push({ applicationId: application.id, message });
      report.failed += 1;
      await failAndRequeue(db, item, report, message, at, maxAttempts, outcome.blockReason);
      continue;
    }

    // kind === 'done' — the application must actually be in a settled state.
    const settled = await db.applications.get(application.id);
    const state = settled?.state as ApplicationState | undefined;

    if (!state) {
      await complete(db, item.id);
      continue;
    }

    if (state === 'SUBMITTED') {
      await complete(db, item.id);
      report.submitted += 1;
      opts.throttle?.record(nowMs());
      continue;
    }
    if (state === 'UNKNOWN_RESULT') {
      await complete(db, item.id);
      report.unknownResult += 1;
      continue;
    }
    if (isTerminal(state) || state === 'NEEDS_USER') {
      await complete(db, item.id);
      report.skipped += 1;
      continue;
    }

    // Handler claimed success without settling the application: that is a bug,
    // and it must not be recorded as a submission.
    const message = `handler returned done while application was still ${state}`;
    report.errors.push({ applicationId: application.id, message });
    report.failed += 1;
    await failAndRequeue(db, item, report, message, at, maxAttempts);
  }

  if (!report.stopReason) report.stopReason = 'max_items';
  return report;
}

async function failAndRequeue(
  db: AutoApplyDB,
  item: QueueItem,
  report: WorkerReport,
  message: string,
  at: string,
  maxAttempts: number,
  blockReason: BlockReason = 'UNKNOWN',
): Promise<void> {
  const app = await db.applications.get(item.applicationId);
  if (app && !isTerminal(app.state as ApplicationState)) {
    try {
      await transition(db, app.id, 'FAILED', { at, reason: message, blockReason });
    } catch {
      // Already in a state that cannot fail (e.g. terminal): leave it, the queue
      // item still gets released or dropped below.
    }
  }

  const attempts = item.attempts + 1;
  const retryable = shouldRetry('FAILED', item.attempts, maxAttempts);
  if (!retryable) {
    await complete(db, item.id);
    return;
  }
  const delay = backoffMs(item.attempts, { baseMs: 2000, factor: 2, maxMs: 15 * 60 * 1000 });
  await release(db, item.id, {
    notBefore: new Date(Date.parse(at) + delay).toISOString(),
    lastError: message,
  });
  void attempts;
}
