/**
 * Metrics, derived.
 *
 * Every figure is a query over the ledger. There are no counters to drift,
 * because a counter incremented by a UI action is a lie waiting to happen.
 *
 * Four distinct quantities, never collapsed:
 *   discovered  — jobs seen
 *   eligible    — jobs that passed the gate
 *   attempted   — applications that started
 *   submitted   — applications with positive confirmation
 */
import type { AutoApplyDB } from '../database/db';
import type { ApplicationState } from '../schemas/application';

export interface PlatformMetrics {
  total: number;
  submitted: number;
  confirmed: number;
  failed: number;
  needsUser: number;
  unknownResult: number;
}

export interface Metrics {
  discovered: number;
  eligible: number;
  attempted: number;
  submitted: number;
  confirmed: number;
  unknownResult: number;
  needsUser: number;
  failed: number;
  ineligible: number;
  alreadyApplied: number;
  dryRunSkipped: number;
  queued: number;
  byPlatform: Record<string, PlatformMetrics>;
  byDay: { date: string; submitted: number }[];
  topBlockReasons: { reason: string; count: number }[];
  conversion: { submittedPerAttempt: number; confirmedPerSubmitted: number };
}

const emptyPlatform = (): PlatformMetrics => ({
  total: 0,
  submitted: 0,
  confirmed: 0,
  failed: 0,
  needsUser: 0,
  unknownResult: 0,
});

const DAY_MS = 86_400_000;

const dayKey = (iso: string): string => (iso ?? '').slice(0, 10);

/**
 * A submission counts only when it is not a dry run AND carries positive
 * evidence (an id, or captured confirmation text). Clicking submit is not
 * evidence.
 */
const isConfirmed = (a: { confirmationId: string; confirmationEvidence: string }): boolean =>
  Boolean((a.confirmationId ?? '').trim() || (a.confirmationEvidence ?? '').trim());

export async function computeMetrics(db: AutoApplyDB): Promise<Metrics> {
  const apps = await db.applications.toArray();
  const jobs = await db.jobs.toArray();

  const m: Metrics = {
    discovered: jobs.length,
    eligible: jobs.filter((j) => j.eligibility?.eligible === true).length,
    attempted: 0,
    submitted: 0,
    confirmed: 0,
    unknownResult: 0,
    needsUser: 0,
    failed: 0,
    ineligible: 0,
    alreadyApplied: 0,
    dryRunSkipped: 0,
    queued: 0,
    byPlatform: {},
    byDay: [],
    topBlockReasons: [],
    conversion: { submittedPerAttempt: 0, confirmedPerSubmitted: 0 },
  };

  const reasons = new Map<string, number>();
  const days = new Map<string, number>();

  for (const a of apps) {
    const state = a.state as ApplicationState;
    const p = (m.byPlatform[a.platform] ??= emptyPlatform());
    p.total += 1;

    // Dry runs never advanced past preparation; they are not attempts at a
    // submission and must not inflate any human-visible number.
    if (state === 'SUBMITTED' && a.dryRun) {
      m.dryRunSkipped += 1;
      continue;
    }

    m.attempted += 1;

    switch (state) {
      case 'SUBMITTED': {
        m.submitted += 1;
        p.submitted += 1;
        if (isConfirmed(a)) {
          m.confirmed += 1;
          p.confirmed += 1;
        }
        if (a.submittedAt) {
          const key = dayKey(a.submittedAt);
          if (key) days.set(key, (days.get(key) ?? 0) + 1);
        }
        break;
      }
      case 'UNKNOWN_RESULT':
        m.unknownResult += 1;
        p.unknownResult += 1;
        break;
      case 'NEEDS_USER':
        m.needsUser += 1;
        p.needsUser += 1;
        break;
      case 'FAILED':
        m.failed += 1;
        p.failed += 1;
        break;
      case 'INELIGIBLE':
        m.ineligible += 1;
        break;
      case 'ALREADY_APPLIED':
        m.alreadyApplied += 1;
        break;
      case 'QUEUED':
        m.queued += 1;
        break;
      default:
        break;
    }

    if (a.blockReason) reasons.set(a.blockReason, (reasons.get(a.blockReason) ?? 0) + 1);
  }

  m.byDay = [...days.entries()]
    .map(([date, submitted]) => ({ date, submitted }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  m.topBlockReasons = [...reasons.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1));

  m.conversion.submittedPerAttempt = m.attempted > 0 ? m.submitted / m.attempted : 0;
  m.conversion.confirmedPerSubmitted = m.submitted > 0 ? m.confirmed / m.submitted : 0;

  return m;
}

/** Rolling window helper used by the dashboard sparkline and the daily cap seed. */
export async function submissionTimestamps(
  db: AutoApplyDB,
  opts: { platform?: string; sinceIso?: string } = {},
): Promise<number[]> {
  const apps = await db.applications.where('state').equals('SUBMITTED').toArray();
  const sinceMs = opts.sinceIso ? Date.parse(opts.sinceIso) : Date.now() - 7 * DAY_MS;
  return apps
    .filter((a) => !a.dryRun && a.submittedAt && (opts.platform ? a.platform === opts.platform : true))
    .map((a) => Date.parse(a.submittedAt as string))
    .filter((t) => Number.isFinite(t) && t >= sinceMs);
}
