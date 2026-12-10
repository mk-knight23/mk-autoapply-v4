/**
 * V2 `applications.csv` importer.
 *
 * The V2 ledger is the dedupe ground truth: 1,904 confirmed submissions that
 * must never be re-applied. It is also a rich classification dataset — every
 * skip reason tells us which V4 subsystem must handle that case.
 *
 * Two deliberate decisions:
 *
 * 1. `unavailable_offsite_ats` rows are NOT imported as terminal failures.
 *    V2 could not apply to them because it had no ATS router; V4 does. They are
 *    exported as an overflow list so Tier-B coverage can reclaim them.
 * 2. Returned ids are deterministic (`v2:<platform>:<jobId>`), so re-running an
 *    import is idempotent instead of creating duplicates.
 */
import type { Application, ApplicationEvent } from '../../schemas/application';
import type { ApplicationState } from '../../schemas/application';
import type { BlockReason } from '../../schemas/common';
import { normalizeCompany, normalizeTitle, jobFingerprint } from '../../dedupe/normalize';
import type { CsvTable } from '../csv';

export type V2Decision =
  | { kind: 'application'; state: ApplicationState; blockReason: BlockReason | null }
  | { kind: 'overflow' }
  | { kind: 'ignored' };

const has = (haystack: string, ...needles: string[]): boolean =>
  needles.some((n) => haystack.includes(n));

/**
 * Classify one V2 ledger row into a V4 state. Order is significant: a
 * `red_qualification_blocker` row that also mentions "relocate" is still a
 * qualification block, not a location error.
 */
export function classifyV2Row(row: Record<string, string>): V2Decision {
  const status = (row.status ?? '').trim().toLowerCase();
  const reason = (row.reason ?? '').trim().toLowerCase();

  if (status === 'submitted') {
    return { kind: 'application', state: 'SUBMITTED', blockReason: null };
  }
  if (status === 'dry_run') {
    return { kind: 'ignored' };
  }

  // Reclaimable: V2 skipped these only because it had no ATS router.
  if (has(reason, 'unavailable_offsite_ats', 'offsite_ats')) {
    return { kind: 'overflow' };
  }

  if (has(reason, 'already_applied', 'already applied', 'previously applied')) {
    return { kind: 'application', state: 'ALREADY_APPLIED', blockReason: 'ALREADY_APPLIED' };
  }
  if (reason.startsWith('red_qualification_blocker')) {
    return { kind: 'application', state: 'INELIGIBLE', blockReason: 'INELIGIBLE' };
  }
  if (has(reason, 'job_closed', 'no longer accepting', 'position has been filled', 'expired')) {
    return { kind: 'application', state: 'JOB_CLOSED', blockReason: 'JOB_CLOSED' };
  }
  if (has(reason, 'maximum number of active applications', 'rate limit', 'too many requests')) {
    return { kind: 'application', state: 'RATE_LIMITED', blockReason: 'RATE_LIMITED' };
  }
  if (has(reason, 'captcha', 'challenge', 'verify you are human')) {
    return { kind: 'application', state: 'CAPTCHA_REQUIRED', blockReason: 'CAPTCHA_REQUIRED' };
  }
  if (has(reason, 'needs_login', 'login_required', 'session expired', 'not logged in')) {
    return { kind: 'application', state: 'LOGIN_REQUIRED', blockReason: 'LOGIN_REQUIRED' };
  }
  if (has(reason, 'no_confirmation', 'no confirmation', 'unconfirmed')) {
    return { kind: 'application', state: 'UNKNOWN_RESULT', blockReason: null };
  }
  if (has(reason, 'unanswered_required_question', 'custom_questions', 'custom_modal_fields')) {
    return {
      kind: 'application',
      state: 'NEEDS_USER',
      blockReason: 'UNANSWERED_REQUIRED_QUESTION',
    };
  }
  if (has(reason, 'modal_incomplete')) {
    return { kind: 'application', state: 'FAILED', blockReason: 'MODAL_INCOMPLETE' };
  }
  if (has(reason, 'no_submit_button', 'no submit')) {
    return { kind: 'application', state: 'FAILED', blockReason: 'NO_SUBMIT_CONTROL' };
  }
  if (status === 'failed') {
    return { kind: 'application', state: 'FAILED', blockReason: 'UNKNOWN' };
  }

  // Never silently discard an unknown skip: surface it for triage.
  return { kind: 'application', state: 'NEEDS_USER', blockReason: 'UNKNOWN' };
}

export interface V2ApplicationImport {
  applications: Application[];
  events: ApplicationEvent[];
  /** Job ids that V4 may still apply to (V2 could not reach the ATS). */
  overflow: { platform: string; jobId: string; url: string; title: string; company: string }[];
  /** Confirmed submissions — the hard dedupe ledger. */
  submittedKeys: { platform: string; platformJobId: string }[];
  counts: Record<string, number>;
}

const appId = (platform: string, jobId: string) => `v2:${platform}:${jobId}`;

/** Convert a parsed V2 CSV table into V4 records. Pure — no database access. */
export function importV2Applications(table: CsvTable): V2ApplicationImport {
  const applications: Application[] = [];
  const events: ApplicationEvent[] = [];
  const overflow: V2ApplicationImport['overflow'] = [];
  const submittedKeys: V2ApplicationImport['submittedKeys'] = [];
  const counts: Record<string, number> = {};
  const seen = new Set<string>();

  for (const row of table.rows) {
    const platform = (row.platform ?? '').trim();
    const platformJobId = (row.job_id ?? '').trim();
    if (!platform || !platformJobId) continue;

    const dedupeKey = `${platform}|${platformJobId}`;
    const decision = classifyV2Row(row);
    counts[decision.kind] = (counts[decision.kind] ?? 0) + 1;

    if (decision.kind === 'ignored') continue;

    if (decision.kind === 'overflow') {
      overflow.push({
        platform,
        jobId: platformJobId,
        url: row.url ?? '',
        title: row.title ?? '',
        company: row.company ?? '',
      });
      continue;
    }

    // The ledger contains repeat attempts for the same job. Keep the single
    // most advanced record: SUBMITTED always wins over any later skip/fail.
    if (seen.has(dedupeKey)) {
      const existing = applications.find((a) => a.platform === platform && a.platformJobId === platformJobId);
      if (existing && decision.state === 'SUBMITTED' && existing.state !== 'SUBMITTED') {
        existing.state = 'SUBMITTED';
        existing.submittedAt = toIso(row.timestamp);
        existing.confirmationId = (row.application_id ?? '').trim();
        existing.confirmationEvidence = 'v2 applications.csv (status=submitted)';
        existing.blockReason = null;
        existing.reason = '';
        submittedKeys.push({ platform, platformJobId });
      }
      continue;
    }
    seen.add(dedupeKey);

    const submitted = decision.state === 'SUBMITTED';
    const now = toIso(row.timestamp);
    const companyNorm = normalizeCompany(row.company ?? '');
    const titleNorm = normalizeTitle(row.title ?? '');

    applications.push({
      id: appId(platform, platformJobId),
      jobId: `${platform}:${platformJobId}`,
      platform,
      platformJobId,
      title: row.title ?? '',
      company: row.company ?? '',
      companyNorm,
      titleNorm,
      url: row.url ?? '',
      applyUrl: row.url ?? '',
      fingerprint: jobFingerprint(row.company ?? '', row.title ?? ''),
      state: decision.state,
      blockReason: decision.blockReason,
      reason: row.reason ?? '',
      resumeId: null,
      resumeVersionId: null,
      coverLetterText: '',
      answersUsed: [],
      confirmationId: submitted ? (row.application_id ?? '').trim() : '',
      confirmationEvidence: submitted ? 'v2 applications.csv (status=submitted)' : '',
      attempts: 1,
      dryRun: false,
      sessionId: null,
      createdAt: now,
      updatedAt: now,
      submittedAt: submitted ? now : null,
      reconciledAt: null,
    });

    events.push({
      id: `v2ev:${platform}:${platformJobId}:${row.timestamp ?? ''}`,
      applicationId: appId(platform, platformJobId),
      from: null,
      to: decision.state,
      at: now,
      platform,
      reason: row.reason ?? '',
      blockReason: decision.blockReason,
      evidence: 'imported from V2 applications.csv',
      sessionId: null,
      attempt: 1,
      seq: 1,
    });

    if (submitted) submittedKeys.push({ platform, platformJobId });
  }

  return { applications, events, overflow, submittedKeys, counts };
}

function toIso(ts: string | undefined): string {
  const raw = (ts ?? '').trim();
  if (!raw) return new Date().toISOString();
  // V2 wrote local naive timestamps (2026-12-06T00:10:19). Treat as UTC so
  // ordering and day-bucketed analytics stay stable across machines.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(raw)) return `${raw}.000Z`;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}
