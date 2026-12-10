/**
 * Analytics computed from the ledger (spec §14).
 *
 * Every number here comes from a query over `applications`, `jobs` and
 * `applicationEvents`. No counter is incremented as a side effect of an action,
 * because counters drift and then the one thing this class of tool has — a
 * trustworthy record — is gone.
 *
 * Discovered, attempted, submitted and confirmed are four different things and
 * are never collapsed into one "applications" figure.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createDb, type AutoApplyDB } from '@/core/database/db';
import { computeMetrics } from '@/core/orchestration/analytics';
import type { Application } from '@/core/schemas/application';
import type { Job } from '@/core/schemas/platform';

let db: AutoApplyDB;

const app = (over: Partial<Application> & Pick<Application, 'id'>): Application => ({
  jobId: 'j',
  platform: 'ziprecruiter',
  platformJobId: over.id,
  title: 'AI Engineer',
  company: 'Acme',
  companyNorm: 'acme',
  titleNorm: 'ai engineer',
  url: 'https://x/1',
  applyUrl: 'https://x/1',
  fingerprint: 'fp',
  state: 'SUBMITTED',
  blockReason: null,
  reason: '',
  resumeId: null,
  resumeVersionId: null,
  coverLetterText: '',
  answersUsed: [],
  confirmationId: '',
  confirmationEvidence: 'Thank you for applying',
  attempts: 1,
  dryRun: false,
  sessionId: null,
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
  submittedAt: '2026-12-10T09:00:00.000Z',
  reconciledAt: null,
  ...over,
});

const job = (id: string, eligible: boolean | null): Job => ({
  id,
  platform: 'ziprecruiter',
  platformJobId: id,
  atsType: 'unknown',
  title: 'AI Engineer',
  company: 'Acme',
  description: '',
  requiredSkills: [],
  experienceRequirement: '',
  employmentType: 'unknown',
  location: 'Remote',
  remoteMode: 'remote',
  salaryText: '',
  postedAt: null,
  applyUrl: `https://x/${id}`,
  sourceUrl: null,
  fingerprint: `fp${id}`,
  companyNorm: 'acme',
  titleNorm: 'ai engineer',
  discoveredAt: '2026-12-10T08:00:00.000Z',
  eligibility:
    eligible === null
      ? null
      : { eligible, blockers: [], evaluatedAt: '2026-12-10T08:00:00.000Z' },
});

beforeEach(async () => {
  db = createDb(`test-analytics-${Math.random().toString(36).slice(2)}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describe('computeMetrics', () => {
  it('separates discovered, attempted, submitted and confirmed', async () => {
    await db.jobs.bulkPut([job('j1', true), job('j2', false), job('j3', null)]);
    await db.applications.bulkPut([
      app({ id: 'a1' }), // submitted with evidence → confirmed
      app({ id: 'a2', confirmationEvidence: '', confirmationId: '' }), // submitted, unconfirmed
      app({ id: 'a3', state: 'FAILED', submittedAt: null, confirmationEvidence: '' }),
      app({ id: 'a4', state: 'UNKNOWN_RESULT', submittedAt: null, confirmationEvidence: '' }),
      app({ id: 'a5', state: 'NEEDS_USER', submittedAt: null, confirmationEvidence: '' }),
    ]);

    const m = await computeMetrics(db);
    expect(m.discovered).toBe(3);
    expect(m.eligible).toBe(1);
    expect(m.submitted).toBe(2);
    expect(m.confirmed).toBe(1);
    expect(m.unknownResult).toBe(1);
    expect(m.failed).toBe(1);
    expect(m.needsUser).toBe(1);
  });

  it('never counts a dry-run submission as submitted', async () => {
    await db.applications.put(app({ id: 'd1', dryRun: true }));
    const m = await computeMetrics(db);
    expect(m.submitted).toBe(0);
    expect(m.dryRunSkipped).toBe(1);
  });

  it('never counts UNKNOWN_RESULT as submitted', async () => {
    await db.applications.put(app({ id: 'u1', state: 'UNKNOWN_RESULT', submittedAt: null }));
    const m = await computeMetrics(db);
    expect(m.submitted).toBe(0);
    expect(m.unknownResult).toBe(1);
  });

  it('breaks down by platform without losing rows', async () => {
    await db.applications.bulkPut([
      app({ id: 'p1', platform: 'ziprecruiter' }),
      app({ id: 'p2', platform: 'ziprecruiter', state: 'FAILED', submittedAt: null }),
      app({ id: 'p3', platform: 'wellfound' }),
    ]);
    const m = await computeMetrics(db);
    expect(m.byPlatform.ziprecruiter).toMatchObject({ submitted: 1, total: 2 });
    expect(m.byPlatform.wellfound).toMatchObject({ submitted: 1, total: 1 });
    const summed = Object.values(m.byPlatform).reduce<number>((a, p) => a + p.total, 0);
    expect(summed).toBe(3);
  });

  it('buckets submissions by day', async () => {
    await db.applications.bulkPut([
      app({ id: 'b1', submittedAt: '2026-12-09T10:00:00.000Z' }),
      app({ id: 'b2', submittedAt: '2026-12-09T23:00:00.000Z' }),
      app({ id: 'b3', submittedAt: '2026-12-10T01:00:00.000Z' }),
    ]);
    const m = await computeMetrics(db);
    expect(m.byDay).toEqual([
      { date: '2026-12-09', submitted: 2 },
      { date: '2026-12-10', submitted: 1 },
    ]);
  });

  it('ranks block reasons', async () => {
    await db.applications.bulkPut([
      app({ id: 'r1', state: 'NEEDS_USER', blockReason: 'UNANSWERED_REQUIRED_QUESTION', submittedAt: null }),
      app({ id: 'r2', state: 'NEEDS_USER', blockReason: 'UNANSWERED_REQUIRED_QUESTION', submittedAt: null }),
      app({ id: 'r3', state: 'INELIGIBLE', blockReason: 'ROLE_MISMATCH', submittedAt: null }),
    ]);
    const m = await computeMetrics(db);
    expect(m.topBlockReasons[0]).toEqual({ reason: 'UNANSWERED_REQUIRED_QUESTION', count: 2 });
  });

  it('computes conversion from actual rows', async () => {
    await db.applications.bulkPut([
      app({ id: 'c1' }),
      app({ id: 'c2', state: 'FAILED', submittedAt: null }),
      app({ id: 'c3', state: 'FAILED', submittedAt: null }),
      app({ id: 'c4', state: 'FAILED', submittedAt: null }),
    ]);
    const m = await computeMetrics(db);
    expect(m.conversion.submittedPerAttempt).toBeCloseTo(0.25, 5);
  });

  it('reports zeroes on an empty database rather than NaN', async () => {
    const m = await computeMetrics(db);
    expect(m.submitted).toBe(0);
    expect(m.conversion.submittedPerAttempt).toBe(0);
    expect(m.byDay).toEqual([]);
  });

  it('matches the store contents exactly (no drift by construction)', async () => {
    await db.applications.bulkPut([app({ id: 'x1' }), app({ id: 'x2', state: 'FAILED', submittedAt: null })]);
    const m = await computeMetrics(db);
    expect(m.submitted + m.unknownResult + m.failed + m.needsUser + m.ineligible).toBe(
      await db.applications.count(),
    );
  });
});
