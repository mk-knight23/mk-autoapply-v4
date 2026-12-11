import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  REQUIRED_CONFIRMATIONS,
  confirmFacts,
  factsNeedingConfirmation,
  isProfileConfirmed,
  toAnswerFacts,
} from '@/core/intelligence/facts';
import { answerQuestion } from '@/core/intelligence/answerEngine';
import { importV2Profile, type V2Profile } from '@/core/import/v2/profile';
import type { ProfileFact } from '@/core/schemas/profile';

const FIX = join(import.meta.dirname, 'fixtures', 'v2');
// profile.json is a real contact profile with personal data and is deliberately
// not committed (see fixtures/v2/README.md). Skip these suites when it is absent
// (CI) rather than crashing at module load.
const HAVE_FIXTURE = existsSync(join(FIX, 'profile.json'));
const describeWithFixtures = HAVE_FIXTURE ? describe : describe.skip;
const v2 = HAVE_FIXTURE
  ? (JSON.parse(readFileSync(join(FIX, 'profile.json'), 'utf8')) as V2Profile)
  : ({} as V2Profile);
const imported = HAVE_FIXTURE
  ? importV2Profile(v2, '2026-12-10T00:00:00.000Z')
  : ({} as ReturnType<typeof importV2Profile>);

const fact = (over: Partial<ProfileFact>): ProfileFact => ({
  id: over.key ?? 'f',
  profileId: 'profile:primary',
  key: 'k',
  value: 'v',
  valueType: 'text',
  source: 'imported_v2',
  verified: false,
  confirmedAt: null,
  provenance: 'test',
  updatedAt: '2026-12-10T00:00:00.000Z',
  ...over,
});

describeWithFixtures('toAnswerFacts', () => {
  it('exposes verified facts under their plain key', () => {
    const m = toAnswerFacts([fact({ key: 'experience.years', value: '3', verified: true })]);
    expect(m.get('experience.years')).toBe('3');
  });

  it('quarantines unverified facts so they cannot be read as verified', () => {
    const m = toAnswerFacts([fact({ key: 'experience.years', value: '3', verified: false })]);
    expect(m.get('experience.years')).toBeUndefined();
    expect(m.get('experience.years:unverified')).toBe('3');
  });

  it('drops empty values entirely', () => {
    const m = toAnswerFacts([fact({ key: 'location.city', value: '   ', verified: true })]);
    expect(m.size).toBe(0);
  });

  it('lets the last duplicate key win', () => {
    const m = toAnswerFacts([
      fact({ id: 'a', key: 'k', value: 'first', verified: true }),
      fact({ id: 'b', key: 'k', value: 'second', verified: true }),
    ]);
    expect(m.get('k')).toBe('second');
  });
});

describeWithFixtures('isProfileConfirmed', () => {
  it('reports an imported profile as unconfirmed with every required fact unverified', () => {
    const r = isProfileConfirmed(imported.facts);
    expect(r.confirmed).toBe(false);
    expect(r.unverified.length).toBeGreaterThan(0);
  });

  it('requires the fact to exist, not just to be marked verified', () => {
    const r = isProfileConfirmed([fact({ key: 'identity.email', value: '', verified: true })], ['identity.email']);
    expect(r.confirmed).toBe(false);
    expect(r.missing).toContain('identity.email');
  });

  it('confirms once every required fact is present and verified', () => {
    const facts = REQUIRED_CONFIRMATIONS.map((key) =>
      fact({ id: key, key, value: 'x', verified: true, confirmedAt: '2026-12-10T00:00:00.000Z' }),
    );
    expect(isProfileConfirmed(facts).confirmed).toBe(true);
  });
});

describeWithFixtures('confirmFacts', () => {
  it('marks only the named keys and records the source and time', () => {
    const facts = [
      fact({ id: 'a', key: 'experience.years', value: '3' }),
      fact({ id: 'b', key: 'location.country', value: 'India' }),
    ];
    const out = confirmFacts(facts, ['experience.years'], '2026-12-10T12:00:00.000Z');
    expect(out[0]).toMatchObject({
      verified: true,
      source: 'user_confirmed',
      confirmedAt: '2026-12-10T12:00:00.000Z',
    });
    expect(out[1].verified).toBe(false);
  });

  it('lists what still needs a decision after partial confirmation', () => {
    const kept = factsNeedingConfirmation(imported.facts);
    expect(kept.length).toBeGreaterThan(5);
    const after = confirmFacts(imported.facts, kept.map((k) => k.key), '2026-12-10T12:00:00.000Z');
    expect(factsNeedingConfirmation(after)).toHaveLength(0);
  });
});

describeWithFixtures('end-to-end: confirmation unlocks tier-3 answers', () => {
  const question = 'How many years of work experience do you have?';

  it('refuses to answer from the imported (unverified) profile', () => {
    const r = answerQuestion(question, {
      answers: [],
      facts: toAnswerFacts(imported.facts),
    });
    expect(r.kind).toBe('unknown');
  });

  it('answers once the user confirms the fact', () => {
    const confirmed = confirmFacts(imported.facts, ['experience.years'], '2026-12-10T12:00:00.000Z');
    const r = answerQuestion(question, {
      answers: [],
      facts: toAnswerFacts(confirmed),
    });
    expect(r).toMatchObject({ kind: 'matched', answer: '3', tier: 3 });
  });

  it('does not unlock skill-specific answers from a generic confirmation', () => {
    const confirmed = confirmFacts(imported.facts, ['experience.years'], '2026-12-10T12:00:00.000Z');
    const r = answerQuestion('How many years of experience do you have with Rust?', {
      answers: [],
      facts: toAnswerFacts(confirmed),
    });
    expect(r.kind).toBe('unknown');
  });
});
