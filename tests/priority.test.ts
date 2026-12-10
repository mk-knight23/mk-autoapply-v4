/**
 * Queue priority (research-driven).
 *
 * Ordering is the cheapest lever available: the same 6,000 discovered jobs,
 * applied in a different order, produce materially different results because
 * response rate falls from 29% (within 3 days) to 17% (after day 7), and direct
 * employer applications respond at 31% against 14% for job boards.
 *
 * Fit is a dampener, not a driver — targeting narrows the pool, it does not
 * rank within it. See docs/RESEARCH_MASS_SUPPLY.md.
 */
import { describe, it, expect } from 'vitest';
import { scoreJob, type PrioritizableJob } from '@/core/intelligence/priority';

const NOW = '2026-12-10T12:00:00.000Z';
const hoursAgo = (h: number) => new Date(Date.parse(NOW) - h * 3_600_000).toISOString();

const job = (over: Partial<PrioritizableJob> = {}): PrioritizableJob => ({
  title: 'AI Engineer',
  platform: 'ats_overflow',
  atsType: 'greenhouse',
  postedAt: hoursAgo(2),
  remoteMode: 'remote',
  ...over,
});

const settings = { roleCategories: ['AI Engineer', 'LLM Engineer', 'Software Engineer'], now: NOW };

describe('recency dominates', () => {
  it('ranks a fresh posting above a week-old one, all else equal', () => {
    const fresh = scoreJob(job({ postedAt: hoursAgo(1) }), settings);
    const week = scoreJob(job({ postedAt: hoursAgo(24 * 9) }), settings);
    expect(fresh.score).toBeGreaterThan(week.score);
  });

  it('gives a steep bonus inside 72 hours', () => {
    const within = scoreJob(job({ postedAt: hoursAgo(48) }), settings);
    const after = scoreJob(job({ postedAt: hoursAgo(24 * 5) }), settings);
    expect(within.score - after.score).toBeGreaterThanOrEqual(20);
  });

  it('penalises a stale posting hard', () => {
    const stale = scoreJob(job({ postedAt: hoursAgo(24 * 40) }), settings);
    const fresh = scoreJob(job({ postedAt: hoursAgo(2) }), settings);
    expect(fresh.score - stale.score).toBeGreaterThanOrEqual(50);
  });

  it('treats an unknown posting date as neutral, ranked below fresh but above stale', () => {
    const unknown = scoreJob(job({ postedAt: null }), settings);
    const fresh = scoreJob(job({ postedAt: hoursAgo(2) }), settings);
    const stale = scoreJob(job({ postedAt: hoursAgo(24 * 40) }), settings);
    expect(unknown.score).toBeLessThan(fresh.score);
    expect(unknown.score).toBeGreaterThan(stale.score);
  });
});

describe('source quality', () => {
  it('ranks an employer ATS above a job board for identical jobs', () => {
    const ats = scoreJob(job({ platform: 'ats_overflow', atsType: 'greenhouse' }), settings);
    const board = scoreJob(job({ platform: 'ziprecruiter', atsType: 'unknown' }), settings);
    expect(ats.score).toBeGreaterThan(board.score);
  });

  it('treats discovery-only boards as the weakest source', () => {
    const linkedin = scoreJob(job({ platform: 'linkedin', atsType: 'unknown' }), settings);
    const indeed = scoreJob(job({ platform: 'indeed', atsType: 'unknown' }), settings);
    const ats = scoreJob(job({ platform: 'lever', atsType: 'lever' }), settings);
    expect(ats.score).toBeGreaterThan(linkedin.score);
    expect(ats.score).toBeGreaterThan(indeed.score);
  });

  it('explains the source component in its reasons', () => {
    const r = scoreJob(job(), settings);
    expect(r.reasons.join(' ')).toMatch(/source|ats/i);
  });
});

describe('fit', () => {
  it('penalises a title outside the configured role categories', () => {
    const fit = scoreJob(job({ title: 'AI Engineer' }), settings);
    const mismatch = scoreJob(job({ title: 'Registered Nurse' }), settings);
    expect(mismatch.score).toBeLessThan(fit.score);
  });

  it('does not reward keyword-stuffed near-misses above a clean match', () => {
    const clean = scoreJob(job({ title: 'AI Engineer' }), settings);
    const weak = scoreJob(job({ title: 'Sales Representative' }), settings);
    expect(clean.score).toBeGreaterThan(weak.score);
  });
});

describe('banding and determinism', () => {
  it('puts a fresh employer-ATS role in the hot band', () => {
    expect(scoreJob(job(), settings).band).toBe('hot');
  });

  it('puts a stale board listing in the cold band', () => {
    const r = scoreJob(job({ platform: 'indeed', atsType: 'unknown', postedAt: hoursAgo(24 * 45) }), settings);
    expect(r.band).toBe('cold');
  });

  it('is deterministic', () => {
    expect(scoreJob(job(), settings)).toEqual(scoreJob(job(), settings));
  });

  it('never returns NaN when the clock or dates are odd', () => {
    const r = scoreJob(job({ postedAt: 'not-a-date' }), settings);
    expect(Number.isFinite(r.score)).toBe(true);
  });

  it('orders a mixed batch the way the research says to work', () => {
    const batch = [
      job({ title: 'AI Engineer', platform: 'indeed', atsType: 'unknown', postedAt: hoursAgo(24 * 20) }),
      job({ title: 'AI Engineer', platform: 'ats_overflow', atsType: 'greenhouse', postedAt: hoursAgo(3) }),
      job({ title: 'AI Engineer', platform: 'ziprecruiter', atsType: 'unknown', postedAt: hoursAgo(24 * 4) }),
    ];
    const ranked = batch
      .map((j, i) => ({ i, score: scoreJob(j, settings).score }))
      .sort((a, b) => b.score - a.score)
      .map((x) => x.i);
    expect(ranked).toEqual([1, 2, 0]);
  });
});
