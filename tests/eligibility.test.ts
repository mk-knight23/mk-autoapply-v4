/**
 * Eligibility gate (spec §5, §9).
 *
 * Replaces V2's implicit "apply to everything that isn't obviously blocked" with
 * explicit, configurable filters. Two separate outcomes:
 *   - `eligible: false`  → do not queue (terminal: INELIGIBLE)
 *   - `liveBlocked: true` → queue and prepare, but never submit (dry run only)
 *
 * The profile gate is the important one: an unconfirmed profile must block live
 * submission while still allowing discovery, so the queue can be built before
 * the user has reviewed anything.
 */
import { describe, it, expect } from 'vitest';
import { evaluateEligibility, type EligibilityJob } from '@/core/intelligence/eligibility';

const job = (over: Partial<EligibilityJob> = {}): EligibilityJob => ({
  title: 'AI Engineer',
  company: 'Acme',
  location: 'Remote',
  remoteMode: 'remote',
  postedAt: null,
  platform: 'ziprecruiter',
  ...over,
});

const settings = (over: Partial<Parameters<typeof evaluateEligibility>[1]> = {}) => ({
  roleCategories: ['AI Engineer', 'Software Engineer', 'LLM Engineer'],
  locations: ['Remote', 'United States', 'India', 'United Kingdom'],
  remoteOnly: true,
  blockedCompanies: [] as string[],
  maxAgeDays: 45,
  profileConfirmed: true,
  ...over,
});

describe('evaluateEligibility — filters', () => {
  it('accepts a matching remote role', () => {
    const r = evaluateEligibility(job(), settings());
    expect(r.eligible).toBe(true);
    expect(r.blockers).toEqual([]);
  });

  it('rejects a title outside the configured role categories', () => {
    const r = evaluateEligibility(job({ title: 'Registered Nurse' }), settings());
    expect(r.eligible).toBe(false);
    expect(r.blockers).toContain('INELIGIBLE');
    expect(r.notes.join(' ')).toMatch(/role/i);
  });

  it('rejects onsite roles when remoteOnly is set', () => {
    const r = evaluateEligibility(job({ remoteMode: 'onsite' }), settings());
    expect(r.eligible).toBe(false);
  });

  it('allows hybrid roles under remoteOnly, with a note', () => {
    const r = evaluateEligibility(job({ remoteMode: 'hybrid' }), settings());
    expect(r.eligible).toBe(true);
    expect(r.notes.join(' ')).toMatch(/hybrid/i);
  });

  it('allows onsite roles when remoteOnly is off and location is permitted', () => {
    const r = evaluateEligibility(
      job({ remoteMode: 'onsite', location: 'London, United Kingdom' }),
      settings({ remoteOnly: false }),
    );
    expect(r.eligible).toBe(true);
  });

  it('rejects a location outside the permitted list', () => {
    const r = evaluateEligibility(
      job({ remoteMode: 'onsite', location: 'São Paulo, Brazil' }),
      settings({ remoteOnly: false }),
    );
    expect(r.eligible).toBe(false);
  });

  it('does not reject remote roles on location grounds', () => {
    const r = evaluateEligibility(job({ location: 'Anywhere' }), settings());
    expect(r.eligible).toBe(true);
  });

  it('rejects blocked companies', () => {
    const r = evaluateEligibility(job({ company: 'Acme Inc' }), settings({ blockedCompanies: ['acme'] }));
    expect(r.eligible).toBe(false);
    expect(r.notes.join(' ')).toMatch(/blocked/i);
  });

  it('rejects postings older than maxAgeDays', () => {
    const old = new Date(Date.now() - 90 * 86400000).toISOString();
    const r = evaluateEligibility(job({ postedAt: old }), settings({ maxAgeDays: 45 }));
    expect(r.eligible).toBe(false);
  });

  it('accepts a posting inside the age window', () => {
    const recent = new Date(Date.now() - 3 * 86400000).toISOString();
    const r = evaluateEligibility(job({ postedAt: recent }), settings({ maxAgeDays: 45 }));
    expect(r.eligible).toBe(true);
  });

  it('does not reject an undated posting', () => {
    expect(evaluateEligibility(job({ postedAt: null }), settings()).eligible).toBe(true);
  });

  it('junk-titled listings do not pass the role filter', () => {
    for (const title of ['', '   ', 'Untitled']) {
      const r = evaluateEligibility(job({ title }), settings({ roleCategories: ['AI'] }));
      expect(r.eligible, JSON.stringify(title)).toBe(false);
    }
  });
});

describe('evaluateEligibility — live gates', () => {
  it('queues but blocks live submission while the profile is unconfirmed', () => {
    const r = evaluateEligibility(job(), settings({ profileConfirmed: false }));
    expect(r.eligible).toBe(true);
    expect(r.liveBlocked).toBe(true);
    expect(r.liveBlockers).toContain('PROFILE_UNCONFIRMED');
  });

  it('does not block live submission once the profile is confirmed', () => {
    const r = evaluateEligibility(job(), settings({ profileConfirmed: true }));
    expect(r.liveBlocked).toBe(false);
    expect(r.liveBlockers).toEqual([]);
  });

  it('blocks live submission when a required answer is missing', () => {
    const r = evaluateEligibility(job(), settings(), {
      pendingQuestions: ['Are you authorized to work in the US?'],
    });
    expect(r.liveBlocked).toBe(true);
    expect(r.liveBlockers).toContain('UNANSWERED_REQUIRED_QUESTION');
  });

  it('blocks live submission when a trap was detected on the page', () => {
    const r = evaluateEligibility(job(), settings(), { trapDetected: true });
    expect(r.liveBlocked).toBe(true);
    expect(r.liveBlockers).toContain('ANTI_AUTOMATION_TRAP');
  });

  it('never reports live-blocked jobs as ineligible: they stay discoverable', () => {
    const r = evaluateEligibility(job(), settings({ profileConfirmed: false }));
    expect(r.eligible).toBe(true);
    expect(r.blockers).toEqual([]);
  });
});

describe('evaluateEligibility — determinism and reporting', () => {
  it('lists every blocker rather than stopping at the first', () => {
    const old = new Date(Date.now() - 200 * 86400000).toISOString();
    const r = evaluateEligibility(
      job({ title: 'Nurse', remoteMode: 'onsite', postedAt: old }),
      settings({ remoteOnly: true, blockedCompanies: ['acme'] }),
    );
    expect(r.blockers.length).toBeGreaterThan(1);
  });

  it('is pure: same input, same output', () => {
    const j = job();
    const s = settings();
    expect(evaluateEligibility(j, s)).toEqual(evaluateEligibility(j, s));
  });
});
