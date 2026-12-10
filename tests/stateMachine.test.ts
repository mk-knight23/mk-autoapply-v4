import { describe, it, expect } from 'vitest';
import {
  APPLICATION_STATE,
  IllegalTransitionError,
  allowedFrom,
  assertTransition,
  canTransition,
  isTerminal,
  type ApplicationState,
} from '@/core/schemas/application';

describe('application state machine', () => {
  it('walks the happy path end to end', () => {
    const path: ApplicationState[] = [
      'DISCOVERED',
      'NORMALIZED',
      'DEDUPLICATED',
      'ELIGIBILITY_CHECK',
      'QUEUED',
      'PREPARING',
      'FORM_FILLING',
      'VALIDATING',
      'READY_TO_SUBMIT',
      'SUBMISSION_PENDING',
      'CONFIRMATION_CHECK',
      'SUBMITTED',
    ];
    for (let i = 0; i < path.length - 1; i += 1) {
      expect(canTransition(path[i], path[i + 1]), `${path[i]} -> ${path[i + 1]}`).toBe(true);
    }
  });

  it('never allows SUBMITTED without a confirmation check', () => {
    // The core safety property: a clicked submit button is not a submission.
    for (const from of APPLICATION_STATE) {
      if (from === 'CONFIRMATION_CHECK' || from === 'UNKNOWN_RESULT') continue;
      expect(canTransition(from, 'SUBMITTED'), `${from} -> SUBMITTED`).toBe(false);
    }
  });

  it('reaches SUBMITTED from CONFIRMATION_CHECK', () => {
    expect(canTransition('CONFIRMATION_CHECK', 'SUBMITTED')).toBe(true);
  });

  it('keeps ambiguous outcomes reconciliable instead of retrying blindly', () => {
    expect(canTransition('CONFIRMATION_CHECK', 'UNKNOWN_RESULT')).toBe(true);
    expect(canTransition('UNKNOWN_RESULT', 'SUBMITTED')).toBe(true);
    expect(canTransition('UNKNOWN_RESULT', 'RETRY_PENDING')).toBe(true);
    expect(canTransition('UNKNOWN_RESULT', 'ALREADY_APPLIED')).toBe(true);
  });

  it('treats submitted, already-applied, closed and ineligible as terminal', () => {
    for (const s of ['SUBMITTED', 'ALREADY_APPLIED', 'JOB_CLOSED', 'INELIGIBLE'] as ApplicationState[]) {
      expect(isTerminal(s), s).toBe(true);
      expect(allowedFrom(s), s).toHaveLength(0);
    }
  });

  it('does not treat a transport failure as terminal', () => {
    expect(isTerminal('FAILED')).toBe(false);
    expect(canTransition('FAILED', 'RETRY_PENDING')).toBe(true);
    expect(canTransition('RETRY_PENDING', 'QUEUED')).toBe(true);
  });

  it('routes CAPTCHA to a human, never to a retry', () => {
    expect(canTransition('CAPTCHA_REQUIRED', 'RETRY_PENDING')).toBe(false);
    expect(canTransition('CAPTCHA_REQUIRED', 'NEEDS_USER')).toBe(true);
  });

  it('allows login expiry to resume the queue', () => {
    expect(canTransition('LOGIN_REQUIRED', 'QUEUED')).toBe(true);
  });

  it('has no self-loops', () => {
    for (const s of APPLICATION_STATE) {
      expect(canTransition(s, s), `${s} -> ${s}`).toBe(false);
    }
  });

  it('throws IllegalTransitionError with both states named', () => {
    expect(() => assertTransition('QUEUED', 'SUBMITTED')).toThrow(IllegalTransitionError);
    try {
      assertTransition('QUEUED', 'SUBMITTED');
    } catch (e) {
      expect((e as Error).message).toContain('QUEUED');
      expect((e as Error).message).toContain('SUBMITTED');
    }
  });

  it('every non-terminal state has at least one exit', () => {
    for (const s of APPLICATION_STATE) {
      if (isTerminal(s)) continue;
      expect(allowedFrom(s).length, `${s} is a dead end`).toBeGreaterThan(0);
    }
  });
});
