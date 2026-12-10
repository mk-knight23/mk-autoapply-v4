/**
 * Crash recovery.
 *
 * Two very different cases, and conflating them double-applies:
 *
 *  - Abandoned **before** a submit was attempted → safe to requeue.
 *  - Abandoned **during or after** a submit → the application may exist on the
 *    platform. Mark UNKNOWN_RESULT and require reconciliation.
 *
 * A worker can be killed at any point by service-worker eviction, so this runs
 * on every alarm tick and on startup.
 */
import type { AutoApplyDB } from '../database/db';
import { inFlight } from './queue';
import { transition } from './transition';
import type { ApplicationState } from '../schemas/application';

/** States where a submit may already have reached the platform. */
const SUBMIT_ATTEMPTED = new Set<string>([
  'SUBMISSION_PENDING',
  'CONFIRMATION_CHECK',
]);

export interface RecoveryOptions {
  now?: string;
  /** How long an item may sit in flight before it is considered abandoned. */
  staleAfterMs?: number;
}

export interface RecoveryReport {
  requeued: number;
  needsReconciliation: number;
  orphaned: number;
  touched: string[];
}

export async function recover(
  db: AutoApplyDB,
  opts: RecoveryOptions = {},
): Promise<RecoveryReport> {
  const now = opts.now ?? new Date().toISOString();
  const nowMs = Date.parse(now);
  const staleAfterMs = opts.staleAfterMs ?? 5 * 60 * 1000;

  const report: RecoveryReport = { requeued: 0, needsReconciliation: 0, orphaned: 0, touched: [] };

  for (const item of await inFlight(db)) {
    const application = await db.applications.get(item.applicationId);

    if (!application) {
      await db.queue.delete(item.id);
      report.orphaned += 1;
      continue;
    }

    const updatedMs = Date.parse(application.updatedAt);
    if (!Number.isFinite(updatedMs)) continue;
    if (nowMs - updatedMs < staleAfterMs) continue;

    if (SUBMIT_ATTEMPTED.has(item.state)) {
      // Walk forward legally to UNKNOWN_RESULT rather than jumping states.
      let current = application.state as ApplicationState;
      if (current === 'SUBMISSION_PENDING') {
        current = (await transition(db, application.id, 'CONFIRMATION_CHECK', {
          at: now,
          reason: 'recovery: submit was in flight when the worker stopped',
        })).application.state as ApplicationState;
      }
      if (current === 'CONFIRMATION_CHECK') {
        await transition(db, application.id, 'UNKNOWN_RESULT', {
          at: now,
          reason: 'recovery: outcome unknown after interruption — reconcile before retrying',
        });
      }
      await db.queue.delete(item.id);
      report.needsReconciliation += 1;
      report.touched.push(application.id);
      continue;
    }

    await db.queue.put({ ...item, state: 'QUEUED', notBefore: now });
    report.requeued += 1;
    report.touched.push(application.id);
  }

  return report;
}
