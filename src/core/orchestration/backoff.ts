/**
 * Exponential backoff with bounded jitter, and the retry policy.
 *
 * Retry policy is deliberately narrow. A CAPTCHA is never retried; an ambiguous
 * submission outcome is never retried (reconcile first, or you double-apply);
 * and a transient transport failure is always retryable, because treating a
 * timeout as a permanent rejection silently discards completed work.
 */

export interface BackoffOptions {
  baseMs?: number;
  factor?: number;
  maxMs?: number;
  jitterPct?: number;
  random?: () => number;
}

export function backoffMs(attempt: number, opts: BackoffOptions = {}): number {
  const baseMs = Math.max(0, opts.baseMs ?? 2000);
  const factor = opts.factor ?? 2;
  const maxMs = Math.max(1, opts.maxMs ?? 15 * 60 * 1000);
  const jitterPct = Math.min(0.9, Math.max(0, opts.jitterPct ?? 0.25));
  const random = opts.random ?? Math.random;

  const exponent = Math.max(0, Math.floor(attempt));
  const raw = Math.min(maxMs, baseMs * Math.pow(factor, exponent));
  // random()=0 -> 1-pct ; 0.5 -> 1.0 ; 1 -> 1+pct
  const factorJitter = 1 + jitterPct * (2 * random() - 1);
  return Math.max(1, Math.round(raw * factorJitter));
}

/** States that may be retried at all. */
const RETRYABLE = new Set(['FAILED', 'RATE_LIMITED', 'NETWORK_ERROR']);

/** Outcomes that must never be retried automatically. */
const NEVER_RETRY = new Set([
  'SUBMITTED',
  'ALREADY_APPLIED',
  'INELIGIBLE',
  'JOB_CLOSED',
  'CAPTCHA_REQUIRED',
  'UNKNOWN_RESULT',
  'ANTI_AUTOMATION_TRAP',
  'PROFILE_UNCONFIRMED',
]);

export const DEFAULT_MAX_ATTEMPTS = 5;

export function shouldRetry(state: string, attempt: number, maxAttempts = DEFAULT_MAX_ATTEMPTS): boolean {
  if (NEVER_RETRY.has(state)) return false;
  if (!RETRYABLE.has(state)) return false;
  return attempt < maxAttempts;
}
