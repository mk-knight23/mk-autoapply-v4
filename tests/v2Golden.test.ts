/**
 * Golden test against a frozen snapshot of the real V2 installation.
 *
 * The live V2 ledger is still growing (it went from 9,941 to 10,017 rows while
 * this phase was being built), so the fixtures under tests/fixtures/v2 are a
 * date-stamped copy. Expected values below were counted independently in Python
 * from that exact snapshot — they are the regression oracle, not a restatement
 * of the importer's own output.
 *
 * To refresh: copy the V2 files into tests/fixtures/v2 and recompute.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsvWithHeader } from '@/core/import/csv';
import { importV2Applications } from '@/core/import/v2/applications';
import { importV2Answers } from '@/core/import/v2/answers';
import { importV2Profile } from '@/core/import/v2/profile';
import { importV2Queues, importV2QueueState, parseJsonl } from '@/core/import/v2/queue';

const FIX = join(import.meta.dirname, 'fixtures', 'v2');

// The fixtures are a date-stamped copy of a real V2 ledger and contain personal
// data, so they are deliberately not committed (see fixtures/v2/README.md).
// Skip this suite when the snapshot is absent — CI has no copy — instead of
// failing; run it locally against your own ledger.
const FIXTURES_PRESENT = existsSync(join(FIX, 'applications.csv'));
const describeWithFixtures = FIXTURES_PRESENT ? describe : describe.skip;
const read = (rel: string) => readFileSync(join(FIX, rel), 'utf8');
const readJson = (rel: string): Record<string, unknown> => JSON.parse(read(rel));

describeWithFixtures('V2 golden import', () => {
  it('parses every ledger row including multi-line quoted reasons', () => {
    const table = parseCsvWithHeader(read('applications.csv'));
    expect(table.rows).toHaveLength(10017);
  });

  it('reproduces the confirmed submission count exactly', () => {
    const out = importV2Applications(parseCsvWithHeader(read('applications.csv')));
    expect(out.applications.filter((a) => a.state === 'SUBMITTED')).toHaveLength(1918);
  });

  it('accounts for every ledger row exactly once', () => {
    const table = parseCsvWithHeader(read('applications.csv'));
    const out = importV2Applications(table);
    const accounted =
      (out.counts.application ?? 0) + (out.counts.overflow ?? 0) + (out.counts.ignored ?? 0);
    expect(accounted).toBe(table.rows.length);
  });

  it('counts the 26 dry runs as ignored, not as applications', () => {
    const out = importV2Applications(parseCsvWithHeader(read('applications.csv')));
    expect(out.counts.ignored).toBe(26);
  });

  it('routes the 933 offsite ATS skips to overflow instead of losing them', () => {
    const out = importV2Applications(parseCsvWithHeader(read('applications.csv')));
    expect(out.overflow).toHaveLength(933);
  });

  it('produces no duplicate application ids', () => {
    const out = importV2Applications(parseCsvWithHeader(read('applications.csv')));
    expect(new Set(out.applications.map((a) => a.id)).size).toBe(out.applications.length);
  });

  it('derives the submitted set from the data, not from a hard-coded list', () => {
    const out = importV2Applications(parseCsvWithHeader(read('applications.csv')));
    expect(out.submittedKeys).toHaveLength(1918);
    expect(new Set(out.submittedKeys.map((k) => k.platform))).toEqual(
      new Set(['ziprecruiter', 'wellfound', 'mygreenhouse', 'ats']),
    );
  });

  it('stamps every submission with a time and real evidence, never a fabricated confirmation', () => {
    const out = importV2Applications(parseCsvWithHeader(read('applications.csv')));
    for (const a of out.applications) {
      if (a.state !== 'SUBMITTED') continue;
      expect(a.submittedAt).not.toBeNull();
      expect(a.confirmationEvidence.length).toBeGreaterThan(0);
    }
  });

  it('imports the 204-entry answer bank, collapsing the 3 case duplicates openly', () => {
    const out = importV2Answers(readJson('answers.json'), readJson('unknown_questions.json'));
    expect(out.answers.length + out.counts.collisions).toBe(204);
    expect(out.counts.collisions).toBe(3);
    expect(out.answers.every((a) => a.answer.trim().length > 0)).toBe(true);
  });

  it('exposes the genuinely unresolved questions as an OPEN triage queue', () => {
    const out = importV2Answers(readJson('answers.json'), readJson('unknown_questions.json'));
    expect(out.unknownQuestions).toHaveLength(258);
    expect(out.unknownQuestions.every((q) => q.status === 'OPEN')).toBe(true);
    expect(out.counts.open).toBe(258);
  });

  it('never duplicates a question that is resolved in both files', () => {
    const out = importV2Answers(readJson('answers.json'), readJson('unknown_questions.json'));
    const norms = out.answers.map((a) => a.questionNorm);
    expect(new Set(norms).size).toBe(norms.length);
  });

  it('imports the processed-id ledger that prevents re-applying', () => {
    const out = importV2QueueState(readJson('queue_state.json'));
    expect(out.counts).toEqual({
      wellfound: 270,
      ziprecruiter: 1531,
      ats: 12,
      mygreenhouse: 105,
      wellfound_harvested: 148,
    });
  });

  it('imports the discovery queues into valid job records', () => {
    const out = importV2Queues({
      wellfound: read('queue/wellfound.jsonl'),
      atsOverflow: read('queue/ats_overflow.jsonl'),
      browser: read('queue/browser.jsonl'),
    });
    expect(out.jobs.length).toBeGreaterThan(6000);
    for (const job of out.jobs.slice(0, 1000)) {
      expect(job.applyUrl).toMatch(/^https?:/);
      expect(job.fingerprint).toMatch(/^[0-9a-f]{16}$/);
      expect(job.platformJobId.length).toBeGreaterThan(0);
    }
  });

  it('classifies overflow ATS types so the router has something to route on', () => {
    const out = importV2Queues({ atsOverflow: read('queue/ats_overflow.jsonl') });
    const types = new Set(out.jobs.map((j) => j.atsType));
    expect(types.size).toBeGreaterThan(1);
    expect([...types].every((t) => typeof t === 'string' && t.length > 0)).toBe(true);
  });

  it('parses jsonl without aborting on a malformed line', () => {
    expect(parseJsonl('{"a":1}\nnot json\n{"b":2}\n')).toHaveLength(2);
  });

  it('imports the profile with contradictions preserved, not resolved', () => {
    const out = importV2Profile(readJson('profile.json') as never);
    expect(out.profile.factsConfirmed).toBe(false);
    expect(out.conflicts.length).toBeGreaterThanOrEqual(3);
    expect(out.profile.email).toContain('@');
    expect(out.facts.every((f) => f.verified === false)).toBe(true);
  });
});
