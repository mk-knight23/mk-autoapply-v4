/**
 * Orchestration: durable state transitions and the queue.
 *
 * Every state change goes through `transition()`, which enforces the machine and
 * writes the application + its audit event in one transaction. Nothing else may
 * touch `application.state`.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createDb, type AutoApplyDB } from '@/core/database/db';
import { transition, IllegalTransitionError } from '@/core/orchestration/transition';
import {
  claimNext,
  complete,
  enqueue,
  queueDepth,
  release,
} from '@/core/orchestration/queue';
import type { Application } from '@/core/schemas/application';

const T0 = '2026-12-10T10:00:00.000Z';
const T1 = '2026-12-10T10:01:00.000Z';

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
  state: 'DISCOVERED',
  blockReason: null,
  reason: '',
  resumeId: null,
  resumeVersionId: null,
  coverLetterText: '',
  answersUsed: [],
  confirmationId: '',
  confirmationEvidence: '',
  attempts: 0,
  dryRun: true,
  sessionId: null,
  createdAt: T0,
  updatedAt: T0,
  submittedAt: null,
  reconciledAt: null,
  ...over,
});

beforeEach(async () => {
  db = createDb(`test-orch-${Math.random().toString(36).slice(2)}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describe('transition', () => {
  it('applies a legal step and records an event', async () => {
    await db.applications.put(app({ id: 'a1' }));
    const { application, event } = await transition(db, 'a1', 'NORMALIZED', { at: T0 });

    expect(application.state).toBe('NORMALIZED');
    expect(application.updatedAt).toBe(T0);
    expect(event).toMatchObject({ applicationId: 'a1', from: 'DISCOVERED', to: 'NORMALIZED' });
    expect(await db.applicationEvents.count()).toBe(1);
  });

  it('rejects an illegal step and leaves the record untouched', async () => {
    await db.applications.put(app({ id: 'a2' }));
    await expect(transition(db, 'a2', 'SUBMITTED', { at: T0 })).rejects.toBeInstanceOf(
      IllegalTransitionError,
    );
    const stored = await db.applications.get('a2');
    expect(stored?.state).toBe('DISCOVERED');
    expect(await db.applicationEvents.count()).toBe(0);
  });

  it('rejects a transition for a missing application', async () => {
    await expect(transition(db, 'nope', 'NORMALIZED', { at: T0 })).rejects.toThrow(/not found/i);
  });

  it('stamps submittedAt only when SUBMITTED is reached', async () => {
    await db.applications.put(app({ id: 'a3', state: 'CONFIRMATION_CHECK' }));
    const { application } = await transition(db, 'a3', 'SUBMITTED', {
      at: T1,
      evidence: 'Thank you for applying',
    });
    expect(application.submittedAt).toBe(T1);
    expect(application.confirmationEvidence).toBe('Thank you for applying');
  });

  it('does not stamp submittedAt for UNKNOWN_RESULT', async () => {
    await db.applications.put(app({ id: 'a4', state: 'CONFIRMATION_CHECK' }));
    const { application } = await transition(db, 'a4', 'UNKNOWN_RESULT', { at: T1 });
    expect(application.submittedAt).toBeNull();
  });

  it('carries a block reason onto the record', async () => {
    await db.applications.put(app({ id: 'a5', state: 'ELIGIBILITY_CHECK' }));
    const { application } = await transition(db, 'a5', 'INELIGIBLE', {
      at: T1,
      blockReason: 'ROLE_MISMATCH',
      reason: 'title outside categories',
    });
    expect(application.blockReason).toBe('ROLE_MISMATCH');
    expect(application.reason).toContain('outside');
  });

  it('increments attempts on a retry path', async () => {
    await db.applications.put(app({ id: 'a6', state: 'FAILED', attempts: 0 }));
    const { application } = await transition(db, 'a6', 'RETRY_PENDING', { at: T1 });
    expect(application.attempts).toBe(1);
  });

  it('refuses to leave a terminal state', async () => {
    await db.applications.put(app({ id: 'a7', state: 'SUBMITTED' }));
    await expect(transition(db, 'a7', 'QUEUED', { at: T1 })).rejects.toBeInstanceOf(
      IllegalTransitionError,
    );
  });

  it('keeps the event chain consistent with the record state', async () => {
    await db.applications.put(app({ id: 'a8' }));
    await transition(db, 'a8', 'NORMALIZED', { at: T0 });
    await transition(db, 'a8', 'DEDUPLICATED', { at: T0 });
    const events = await db.applicationEvents.where('applicationId').equals('a8').toArray();
    events.sort((a, b) => a.seq - b.seq);
    const last = events[events.length - 1];
    const stored = await db.applications.get('a8');
    expect(last.to).toBe(stored?.state);
    expect(last.seq).toBe(2);
    expect(events).toHaveLength(2);
  });
});

describe('queue', () => {
  it('enqueues a claimable item', async () => {
    await db.applications.put(app({ id: 'q1', state: 'QUEUED' }));
    const item = await enqueue(db, { applicationId: 'q1', jobId: 'job-1', platform: 'ziprecruiter', at: T0 });
    expect(item.state).toBe('QUEUED');
    expect(await queueDepth(db)).toBe(1);
  });

  it('claims the oldest highest-priority item first', async () => {
    await db.applications.put(app({ id: 'q2a', state: 'QUEUED' }));
    await db.applications.put(app({ id: 'q2b', state: 'QUEUED' }));
    await enqueue(db, { applicationId: 'q2a', jobId: 'j', platform: 'p', at: T0, priority: 5 });
    await enqueue(db, { applicationId: 'q2b', jobId: 'j', platform: 'p', at: T1, priority: 1 });

    const first = await claimNext(db, { at: T1 });
    expect(first?.applicationId).toBe('q2b'); // priority 1 beats 5
  });

  it('breaks priority ties by enqueue time', async () => {
    await db.applications.put(app({ id: 'q3a', state: 'QUEUED' }));
    await db.applications.put(app({ id: 'q3b', state: 'QUEUED' }));
    await enqueue(db, { applicationId: 'q3a', jobId: 'j', platform: 'p', at: T0, priority: 0 });
    await enqueue(db, { applicationId: 'q3b', jobId: 'j', platform: 'p', at: T1, priority: 0 });
    const first = await claimNext(db, { at: T1 });
    expect(first?.applicationId).toBe('q3a');
  });

  it('does not hand out an item before its notBefore time', async () => {
    await db.applications.put(app({ id: 'q4', state: 'QUEUED' }));
    await enqueue(db, { applicationId: 'q4', jobId: 'j', platform: 'p', at: T0, delayMs: 60000 });
    expect(await claimNext(db, { at: T0 })).toBeNull();
    expect(await claimNext(db, { at: '2026-12-10T10:01:01.000Z' })).not.toBeNull();
  });

  it('claims exclusively: a claimed item is never handed out twice', async () => {
    await db.applications.put(app({ id: 'q5', state: 'QUEUED' }));
    await enqueue(db, { applicationId: 'q5', jobId: 'j', platform: 'p', at: T0 });
    const a = await claimNext(db, { at: T0 });
    const b = await claimNext(db, { at: T0 });
    expect(a).not.toBeNull();
    expect(b).toBeNull();
  });

  it('filters by platform so workers stay independent', async () => {
    await db.applications.put(app({ id: 'q6a', state: 'QUEUED', platform: 'ziprecruiter' }));
    await db.applications.put(app({ id: 'q6b', state: 'QUEUED', platform: 'wellfound' }));
    await enqueue(db, { applicationId: 'q6a', jobId: 'j', platform: 'ziprecruiter', at: T0 });
    await enqueue(db, { applicationId: 'q6b', jobId: 'j', platform: 'wellfound', at: T0 });
    const claimed = await claimNext(db, { at: T0, platform: 'wellfound' });
    expect(claimed?.platform).toBe('wellfound');
  });

  it('release returns an item with a backoff delay and counts the attempt', async () => {
    await db.applications.put(app({ id: 'q7', state: 'QUEUED' }));
    const item = await enqueue(db, { applicationId: 'q7', jobId: 'j', platform: 'p', at: T0 });
    await claimNext(db, { at: T0 });
    await release(db, item.id, { notBefore: '2026-12-10T10:05:00.000Z', lastError: 'timeout' });

    expect(await claimNext(db, { at: T0 })).toBeNull();
    const again = await claimNext(db, { at: '2026-12-10T10:05:00.000Z' });
    expect(again?.id).toBe(item.id);
    expect(again?.attempts).toBe(1);
    expect(again?.lastError).toBe('timeout');
  });

  it('complete removes the item from the queue', async () => {
    await db.applications.put(app({ id: 'q8', state: 'QUEUED' }));
    const item = await enqueue(db, { applicationId: 'q8', jobId: 'j', platform: 'p', at: T0 });
    await claimNext(db, { at: T0 });
    await complete(db, item.id);
    expect(await queueDepth(db)).toBe(0);
  });

  it('reports depth per platform and overall', async () => {
    await db.applications.put(app({ id: 'q9a', state: 'QUEUED', platform: 'a' }));
    await db.applications.put(app({ id: 'q9b', state: 'QUEUED', platform: 'b' }));
    await enqueue(db, { applicationId: 'q9a', jobId: 'j', platform: 'a', at: T0 });
    await enqueue(db, { applicationId: 'q9b', jobId: 'j', platform: 'b', at: T0 });
    expect(await queueDepth(db, 'a')).toBe(1);
    expect(await queueDepth(db)).toBe(2);
  });
});
