/**
 * Backoff and throttling.
 *
 * Zombie requirement: retries must back off (never hammer a board that just
 * rate-limited us) and caps must be per platform, because a single global delay
 * either throttles a slow board too hard or hammers a strict one.
 */
import { describe, it, expect } from 'vitest';
import { backoffMs, shouldRetry } from '@/core/orchestration/backoff';
import { Throttle } from '@/core/orchestration/throttle';

const noJitter = () => 0.5; // maps to exactly 1.0x in our jitter formula

describe('backoffMs', () => {
  it('grows exponentially from the base', () => {
    const opts = { baseMs: 1000, factor: 2, maxMs: 60000, jitterPct: 0, random: noJitter };
    expect(backoffMs(0, opts)).toBe(1000);
    expect(backoffMs(1, opts)).toBe(2000);
    expect(backoffMs(2, opts)).toBe(4000);
    expect(backoffMs(3, opts)).toBe(8000);
  });

  it('caps at maxMs', () => {
    const opts = { baseMs: 1000, factor: 2, maxMs: 10000, jitterPct: 0, random: noJitter };
    expect(backoffMs(10, opts)).toBe(10000);
  });

  it('applies bounded jitter', () => {
    const low = backoffMs(2, { baseMs: 1000, factor: 2, maxMs: 60000, jitterPct: 0.25, random: () => 0 });
    const high = backoffMs(2, { baseMs: 1000, factor: 2, maxMs: 60000, jitterPct: 0.25, random: () => 1 });
    expect(low).toBe(3000);
    expect(high).toBe(5000);
  });

  it('never returns a negative or zero delay', () => {
    expect(backoffMs(0, { baseMs: 0, factor: 2, maxMs: 1000, jitterPct: 0.5, random: () => 0 })).toBeGreaterThan(0);
  });

  it('is monotonic in attempt number', () => {
    const opts = { baseMs: 500, factor: 2, maxMs: 60000, jitterPct: 0, random: noJitter };
    for (let a = 0; a < 6; a += 1) {
      expect(backoffMs(a + 1, opts)).toBeGreaterThanOrEqual(backoffMs(a, opts));
    }
  });
});

describe('shouldRetry', () => {
  it('retries transient failures', () => {
    for (const s of ['FAILED', 'RATE_LIMITED', 'NETWORK_ERROR'] as const) {
      expect(shouldRetry(s, 0), s).toBe(true);
    }
  });

  it('never retries a captcha or a terminal state', () => {
    for (const s of ['CAPTCHA_REQUIRED', 'SUBMITTED', 'ALREADY_APPLIED', 'INELIGIBLE', 'JOB_CLOSED'] as const) {
      expect(shouldRetry(s, 0), s).toBe(false);
    }
  });

  it('gives up after the attempt ceiling', () => {
    expect(shouldRetry('FAILED', 4, 5)).toBe(true);
    expect(shouldRetry('FAILED', 5, 5)).toBe(false);
  });

  it('does not retry an ambiguous submission outcome blindly', () => {
    expect(shouldRetry('UNKNOWN_RESULT', 0)).toBe(false);
  });
});

describe('Throttle', () => {
  const limits = { maxPerHour: 3, maxPerDay: 5, minDelayMs: 1000, jitterPct: 0 };

  it('allows work until the hourly ceiling', () => {
    const t = new Throttle(limits);
    expect(t.canRun(0)).toBe(true);
    t.record(0);
    t.record(1000);
    t.record(2000);
    expect(t.canRun(3000)).toBe(false);
  });

  it('frees capacity when the window slides', () => {
    const t = new Throttle(limits);
    t.record(0);
    t.record(1000);
    t.record(2000);
    expect(t.canRun(3_600_001)).toBe(true);
  });

  it('enforces the daily ceiling independently', () => {
    const t = new Throttle({ maxPerHour: 100, maxPerDay: 2, minDelayMs: 0, jitterPct: 0 });
    t.record(0);
    t.record(1000);
    expect(t.canRun(2000)).toBe(false);
    expect(t.canRun(86_400_001)).toBe(true);
  });

  it('returns null delay before the minimum interval has elapsed', () => {
    const t = new Throttle(limits);
    t.record(0);
    expect(t.nextDelayMs(0)).toBe(1000);
    expect(t.nextDelayMs(1000)).toBe(0);
  });

  it('applies jitter within bounds', () => {
    const t = new Throttle({ ...limits, jitterPct: 0.25 });
    t.record(0);
    const d = t.nextDelayMs(0, () => 1);
    expect(d).toBeGreaterThanOrEqual(1000);
    expect(d).toBeLessThanOrEqual(1250);
  });

  it('seeds from persisted history so a restart does not reset the cap', () => {
    const t = new Throttle(limits);
    t.seed([0, 1000, 2000]);
    expect(t.canRun(3000)).toBe(false);
  });

  it('ignores stale history when seeding', () => {
    const t = new Throttle(limits);
    t.seed([0, 1000, 2000]);
    expect(t.canRun(3_600_002)).toBe(true);
  });

  it('reports remaining capacity for the UI', () => {
    const t = new Throttle(limits);
    t.record(0);
    expect(t.remainingHour(500)).toBe(2);
    expect(t.remainingDay(500)).toBe(4);
  });
});
