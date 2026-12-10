/**
 * Job priority — the cheapest lever in the system.
 *
 * Same discovered pool, different order. Response rate is 29% inside 72 hours
 * and 17% after day 7; employer ATS applications respond at 31% against 14% for
 * aggregators. So recency dominates, source comes second, fit narrows the pool
 * but does not rank within it.
 *
 * Deliberately simple and explainable: every score returns its reasons, so the
 * dashboard can show *why* a job is at the top instead of presenting a magic
 * number. See docs/RESEARCH_MASS_SUPPLY.md.
 */

export interface PrioritizableJob {
  title: string;
  platform: string;
  atsType?: string;
  postedAt: string | null;
  remoteMode?: string;
  discoveredAt?: string;
}

export interface PrioritySettings {
  roleCategories: string[];
  now?: string;
}

export type PriorityBand = 'hot' | 'warm' | 'cold';

export interface PriorityResult {
  score: number;
  band: PriorityBand;
  reasons: string[];
}

const HOUR = 3_600_000;

/** Platforms (or ATS types) where the employer receives the application directly. */
const EMPLOYER_ATS = new Set([
  'ats_overflow', 'greenhouse', 'lever', 'ashby', 'ashbyhq', 'workable',
  'smartrecruiters', 'icims', 'workday', 'taleo', 'successfactors', 'breezy',
  'teamtailor', 'jobvite', 'recruitee',
]);

/** Aggregators that require their own intermediate form. */
const AGGREGATOR = new Set(['ziprecruiter', 'mygreenhouse', 'wellfound']);
const DISCOVERY_ONLY = new Set(['linkedin', 'indeed', 'dice', 'builtin']);

const HOT_BAND = 65;
const WARM_BAND = 35;

const normalize = (s: string): string =>
  (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

function recencyScore(postedAt: string | null, nowMs: number): { score: number; reason: string } {
  if (!postedAt) return { score: 0, reason: 'recency: posting date unknown' };
  const t = Date.parse(postedAt);
  if (!Number.isFinite(t)) return { score: 0, reason: 'recency: posting date unreadable' };

  const ageHours = Math.max(0, (nowMs - t) / HOUR);
  if (ageHours <= 72) return { score: 50, reason: `recency: ${Math.round(ageHours)}h old (inside 72h window)` };
  if (ageHours <= 168) return { score: 25, reason: `recency: ${Math.round(ageHours / 24)}d old` };
  if (ageHours <= 336) return { score: 10, reason: `recency: ${Math.round(ageHours / 24)}d old` };
  if (ageHours <= 720) return { score: -5, reason: `recency: ${Math.round(ageHours / 24)}d old (likely stale)` };
  return { score: -25, reason: `recency: ${Math.round(ageHours / 24)}d old (stale)` };
}

function sourceScore(job: PrioritizableJob): { score: number; reason: string } {
  const platform = normalize(job.platform);
  const ats = normalize(job.atsType ?? '');

  if (EMPLOYER_ATS.has(platform) || EMPLOYER_ATS.has(ats)) {
    return { score: 30, reason: 'source: employer ATS (31% response vs 14% on boards)' };
  }
  if (platform === 'ziprecruiter') return { score: 12, reason: 'source: ziprecruiter quick-apply' };
  if (platform === 'mygreenhouse') return { score: 12, reason: 'source: mygreenhouse quick-apply' };
  if (platform === 'wellfound') return { score: 8, reason: 'source: wellfound (active-application capped)' };
  if (DISCOVERY_ONLY.has(platform)) return { score: 0, reason: 'source: discovery-only board' };
  if (AGGREGATOR.has(platform)) return { score: 10, reason: 'source: aggregator' };
  return { score: 5, reason: 'source: unclassified' };
}

function fitScore(title: string, categories: string[]): { score: number; reason: string } {
  const t = normalize(title);
  if (!t) return { score: -25, reason: 'fit: empty title' };

  const titleTokens = new Set(t.split(' ').filter((w) => w.length > 1));
  let best: 'exact' | 'partial' | 'none' = 'none';

  for (const raw of categories ?? []) {
    const c = normalize(raw);
    if (!c) continue;
    if (t === c || t.includes(c)) return { score: 20, reason: `fit: matches "${raw}"` };
    const catTokens = c.split(' ').filter((w) => w.length > 1);
    if (catTokens.length >= 2 && catTokens.every((w) => titleTokens.has(w))) {
      best = 'exact';
    } else if (best !== 'exact' && catTokens.some((w) => titleTokens.has(w))) {
      best = 'partial';
    }
  }

  if (best === 'exact') return { score: 20, reason: 'fit: all role words present' };
  if (best === 'partial') return { score: 8, reason: 'fit: partial role match' };
  return { score: -25, reason: 'fit: outside configured role categories' };
}

export function scoreJob(job: PrioritizableJob, settings: PrioritySettings): PriorityResult {
  const nowMs = Date.parse(settings.now ?? new Date().toISOString());
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();

  const recency = recencyScore(job.postedAt, safeNow);
  const source = sourceScore(job);
  const fit = fitScore(job.title, settings.roleCategories ?? []);

  const score = recency.score + source.score + fit.score;
  const band: PriorityBand = score >= HOT_BAND ? 'hot' : score >= WARM_BAND ? 'warm' : 'cold';

  return {
    score,
    band,
    reasons: [recency.reason, source.reason, fit.reason],
  };
}

/**
 * Priority values are consumed by the queue, which sorts ascending — so the
 * highest-scoring job must get the lowest number.
 */
export function priorityValue(result: PriorityResult): number {
  return Math.max(0, 100 - result.score);
}

/** Convenience for the discovery→queue step. */
export function rankJobs<T extends PrioritizableJob>(
  jobs: T[],
  settings: PrioritySettings,
): { job: T; priority: PriorityResult }[] {
  return jobs
    .map((job) => ({ job, priority: scoreJob(job, settings) }))
    .sort((a, b) => b.priority.score - a.priority.score);
}
