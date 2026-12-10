/**
 * V2 queue and processed-id importers.
 *
 * `queue_state.json` is the most safety-critical file in V2: it holds the ids of
 * 1,904 jobs already applied to. If V4 loses it, it re-applies to all of them.
 * It is imported into the dedupe ledger before anything else is allowed to run.
 */
import { canonicalUrl, fnv1a64, jobFingerprint, normalizeCompany, normalizeTitle } from '../../dedupe/normalize';
import type { Job } from '../../schemas/platform';

export function parseJsonl(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') out.push(parsed as Record<string, unknown>);
    } catch {
      // Skip malformed line rather than aborting the whole import.
    }
  }
  return out;
}

export interface LedgerEntry {
  platform: string;
  platformJobId: string;
  source: 'v2_queue_state' | 'v2_applications';
}

export interface V2QueueStateImport {
  ledger: LedgerEntry[];
  counts: Record<string, number>;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** `{ platform: { completed_ids: [...], last_index } }` → ledger entries. */
export function importV2QueueState(obj: Record<string, unknown>): V2QueueStateImport {
  const ledger: LedgerEntry[] = [];
  const counts: Record<string, number> = {};
  const seen = new Set<string>();

  for (const [platform, node] of Object.entries(obj)) {
    if (!node || typeof node !== 'object') continue;
    const ids = (node as { completed_ids?: unknown }).completed_ids;
    if (!Array.isArray(ids)) continue;
    let n = 0;
    for (const raw of ids) {
      const id = str(raw).trim();
      if (!id) continue;
      const key = `${platform}|${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ledger.push({ platform, platformJobId: id, source: 'v2_queue_state' });
      n += 1;
    }
    counts[platform] = n;
  }

  return { ledger, counts };
}

export interface V2QueueImport {
  jobs: Job[];
  counts: Record<string, number>;
}

interface QueueSources {
  wellfound?: string;
  atsOverflow?: string;
  browser?: string;
}

/**
 * Convert V2 discovery queues into V4 job records.
 *
 * V2's Wellfound queue has no company field, so those jobs get `company:
 * "unknown"` and dedupe falls back to platform id — which is the primary key
 * anyway. ATS overflow entries are keyed by canonical URL.
 */
export function importV2Queues(
  sources: QueueSources,
  now: string = new Date().toISOString(),
): V2QueueImport {
  const jobs: Job[] = [];
  const counts: Record<string, number> = {};
  const seen = new Set<string>();

  const push = (job: Job) => {
    if (seen.has(job.id)) return;
    seen.add(job.id);
    jobs.push(job);
  };

  const make = (
    platform: string,
    platformJobId: string,
    title: string,
    company: string,
    url: string,
    extra: Partial<Job> = {},
  ): Job | null => {
    const applyUrl = canonicalUrl(url);
    if (!applyUrl || !/^https?:/i.test(applyUrl)) return null;
    const companyNorm = normalizeCompany(company) || 'unknown';
    return {
      id: `v2job:${platform}:${platformJobId}`,
      platform,
      platformJobId,
      atsType: 'unknown',
      title: title.trim() || 'Untitled',
      company: company.trim() || 'unknown',
      description: '',
      requiredSkills: [],
      experienceRequirement: '',
      employmentType: 'unknown',
      location: '',
      remoteMode: 'unknown',
      salaryText: '',
      postedAt: null,
      applyUrl,
      sourceUrl: applyUrl,
      fingerprint: jobFingerprint(company || 'unknown', title || 'Untitled'),
      companyNorm,
      titleNorm: normalizeTitle(title) || 'untitled',
      discoveredAt: now,
      eligibility: null,
      ...extra,
    };
  };

  if (sources.wellfound) {
    let n = 0;
    for (const row of parseJsonl(sources.wellfound)) {
      const id = str(row.id);
      const url = str(row.url);
      if (!id || !url) continue;
      const job = make('wellfound', id, str(row.title), str(row.company), url);
      if (job) {
        push(job);
        n += 1;
      }
    }
    counts.wellfound = n;
  }

  if (sources.atsOverflow) {
    let n = 0;
    for (const row of parseJsonl(sources.atsOverflow)) {
      const url = str(row.url);
      const title = str(row.title);
      const company = str(row.company);
      if (!url) continue;
      const canonical = canonicalUrl(url);
      const id = `url-${fnv1a64(canonical)}`;
      const ats = str(row.ats) || 'other';
      const job = make('ats_overflow', id, title, company, url, {
        atsType: ats,
        sourceUrl: canonical,
      });
      if (job) {
        push(job);
        n += 1;
      }
    }
    counts.atsOverflow = n;
  }

  if (sources.browser) {
    let n = 0;
    for (const row of parseJsonl(sources.browser)) {
      const platform = str(row.platform) || 'browser';
      const id = str(row.id);
      const url = str(row.url);
      if (!id || !url) continue;
      const job = make(platform, id, str(row.title), str(row.company), url, {
        location: str(row.location),
      });
      if (job) {
        push(job);
        n += 1;
      }
    }
    counts.browser = n;
  }

  return { jobs, counts };
}
