/**
 * Worker loop, crash recovery, and the global stop.
 *
 * The worker takes an injected handler so the loop can be tested without a
 * browser. Phase 5 supplies the real handlers; everything here is about the
 * guarantees: one failing job must not stop the batch, a crash must be
 * recoverable, and anything that reached a submit must reconcile rather than
 * retry.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createDb, type AutoApplyDB } from '@/core/database/db';
import { runWorker, type WorkerOutcome, type WorkerContext } from '@/core/orchestration/worker';
import { recover } from '@/core/orchestration/recovery';
import { panicStop, clearPanic, isPanicked } from '@/core/orchestration/session';
import { enqueue, queueDepth, claimNext, release } from '@/core/orchestration/queue';
import { backoffMs } from '@/core/orchestration/backoff';
import type { Application, QueueItem } from '@/core/schemas/application';

const T0 = '2026-12-10T10:00:00.000Z';
const PIPE = ['FORM_FILLING', 'VALIDATING', 'READY_TO_SUBMIT', 'SUBMISSION_PENDING', 'CONFIRMATION_CHECK'] as const;

let db: AutoApplyDB;

const app = (over: Partial<Application> & Pick<Application, 'id'>): Application => ({
  jobId: 'job-1',
  platform: 'ziprecruiter',
  platformJobId: '1',
  title: 'AI Engineer',
  company: 'Acme',
  companyNorm: 'acme',
  titleNorm: 'ai engineer',
  url: 'https://x/1',
  applyUrl: 'https://x/1',
  fingerprint: 'abcdef0123456789',
  state: 'QUEUED',
  blockReason: null,
  reason: '',
  resumeId: null,
  resumeVersionId: null,
  coverLetterText: '',
  answersUsed: [],
  confirmationId: '',
  confirmationEvidence: '',
  attempts: 0,
  dryRun: false,
  sessionId: null,
  createdAt: T0,
  updatedAt: T0,
  submittedAt: null,
  reconciledAt: null,
  ...over,
});

beforeEach(async () => {
  db = createDb(`test-worker-${Math.random().toString(36).slice(2)}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

const submitHandler = () =>
  async (_item: QueueItem, ctx: WorkerContext): Promise<WorkerOutcome> => {
    for (const s of PIPE) await ctx.step(s);
    await ctx.step('SUBMITTED', { evidence: 'Thank you for applying' });
    return { kind: 'done' };
  };

describe('runWorker', () => {
  it('drains the queue for its platform and records submissions', async () => {
    for (const id of ['w1', 'w2']) {
      await db.applications.put(app({ id, platformJobId: id }));
      await enqueue(db, { applicationId: id, jobId: 'j', platform: 'ziprecruiter', at: T0 });
    }

    const report = await runWorker(db, {
      platform: 'ziprecruiter',
      handler: submitHandler(),
      at: T0,
    });

    expect(report.processed).toBe(2);
    expect(report.submitted).toBe(2);
    expect(await queueDepth(db)).toBe(0);
    expect((await db.applications.get('w1'))?.state).toBe('SUBMITTED');
  });

  it('writes a full event chain per application', async () => {
    await db.applications.put(app({ id: 'w3' }));
    await enqueue(db, { applicationId: 'w3', jobId: 'j', platform: 'ziprecruiter', at: T0 });
    await runWorker(db, { platform: 'ziprecruiter', handler: submitHandler(), at: T0 });

    const events = (await db.applicationEvents.where('applicationId').equals('w3').toArray()).sort(
      (a, b) => a.seq - b.seq,
    );
    expect(events.map((e) => e.to)).toEqual(['PREPARING', ...PIPE, 'SUBMITTED']);
  });

  it('isolates a failing job: it fails, the batch continues', async () => {
    for (const id of ['f1', 'f2']) {
      await db.applications.put(app({ id, platformJobId: id }));
      await enqueue(db, { applicationId: id, jobId: 'j', platform: 'ziprecruiter', at: T0 });
    }

    let calls = 0;
    const report = await runWorker(db, {
      platform: 'ziprecruiter',
      at: T0,
      handler: async (item, ctx) => {
        calls += 1;
        if (calls === 1) throw new Error('selector not found');
        for (const s of PIPE) await ctx.step(s);
        await ctx.step('SUBMITTED', { evidence: `ok ${item.applicationId}` });
        return { kind: 'done' };
      },
    });

    expect(report.processed).toBe(2);
    expect(report.failed).toBe(1);
    // The second job still ran and completed.
    expect((await db.applications.get('f2'))?.state).toBe('SUBMITTED');
    expect(report.errors.length).toBe(1);
  });

  it('requeues a failed job with a backoff instead of dropping it', async () => {
    await db.applications.put(app({ id: 'f3' }));
    await enqueue(db, { applicationId: 'f3', jobId: 'j', platform: 'ziprecruiter', at: T0 });

    await runWorker(db, {
      platform: 'ziprecruiter',
      at: T0,
      handler: async () => {
        throw new Error('timeout');
      },
    });

    const items = await db.queue.toArray();
    expect(items).toHaveLength(1);
    expect(items[0].state).toBe('QUEUED');
    expect(items[0].notBefore > T0).toBe(true);
    expect(items[0].lastError).toContain('timeout');
    expect((await db.applications.get('f3'))?.state).toBe('FAILED');
  });

  it('honours a stop signal without claiming more work', async () => {
    for (const id of ['s1', 's2']) {
      await db.applications.put(app({ id, platformJobId: id }));
      await enqueue(db, { applicationId: id, jobId: 'j', platform: 'ziprecruiter', at: T0 });
    }
    let stopped = false;
    const report = await runWorker(db, {
      platform: 'ziprecruiter',
      at: T0,
      handler: async (_item, ctx) => {
        for (const s of PIPE) await ctx.step(s);
        await ctx.step('SUBMITTED', { evidence: 'ok' });
        stopped = true; // simulate the user hitting stop mid-batch
        return { kind: 'done' };
      },
      isStopped: () => stopped,
    });
    expect(report.processed).toBe(1);
    expect(report.stopReason).toBe('stopped');
    expect(await queueDepth(db)).toBe(1);
  });

  it('refuses to start while the panic stop is engaged', async () => {
    await db.applications.put(app({ id: 'p1' }));
    await enqueue(db, { applicationId: 'p1', jobId: 'j', platform: 'ziprecruiter', at: T0 });
    await panicStop(db, { at: T0, reason: 'user pressed stop' });

    const report = await runWorker(db, { platform: 'ziprecruiter', at: T0, handler: submitHandler() });
    expect(report.processed).toBe(0);
    expect(report.stopReason).toBe('panic');
    expect(await queueDepth(db)).toBe(1);
  });

  it('stops when the throttle refuses more work', async () => {
    await db.applications.put(app({ id: 't1' }));
    await enqueue(db, { applicationId: 't1', jobId: 'j', platform: 'ziprecruiter', at: T0 });

    const report = await runWorker(db, {
      platform: 'ziprecruiter',
      at: T0,
      handler: submitHandler(),
      throttle: {
        canRun: () => false,
        record: () => {},
        nextDelayMs: () => 1000,
      } as never,
    });
    expect(report.processed).toBe(0);
    expect(report.stopReason).toBe('throttled');
    expect(await queueDepth(db)).toBe(1);
  });

  it('marks a needs-user outcome and removes it from the queue', async () => {
    await db.applications.put(app({ id: 'n1' }));
    await enqueue(db, { applicationId: 'n1', jobId: 'j', platform: 'ziprecruiter', at: T0 });

    await runWorker(db, {
      platform: 'ziprecruiter',
      at: T0,
      handler: async (_i, ctx) => {
        await ctx.step('FORM_FILLING');
        return { kind: 'needsUser', reason: 'unknown question', blockReason: 'UNANSWERED_REQUIRED_QUESTION' };
      },
    });

    const stored = await db.applications.get('n1');
    expect(stored?.state).toBe('NEEDS_USER');
    expect(stored?.blockReason).toBe('UNANSWERED_REQUIRED_QUESTION');
    expect(await queueDepth(db)).toBe(0);
  });

  it('refuses to let a dry-run worker reach SUBMITTED', async () => {
    await db.applications.put(app({ id: 'd1', dryRun: true }));
    await enqueue(db, { applicationId: 'd1', jobId: 'j', platform: 'ziprecruiter', at: T0 });

    const report = await runWorker(db, {
      platform: 'ziprecruiter',
      at: T0,
      dryRun: true,
      handler: async (_i, ctx) => {
        for (const s of [...PIPE, 'SUBMITTED' as const]) await ctx.step(s);
        return { kind: 'done' };
      },
    });

    expect(report.submitted).toBe(0);
    expect((await db.applications.get('d1'))?.state).not.toBe('SUBMITTED');
  });

  it('does not touch another platform queue', async () => {
    await db.applications.put(app({ id: 'z1', platform: 'ziprecruiter', platformJobId: 'z1' }));
    await db.applications.put(app({ id: 'z2', platform: 'wellfound', platformJobId: 'z2' }));
    await enqueue(db, { applicationId: 'z1', jobId: 'j', platform: 'ziprecruiter', at: T0 });
    await enqueue(db, { applicationId: 'z2', jobId: 'j', platform: 'wellfound', at: T0 });

    await runWorker(db, { platform: 'ziprecruiter', at: T0, handler: submitHandler() });
    expect((await db.applications.get('z2'))?.state).toBe('QUEUED');
    expect(await queueDepth(db, 'wellfound')).toBe(1);
  });

  it('respects maxItems', async () => {
    for (const id of ['m1', 'm2', 'm3']) {
      await db.applications.put(app({ id, platformJobId: id }));
      await enqueue(db, { applicationId: id, jobId: 'j', platform: 'ziprecruiter', at: T0 });
    }
    const report = await runWorker(db, {
      platform: 'ziprecruiter',
      at: T0,
      handler: submitHandler(),
      maxItems: 2,
    });
    expect(report.processed).toBe(2);
  });
});

describe('recover', () => {
  const staleAt = '2026-12-10T09:00:00.000Z';

  it('requeues work abandoned before submission', async () => {
    await db.applications.put(app({ id: 'r1', state: 'FORM_FILLING', updatedAt: staleAt }));
    await enqueue(db, { applicationId: 'r1', jobId: 'j', platform: 'ziprecruiter', at: staleAt });
    const item = await claimNext(db, { at: staleAt });
    expect(item?.state).toBe('PREPARING');

    const report = await recover(db, { now: T0, staleAfterMs: 5 * 60 * 1000 });
    expect(report.requeued).toBe(1);
    expect((await db.queue.toArray())[0].state).toBe('QUEUED');
  });

  it('marks an abandoned submit as UNKNOWN_RESULT and never retries it', async () => {
    await db.applications.put(app({ id: 'r2', state: 'CONFIRMATION_CHECK', updatedAt: staleAt }));
    await enqueue(db, { applicationId: 'r2', jobId: 'j', platform: 'ziprecruiter', at: staleAt });
    // Simulate a worker dying after it clicked submit.
    const items = await db.queue.toArray();
    await db.queue.put({ ...items[0], state: 'CONFIRMATION_CHECK' });

    const report = await recover(db, { now: T0, staleAfterMs: 5 * 60 * 1000 });
    expect(report.needsReconciliation).toBe(1);
    expect((await db.applications.get('r2'))?.state).toBe('UNKNOWN_RESULT');
    expect(await queueDepth(db)).toBe(0);
  });

  it('leaves recent in-flight work alone', async () => {
    await db.applications.put(app({ id: 'r3', state: 'FORM_FILLING', updatedAt: T0 }));
    await enqueue(db, { applicationId: 'r3', jobId: 'j', platform: 'ziprecruiter', at: T0 });
    await claimNext(db, { at: T0 });

    const report = await recover(db, { now: T0, staleAfterMs: 5 * 60 * 1000 });
    expect(report.requeued).toBe(0);
    expect((await db.queue.toArray())[0].state).toBe('PREPARING');
  });
});

describe('panic stop', () => {
  it('is off by default', async () => {
    expect(await isPanicked(db)).toBe(false);
  });

  it('records the stop with a timestamp and reason', async () => {
    await panicStop(db, { at: T0, reason: 'user pressed stop' });
    expect(await isPanicked(db)).toBe(true);
    const state = await db.meta.get('panic');
    expect(state?.value).toContain('user pressed stop');
  });

  it('can be cleared explicitly', async () => {
    await panicStop(db, { at: T0, reason: 'x' });
    await clearPanic(db);
    expect(await isPanicked(db)).toBe(false);
  });
});

describe('backoff integration', () => {
  it('uses a realistic, bounded delay for the first retry', () => {
    const d = backoffMs(0, { baseMs: 2000, jitterPct: 0 });
    expect(d).toBe(2000);
  });
});
