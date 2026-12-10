import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createDb, type AutoApplyDB } from '@/core/database/db';
import { findDuplicate, describeVerdict } from '@/core/dedupe/dedupe';
import { canonicalUrl, jobFingerprint } from '@/core/dedupe/normalize';
import type { Application } from '@/core/schemas/application';

let db: AutoApplyDB;

const makeApp = (over: Partial<Application> & Pick<Application, 'id'>): Application => ({
  jobId: 'job-1',
  platform: 'ziprecruiter',
  platformJobId: '1',
  title: 'AI Engineer',
  company: 'Acme',
  companyNorm: 'acme',
  titleNorm: 'ai engineer',
  url: 'https://example.com/j/1',
  applyUrl: 'https://example.com/j/1',
  fingerprint: 'abcdef0123456789',
  state: 'SUBMITTED',
  blockReason: null,
  reason: '',
  resumeId: null,
  resumeVersionId: null,
  coverLetterText: '',
  answersUsed: [],
  confirmationId: '',
  confirmationEvidence: '',
  attempts: 1,
  dryRun: false,
  sessionId: null,
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
  submittedAt: '2026-12-06T00:00:00.000Z',
  reconciledAt: null,
  ...over,
});

beforeEach(async () => {
  db = createDb(`test-dedupe-${Math.random().toString(36).slice(2)}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describe('findDuplicate — five layers', () => {
  it('layer 1: matches platform + platformJobId', async () => {
    await db.applications.put(
      makeApp({ id: 'a1', platform: 'ziprecruiter', platformJobId: '99', url: 'https://x/1', applyUrl: 'https://x/1' }),
    );
    const v = await findDuplicate(db, { platform: 'ziprecruiter', platformJobId: '99' });
    expect(v).toMatchObject({ duplicate: true, layer: 'platform_job_id', permanent: true });
  });

  it('layer 2: matches the canonical URL when the id differs (syndicated posting)', async () => {
    const url = 'https://wellfound.com/jobs/123?lk=rotating-token';
    await db.applications.put(
      makeApp({ id: 'a2', platform: 'wellfound', platformJobId: '123', url: canonicalUrl(url), applyUrl: canonicalUrl(url) }),
    );
    const v = await findDuplicate(db, {
      platform: 'wellfound',
      platformJobId: '999',
      applyUrl: 'https://wellfound.com/jobs/123',
    });
    expect(v).toMatchObject({ duplicate: true, layer: 'canonical_url' });
  });

  it('layer 3: matches normalised company + title', async () => {
    await db.applications.put(
      makeApp({
        id: 'a3',
        platform: 'other',
        platformJobId: 'zz',
        company: 'Acme Inc',
        companyNorm: 'acme',
        title: 'AI Engineer',
        titleNorm: 'ai engineer',
        url: 'https://a/1',
        applyUrl: 'https://a/1',
      }),
    );
    const v = await findDuplicate(db, {
      platform: 'different-board',
      platformJobId: 'new',
      company: 'ACME, LLC',
      title: 'ai engineer',
      applyUrl: 'https://b/2',
    });
    expect(v).toMatchObject({ duplicate: true, layer: 'company_title' });
  });

  it('layer 4: falls back to the fingerprint when stored norms disagree', async () => {
    // Realistic for imported legacy rows whose norms were never computed.
    const company = 'Fingerprint Systems';
    const title = 'Staff Engineer';
    await db.applications.put(
      makeApp({
        id: 'a4',
        platform: 'x',
        platformJobId: 'x1',
        company,
        companyNorm: 'legacy-norm-missing',
        title,
        titleNorm: 'legacy-norm-missing',
        fingerprint: jobFingerprint(company, title),
        url: 'https://c/1',
        applyUrl: 'https://c/1',
      }),
    );
    const v = await findDuplicate(db, {
      platform: 'y',
      platformJobId: 'y1',
      company,
      title,
      applyUrl: 'https://c/2',
    });
    expect(v).toMatchObject({ duplicate: true, layer: 'fingerprint' });
  });

  it('returns not-duplicate for a genuinely new job', async () => {
    await db.applications.put(makeApp({ id: 'a5' }));
    const v = await findDuplicate(db, {
      platform: 'ziprecruiter',
      platformJobId: 'brand-new',
      company: 'Different Co',
      title: 'Data Scientist',
      applyUrl: 'https://elsewhere/1',
    });
    expect(v).toEqual({ duplicate: false });
  });

  it('marks a previously failed attempt as non-permanent, so it can retry', async () => {
    await db.applications.put(
      makeApp({ id: 'a6', platformJobId: 'f1', state: 'FAILED', submittedAt: null }),
    );
    const v = await findDuplicate(db, { platform: 'ziprecruiter', platformJobId: 'f1' });
    expect(v).toMatchObject({ duplicate: true, permanent: false });
  });

  it('marks UNKNOWN_RESULT as non-permanent so reconciliation can proceed', async () => {
    await db.applications.put(
      makeApp({ id: 'a7', platformJobId: 'u1', state: 'UNKNOWN_RESULT', submittedAt: null }),
    );
    const v = await findDuplicate(db, { platform: 'ziprecruiter', platformJobId: 'u1' });
    expect(v).toMatchObject({ duplicate: true, permanent: false });
  });

  it('does not duplicate-match on a trivially short company or title', async () => {
    await db.applications.put(
      makeApp({ id: 'a8', platform: 'p', platformJobId: 'p1', companyNorm: 'q', titleNorm: 'ai' }),
    );
    const v = await findDuplicate(db, { platform: 'q', platformJobId: 'q1', company: 'Q', title: 'AI', applyUrl: 'https://z/1' });
    expect(v.duplicate).toBe(false);
  });
});

describe('describeVerdict', () => {
  it('explains the match in user-facing terms', () => {
    expect(describeVerdict({ duplicate: false })).toBe('new');
    expect(
      describeVerdict({ duplicate: true, layer: 'platform_job_id', applicationId: 'x', state: 'SUBMITTED', permanent: true }),
    ).toContain('SUBMITTED');
  });
});
