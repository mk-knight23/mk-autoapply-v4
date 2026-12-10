import { describe, it, expect } from 'vitest';
import {
  canonicalUrl,
  fnv1a64,
  jobFingerprint,
  normalizeCompany,
  normalizeQuestion,
  normalizeTitle,
} from '@/core/dedupe/normalize';

describe('normalizeQuestion', () => {
  it('matches V2 behaviour: lowercase, punctuation stripped, whitespace collapsed', () => {
    expect(normalizeQuestion('  Are you at least 18 years of age? *  ')).toBe(
      'are you at least 18 years of age',
    );
  });

  it('treats wording variants that differ only by punctuation as identical', () => {
    expect(normalizeQuestion('Desired Salary:')).toBe(normalizeQuestion('desired salary'));
  });
});

describe('normalizeCompany', () => {
  it('strips legal suffixes', () => {
    expect(normalizeCompany('Acme Inc.')).toBe('acme');
    expect(normalizeCompany('ACME, LLC')).toBe('acme');
    expect(normalizeCompany('Acme Technologies Ltd')).toBe('acme');
  });

  it('keeps distinct names distinct', () => {
    expect(normalizeCompany('Acme AI')).not.toBe(normalizeCompany('Acme Robotics'));
  });

  it('does not reduce a company to nothing', () => {
    expect(normalizeCompany('Stripe')).toBe('stripe');
  });
});

describe('normalizeTitle', () => {
  it('keeps seniority, which marks a different job', () => {
    expect(normalizeTitle('Senior AI Engineer')).not.toBe(normalizeTitle('AI Engineer'));
  });

  it('drops gender notation', () => {
    expect(normalizeTitle('Software Engineer (m/f/d)')).toBe('software engineer'); // d kept -> normalized
  });

  it('collapses spacing and punctuation', () => {
    expect(normalizeTitle('Full   Stack, Engineer')).toBe(normalizeTitle('Full Stack Engineer'));
  });
});

describe('canonicalUrl', () => {
  it('drops tracking parameters that V2 used to rotate search ids with', () => {
    const a = canonicalUrl('https://wellfound.com/jobs/123?lk=abc&utm_source=x');
    const b = canonicalUrl('https://wellfound.com/jobs/123');
    expect(a).toBe(b);
  });

  it('lowercases the host and strips www', () => {
    expect(canonicalUrl('https://WWW.Example.COM/jobs/1')).toBe('https://example.com/jobs/1');
  });

  it('keeps meaningful query parameters', () => {
    const url = canonicalUrl('https://boards.greenhouse.io/acme/jobs/42?gh_jid=42');
    expect(url).toContain('gh_jid=42');
  });

  it('strips fragments', () => {
    expect(canonicalUrl('https://example.com/job#apply')).toBe('https://example.com/job');
  });

  it('drops a trailing slash but keeps the root path', () => {
    expect(canonicalUrl('https://example.com/jobs/')).toBe('https://example.com/jobs');
    expect(canonicalUrl('https://example.com/')).toBe('https://example.com/');
  });

  it('returns a value for unparseable input instead of throwing', () => {
    expect(canonicalUrl('not a url')).toBe('not a url');
    expect(canonicalUrl('')).toBe('');
  });
});

describe('fingerprint', () => {
  it('is stable for the same company and title across URL variants', () => {
    expect(jobFingerprint('Acme Inc', 'AI Engineer')).toBe(jobFingerprint('acme', 'AI Engineer'));
  });

  it('differs by title', () => {
    expect(jobFingerprint('Acme', 'AI Engineer')).not.toBe(jobFingerprint('Acme', 'ML Engineer'));
  });

  it('produces 16 hex chars', () => {
    expect(fnv1a64('anything')).toMatch(/^[0-9a-f]{16}$/);
  });
});
