import { describe, it, expect } from 'vitest';
import { importV2Answers, inferIntent, isSensitiveQuestion } from '@/core/import/v2/answers';
import { importV2Profile, detectV2Conflicts } from '@/core/import/v2/profile';

describe('inferIntent', () => {
  it('classifies the question families V2 answered by regex', () => {
    expect(inferIntent('What is your expected salary?')).toBe('salary.expected');
    expect(inferIntent('Will you now or in the future require sponsorship?')).toBe('auth.sponsorship');
    expect(inferIntent('When can you start?')).toBe('availability.start');
    expect(inferIntent('Are you willing to relocate?')).toBe('availability.relocation');
    expect(inferIntent('What is your LinkedIn profile URL?')).toBe('link.linkedin');
    expect(inferIntent('How many years of experience do you have with Python?')).toBe('experience.years');
  });

  it('falls back to uncategorized rather than guessing', () => {
    expect(inferIntent('Describe a hard bug you fixed.')).toBe('uncategorized');
  });
});

describe('isSensitiveQuestion', () => {
  it('flags voluntary self-identification questions', () => {
    for (const q of ['Gender', 'Race', 'Ethnicity', 'Veteran status', 'Pronouns', 'Form CC-305']) {
      expect(isSensitiveQuestion(q), q).toBe(true);
    }
  });

  it('does not flag ordinary screening questions', () => {
    expect(isSensitiveQuestion('Are you authorized to work in the US?')).toBe(false);
    expect(isSensitiveQuestion('What is your expected salary?')).toBe(false);
  });
});

describe('importV2Answers', () => {
  it('imports the curated bank as HIGH confidence', () => {
    const out = importV2Answers({ 'Desired Salary': '$120,000' }, {});
    expect(out.answers).toHaveLength(1);
    expect(out.answers[0]).toMatchObject({
      answer: '$120,000',
      confidence: 'HIGH',
      source: 'imported_v2',
      intent: 'salary.expected',
    });
  });

  it('turns blank entries in the overflow file into OPEN unknown questions', () => {
    const out = importV2Answers({ 'Desired Salary': '1' }, { 'Do you use LM Studio?': '' });
    expect(out.unknownQuestions).toHaveLength(1);
    expect(out.unknownQuestions[0]).toMatchObject({ status: 'OPEN', confidence: 'UNKNOWN' });
    expect(out.counts.open).toBe(1);
  });

  it('does not duplicate a question that exists in both files', () => {
    const out = importV2Answers(
      { 'Desired Salary': '$120,000' },
      { 'Desired Salary': '$120,000', 'Do you use LM Studio?': '' },
    );
    expect(out.answers).toHaveLength(1);
    expect(out.unknownQuestions).toHaveLength(1);
  });

  it('keeps overflow answers that the curated bank lacks, marked as learned', () => {
    const out = importV2Answers({}, { 'How many years with React?': '2' });
    expect(out.answers[0].source).toBe('learned');
    expect(out.answers[0].answer).toBe('2');
  });

  it('ignores blank answers in the curated bank instead of inventing one', () => {
    const out = importV2Answers({ 'Some question': '' }, {});
    expect(out.answers).toHaveLength(0);
  });

  it('produces stable ids so re-import is idempotent', () => {
    const a = importV2Answers({ 'Q one?': 'yes' }, {});
    const b = importV2Answers({ 'Q one?': 'yes' }, {});
    expect(a.answers[0].id).toBe(b.answers[0].id);
  });
});

describe('importV2Profile', () => {
  const v2 = {
    firstName: 'Kazi',
    lastName: 'Musharraf',
    fullName: 'Kazi Musharraf',
    email: 'k@example.com',
    city: 'Remote',
    country: 'India',
    workPreference: 'International Remote',
    yearsOfExperience: '3',
    currentCompany: 'Independent',
    currentTitle: 'AI Engineer',
    college: 'College',
    degree: 'B.Tech',
    links: {},
  };

  it('imports every fact as unverified so live submission stays blocked', () => {
    const out = importV2Profile(v2);
    expect(out.profile.factsConfirmed).toBe(false);
    expect(out.facts.length).toBeGreaterThan(5);
    expect(out.facts.every((f) => f.verified === false)).toBe(true);
    expect(out.facts.every((f) => f.source === 'imported_v2')).toBe(true);
  });

  it('detects the location contradiction between profile and form filler', () => {
    const conflicts = detectV2Conflicts(v2);
    const city = conflicts.find((c) => c.key === 'location.city');
    expect(city).toBeDefined();
    expect(city?.hardcodedValue).toContain('Pune');
  });

  it('flags the salary that was hard-coded rather than sourced', () => {
    const conflicts = detectV2Conflicts(v2);
    expect(conflicts.some((c) => c.key === 'availability.salaryExpectation')).toBe(true);
  });

  it('creates the four approved positionings without embellishment', () => {
    const { profile } = importV2Profile(v2);
    expect(profile.positionings.map((p) => p.id)).toEqual([
      'pos:ai-engineer',
      'pos:software-developer',
      'pos:ai-automation',
      'pos:solutions-support',
    ]);
    // Summaries are empty rather than invented.
    expect(profile.positionings.every((p) => p.summary === '')).toBe(true);
  });

  it('never invents an email when V2 had none', () => {
    const { profile } = importV2Profile({ ...v2, email: '' });
    expect(profile.email).toBe('');
  });
});
