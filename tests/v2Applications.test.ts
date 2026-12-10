import { describe, it, expect } from 'vitest';
import { classifyV2Row, importV2Applications } from '@/core/import/v2/applications';
import { parseCsvWithHeader } from '@/core/import/csv';

const row = (over: Partial<Record<string, string>> = {}) => ({
  timestamp: '2026-12-06T10:00:00',
  platform: 'ziprecruiter',
  job_id: '123',
  title: 'AI Engineer',
  company: 'Acme Inc',
  url: 'https://example.com/j/123',
  status: 'submitted',
  reason: '',
  application_id: 'app-1',
  ...over,
});

describe('classifyV2Row', () => {
  it('treats submitted as a confirmed application', () => {
    expect(classifyV2Row(row())).toEqual({
      kind: 'application',
      state: 'SUBMITTED',
      blockReason: null,
    });
  });

  it('ignores dry runs — they are not applications', () => {
    expect(classifyV2Row(row({ status: 'dry_run' })).kind).toBe('ignored');
  });

  it('routes offsite ATS skips to overflow so V4 can reclaim them', () => {
    // V2 lost 933 applications to this; V4 has an ATS router, so importing these
    // as terminal INELIGIBLE would permanently discard recoverable work.
    expect(classifyV2Row(row({ status: 'skipped', reason: 'unavailable_offsite_ats' })).kind).toBe(
      'overflow',
    );
  });

  it('maps qualification blockers to INELIGIBLE', () => {
    const d = classifyV2Row(
      row({ status: 'skipped', reason: 'red_qualification_blocker: NEEDS_TO_RELOCATE' }),
    );
    expect(d).toEqual({ kind: 'application', state: 'INELIGIBLE', blockReason: 'INELIGIBLE' });
  });

  it('keeps a qualification blocker even when it also mentions location', () => {
    const d = classifyV2Row(
      row({
        status: 'skipped',
        reason: 'red_qualification_blocker: NEEDS_WORK_AUTHORIZATION, LOCATION_MISMATCH, NEEDS_TO_RELOCATE',
      }),
    );
    expect(d).toMatchObject({ state: 'INELIGIBLE' });
  });

  it('maps unanswered required questions to NEEDS_USER rather than failure', () => {
    const d = classifyV2Row(
      row({ status: 'skipped', reason: 'unanswered_required_question: Are you open to relocation?' }),
    );
    expect(d).toEqual({
      kind: 'application',
      state: 'NEEDS_USER',
      blockReason: 'UNANSWERED_REQUIRED_QUESTION',
    });
  });

  it('maps missing confirmation to UNKNOWN_RESULT, not FAILED', () => {
    const d = classifyV2Row(row({ status: 'failed', reason: 'ashby_no_confirmation' }));
    expect(d).toMatchObject({ state: 'UNKNOWN_RESULT' });
  });

  it('maps the Wellfound active-application cap to RATE_LIMITED', () => {
    const d = classifyV2Row(
      row({
        status: 'failed',
        reason:
          "GraphQL errors during CreateJobApplication: Sorry, you've reached the maximum number of active applications.",
      }),
    );
    expect(d).toMatchObject({ state: 'RATE_LIMITED', blockReason: 'RATE_LIMITED' });
  });

  it('maps already_applied and keeps it terminal', () => {
    expect(classifyV2Row(row({ status: 'skipped', reason: 'already_applied' }))).toEqual({
      kind: 'application',
      state: 'ALREADY_APPLIED',
      blockReason: 'ALREADY_APPLIED',
    });
  });

  it('maps incomplete modals to FAILED with a specific blocker', () => {
    expect(
      classifyV2Row(row({ status: 'skipped', reason: 'modal_incomplete_after_submit' })),
    ).toMatchObject({ state: 'FAILED', blockReason: 'MODAL_INCOMPLETE' });
  });

  it('surfaces an unknown skip for triage instead of dropping it', () => {
    const d = classifyV2Row(row({ status: 'skipped', reason: 'something_new' }));
    expect(d).toEqual({ kind: 'application', state: 'NEEDS_USER', blockReason: 'UNKNOWN' });
  });

  it('detects captcha state from the V2 reason vocabulary', () => {
    expect(classifyV2Row(row({ status: 'failed', reason: 'captcha_after_submit' }))).toMatchObject({
      state: 'CAPTCHA_REQUIRED',
    });
  });
});

describe('importV2Applications', () => {
  it('produces deterministic ids so re-imports are idempotent', () => {
    const csv =
      'timestamp,platform,job_id,title,company,url,status,reason,application_id\n' +
      '2026-12-06T10:00:00,ziprecruiter,123,AI Engineer,Acme,https://x/1,submitted,,"4471"\n';
    const a = importV2Applications(parseCsvWithHeader(csv));
    const b = importV2Applications(parseCsvWithHeader(csv));
    expect(a.applications[0].id).toBe(b.applications[0].id);
    expect(a.applications[0].id).toBe('v2:ziprecruiter:123');
  });

  it('prefers a later SUBMITTED record over an earlier skip for the same job', () => {
    const csv =
      'timestamp,platform,job_id,title,company,url,status,reason,application_id\n' +
      '2026-12-06T10:00:00,wellfound,9,AI Engineer,Acme,https://x/9,skipped,already_applied,\n' +
      '2026-12-06T11:00:00,wellfound,9,AI Engineer,Acme,https://x/9,submitted,,"555"\n';
    const out = importV2Applications(parseCsvWithHeader(csv));
    expect(out.applications).toHaveLength(1);
    expect(out.applications[0].state).toBe('SUBMITTED');
    expect(out.applications[0].confirmationId).toBe('555');
    expect(out.submittedKeys).toEqual([{ platform: 'wellfound', platformJobId: '9' }]);
  });

  it('records evidence for submissions and never invents a confirmation id', () => {
    const csv =
      'timestamp,platform,job_id,title,company,url,status,reason,application_id\n' +
      '2026-12-06T10:00:00,mygreenhouse,7,ML Engineer,Acme,https://x/7,submitted,, \n';
    const out = importV2Applications(parseCsvWithHeader(csv));
    expect(out.applications[0].confirmationId).toBe('');
    expect(out.applications[0].confirmationEvidence).toContain('applications.csv');
  });

  it('normalises naive V2 timestamps to UTC ISO', () => {
    const csv =
      'timestamp,platform,job_id,title,company,url,status,reason,application_id\n' +
      '2026-12-06T10:00:00,ziprecruiter,1,A,B,https://x/1,submitted,,\n';
    const out = importV2Applications(parseCsvWithHeader(csv));
    expect(out.applications[0].submittedAt).toBe('2026-12-06T10:00:00.000Z');
  });

  it('separates overflow rows from the applications ledger', () => {
    const csv =
      'timestamp,platform,job_id,title,company,url,status,reason,application_id\n' +
      '2026-12-06T10:00:00,ziprecruiter,1,A,B,https://x/1,skipped,unavailable_offsite_ats,\n' +
      '2026-12-06T10:00:01,ziprecruiter,2,C,D,https://x/2,submitted,,\n';
    const out = importV2Applications(parseCsvWithHeader(csv));
    expect(out.applications).toHaveLength(1);
    expect(out.overflow).toHaveLength(1);
    expect(out.overflow[0].jobId).toBe('1');
  });

  it('skips rows with no platform or job id', () => {
    const csv =
      'timestamp,platform,job_id,title,company,url,status,reason,application_id\n' +
      ',ziprecruiter,,A,B,https://x/1,submitted,,\n';
    const out = importV2Applications(parseCsvWithHeader(csv));
    expect(out.applications).toHaveLength(0);
  });

  it('emits one event per imported application', () => {
    const csv =
      'timestamp,platform,job_id,title,company,url,status,reason,application_id\n' +
      '2026-12-06T10:00:00,ziprecruiter,1,A,B,https://x/1,submitted,,\n' +
      '2026-12-06T10:00:01,ziprecruiter,2,C,D,https://x/2,skipped,already_applied,\n';
    const out = importV2Applications(parseCsvWithHeader(csv));
    expect(out.events).toHaveLength(2);
    expect(out.events.every((e) => e.from === null)).toBe(true);
  });
});
