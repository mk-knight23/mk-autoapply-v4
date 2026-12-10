/**
 * Five-layer deduplication (spec §11).
 *
 * Layers, cheapest first:
 *   1. platform + platformJobId   — exact identity
 *   2. canonical apply URL        — same posting syndicated under another id
 *   3. normalised company + title — re-post across platforms
 *   4. job fingerprint            — hash of layer 3, indexed
 *   5. permanent application ledger — anything ever applied to
 *
 * A confirmed submission is never retried. A *transport* failure is never
 * treated as confirmed, so transient network errors do not permanently blacklist
 * a job.
 */
import type { AutoApplyDB } from '../database/db';
import type { ApplicationState } from '../schemas/application';
import { COUNTED_AS_APPLIED } from '../schemas/application';
import { canonicalUrl, jobFingerprint, normalizeCompany, normalizeTitle } from './normalize';

export type DedupeLayer =
  | 'platform_job_id'
  | 'canonical_url'
  | 'company_title'
  | 'fingerprint'
  | 'ledger';

export interface DedupeCandidate {
  platform: string;
  platformJobId: string;
  applyUrl?: string;
  company?: string;
  title?: string;
}

export type DedupeVerdict =
  | { duplicate: false }
  | {
      duplicate: true;
      layer: DedupeLayer;
      applicationId: string | null;
      state: ApplicationState | null;
      /** True when the previous outcome is permanent and must not be retried. */
      permanent: boolean;
    };

/** States that block a retry forever. Everything else may be retried. */
const PERMANENT_STATES: ReadonlySet<ApplicationState> = new Set<ApplicationState>([
  'SUBMITTED',
  'ALREADY_APPLIED',
  'INELIGIBLE',
  'JOB_CLOSED',
]);

export async function findDuplicate(
  db: AutoApplyDB,
  candidate: DedupeCandidate,
): Promise<DedupeVerdict> {
  const platform = (candidate.platform ?? '').trim();
  const platformJobId = (candidate.platformJobId ?? '').trim();

  // Layer 1 — exact platform identity.
  if (platform && platformJobId) {
    const byId = await db.applications
      .where('[platform+platformJobId]')
      .equals([platform, platformJobId])
      .first();
    if (byId) return hit('platform_job_id', byId.id, byId.state as ApplicationState);
  }

  // Layer 2 — canonical application URL.
  const canonical = canonicalUrl(candidate.applyUrl ?? '');
  if (canonical) {
    const byUrl = await db.applications.where('url').equals(canonical).first();
    if (byUrl) return hit('canonical_url', byUrl.id, byUrl.state as ApplicationState);
    const byApply = await db.applications.where('applyUrl').equals(canonical).first();
    if (byApply) return hit('canonical_url', byApply.id, byApply.state as ApplicationState);
  }

  // Layer 3 — company + title (only when both are substantive).
  const companyNorm = normalizeCompany(candidate.company ?? '');
  const titleNorm = normalizeTitle(candidate.title ?? '');
  if (companyNorm.length >= 3 && titleNorm.length >= 4) {
    const byPair = await db.applications
      .filter((a) => a.companyNorm === companyNorm && a.titleNorm === titleNorm)
      .first();
    if (byPair) return hit('company_title', byPair.id, byPair.state as ApplicationState);
  }

  // Layer 4 — fingerprint index.
  if (companyNorm && titleNorm) {
    const fp = jobFingerprint(candidate.company ?? '', candidate.title ?? '');
    const byFp = await db.applications.where('fingerprint').equals(fp).first();
    if (byFp) return hit('fingerprint', byFp.id, byFp.state as ApplicationState);
  }

  return { duplicate: false };
}

function hit(
  layer: DedupeLayer,
  applicationId: string,
  state: ApplicationState,
): DedupeVerdict {
  return {
    duplicate: true,
    layer,
    applicationId,
    state,
    permanent: PERMANENT_STATES.has(state),
  };
}

/**
 * True when a previous record means "an application already exists", which is
 * the condition that must count toward analytics and suppress retries.
 */
export function countsAsApplied(state: ApplicationState): boolean {
  return COUNTED_AS_APPLIED.has(state);
}

/** Human-readable reason for the UI, without leaking internal layer names oddly. */
export function describeVerdict(v: DedupeVerdict): string {
  if (!v.duplicate) return 'new';
  switch (v.layer) {
    case 'platform_job_id':
      return `already tracked on this platform (${v.state})`;
    case 'canonical_url':
      return `same application URL (${v.state})`;
    case 'company_title':
      return `same company and title (${v.state})`;
    case 'fingerprint':
      return `same job fingerprint (${v.state})`;
    case 'ledger':
      return `present in permanent ledger (${v.state})`;
  }
}
