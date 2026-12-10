/**
 * Discovery from public ATS job boards.
 *
 * Greenhouse, Lever and Ashby all publish every open role as unauthenticated
 * JSON. That makes this the cheapest and safest discovery channel available:
 * no login, no bot detection, and — the point of this module — a real posting
 * date, which is what the recency ranking needs.
 *
 * Each board is fetched independently and failures are recorded per board, so a
 * single dead or rate-limited slug can never empty the whole run.
 */
import type { EmploymentType, Job, RemoteMode } from '../schemas/platform';
import { jobFingerprint, normalizeCompany, normalizeTitle } from '../dedupe/normalize';
import type { IsoDateTime } from '../schemas/common';

export type AtsKind = 'greenhouse' | 'lever' | 'ashby';

export interface BoardRef {
  ats: AtsKind;
  slug: string;
}

export interface BoardDiscoveryOptions {
  fetchImpl?: typeof fetch;
  now?: string;
  limitPerBoard?: number;
}

export interface BoardError {
  board: BoardRef;
  message: string;
}

export interface DiscoveryResult {
  jobs: Job[];
  errors: BoardError[];
  boards: { board: BoardRef; count: number }[];
}

const prettify = (slug: string): string =>
  slug
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const normalizeLower = (v: string): string => v.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

function mapEmployment(value: string): EmploymentType {
  const v = normalizeLower(value);
  if (!v) return 'unknown';
  if (/intern|co op|coop|placement/.test(v)) return 'internship';
  if (/part ?time/.test(v)) return 'part_time';
  if (/temporary|seasonal/.test(v)) return 'temporary';
  if (/contract|freelance|consultant/.test(v)) return 'contract';
  if (/full ?time|regular full|permanent/.test(v)) return 'full_time';
  return 'unknown';
}

function mapRemote(value: string): RemoteMode | null {
  const v = normalizeLower(value);
  if (!v) return null;
  if (/\bhybrid\b/.test(v)) return 'hybrid';
  if (/\bremote\b|distributed|anywhere|work from home/.test(v)) return 'remote';
  if (/on site|onsite|office|in person/.test(v)) return 'onsite';
  return null;
}

/** Valid ISO-8601 or null. Never invents a date. */
function toIsoOrNull(value: unknown): IsoDateTime | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString();
}

function buildJob(input: {
  platform: string;
  ats: AtsKind;
  platformJobId: string;
  title: string;
  company: string;
  location: string;
  remoteMode: RemoteMode;
  employmentType: EmploymentType;
  description: string;
  applyUrl: string;
  postedAt: IsoDateTime | null;
  now: IsoDateTime;
}): Job {
  const companyNorm = normalizeCompany(input.company) || 'unknown';
  return {
    id: `${input.platform}:${input.platformJobId}`,
    platform: input.platform,
    platformJobId: input.platformJobId,
    atsType: input.ats,
    title: input.title,
    company: input.company,
    description: input.description,
    requiredSkills: [],
    experienceRequirement: '',
    employmentType: input.employmentType,
    location: input.location,
    remoteMode: input.remoteMode,
    salaryText: '',
    postedAt: input.postedAt,
    applyUrl: input.applyUrl,
    sourceUrl: null,
    fingerprint: jobFingerprint(input.company, input.title),
    companyNorm,
    titleNorm: normalizeTitle(input.title) || 'untitled',
    discoveredAt: input.now,
    eligibility: null,
  };
}

/** Metadata array → lookup, e.g. "Location Type" → "On-Site". */
function greenhouseMetadata(raw: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();
  const md = raw.metadata;
  if (!Array.isArray(md)) return out;
  for (const entry of md) {
    if (!entry || typeof entry !== 'object') continue;
    const name = text((entry as Record<string, unknown>).name);
    const value = text((entry as Record<string, unknown>).value);
    if (name) out.set(normalizeLower(name), value);
  }
  return out;
}

export function normalizeGreenhouseJob(raw: unknown, slug: string, now: IsoDateTime): Job | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const id = r.id;
  const title = text(r.title);
  const applyUrl = text(r.absolute_url);
  if ((typeof id !== 'number' && typeof id !== 'string') || !title || !applyUrl) return null;

  const md = greenhouseMetadata(r);
  const location = text((r.location as Record<string, unknown> | undefined)?.name);

  // "Location Type" is the employer's own classification; location text is the fallback.
  const remoteMode = mapRemote(md.get('location type') ?? '') ?? mapRemote(location) ?? 'unknown';
  const employment = mapEmployment(md.get('employment type') ?? '');

  return buildJob({
    platform: 'greenhouse',
    ats: 'greenhouse',
    platformJobId: String(id),
    title,
    company: text(r.company_name) || prettify(slug),
    location,
    remoteMode,
    employmentType: employment,
    description: '',
    applyUrl,
    postedAt: toIsoOrNull(r.first_published),
    now,
  });
}

export function normalizeLeverPosting(raw: unknown, slug: string, now: IsoDateTime): Job | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const id = text(r.id);
  const title = text(r.text);
  const applyUrl = text(r.hostedUrl) || text(r.applyUrl);
  if (!id || !title || !applyUrl) return null;

  const categories = (r.categories ?? {}) as Record<string, unknown>;
  const createdAt = typeof r.createdAt === 'number' ? r.createdAt : Number(r.createdAt);

  return buildJob({
    platform: 'lever',
    ats: 'lever',
    platformJobId: id,
    title,
    company: prettify(slug),
    location: text(categories.location),
    remoteMode: mapRemote(text(r.workplaceType)) ?? 'unknown',
    employmentType: mapEmployment(text(categories.commitment)),
    description: text(r.descriptionPlain),
    applyUrl,
    postedAt: Number.isFinite(createdAt) && createdAt > 0 ? new Date(createdAt).toISOString() : null,
    now,
  });
}

export function normalizeAshbyJob(raw: unknown, org: string, now: IsoDateTime): Job | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  // An unlisted posting is invisible to a human, so it must not enter the queue.
  if (r.isListed === false) return null;

  const id = text(r.id);
  const title = text(r.title);
  const applyUrl = text(r.applyUrl) || text(r.jobUrl);
  if (!id || !title || !applyUrl) return null;

  // Explicit workplaceType wins: real boards return isRemote:true alongside
  // workplaceType:"Hybrid" for hybrid roles.
  const remoteMode = mapRemote(text(r.workplaceType)) ?? (r.isRemote === true ? 'remote' : 'unknown');

  return buildJob({
    platform: 'ashby',
    ats: 'ashby',
    platformJobId: id,
    title,
    company: prettify(org),
    location: text(r.location),
    remoteMode,
    employmentType: mapEmployment(text(r.employmentType)),
    description: text(r.descriptionPlain),
    applyUrl,
    postedAt: toIsoOrNull(r.publishedAt),
    now,
  });
}

/**
 * Boards configured for V2 (`config.yaml: ats_boards`), carried forward.
 * Dead or renamed slugs are tolerated by design: `discoverBoards` records a
 * per-board error and keeps going, so one broken slug never empties a run.
 * Spot-checked 2026-12-10: `lever/spotify` returns zero postings.
 */
export const DEFAULT_BOARDS: BoardRef[] = [
  { ats: 'greenhouse', slug: 'anthropic' },
  { ats: 'greenhouse', slug: 'scaleai' },
  { ats: 'greenhouse', slug: 'databricks' },
  { ats: 'greenhouse', slug: 'stripe' },
  { ats: 'greenhouse', slug: 'cloudflare' },
  { ats: 'greenhouse', slug: 'coreweave' },
  { ats: 'greenhouse', slug: 'coinbase' },
  { ats: 'greenhouse', slug: 'airbnb' },
  { ats: 'greenhouse', slug: 'figma' },
  { ats: 'greenhouse', slug: 'discord' },
  { ats: 'lever', slug: 'palantir' },
  { ats: 'lever', slug: 'zoox' },
  { ats: 'ashby', slug: 'openai' },
  { ats: 'ashby', slug: 'harvey' },
  { ats: 'ashby', slug: 'sierra' },
  { ats: 'ashby', slug: 'ramp' },
  { ats: 'ashby', slug: 'notion' },
  { ats: 'ashby', slug: 'perplexity' },
  { ats: 'ashby', slug: 'cognition' },
  { ats: 'ashby', slug: 'cohere' },
  { ats: 'ashby', slug: 'langchain' },
  { ats: 'ashby', slug: 'elevenlabs' },
  { ats: 'ashby', slug: 'supabase' },
  { ats: 'ashby', slug: 'modal' },
  { ats: 'ashby', slug: 'writer' },
  { ats: 'ashby', slug: 'replit' },
  { ats: 'ashby', slug: 'linear' },
];

export function boardKey(board: BoardRef): string {
  return `${board.ats}:${board.slug}`;
}

/** Deduplicate a board list while preserving order. */
export function uniqueBoards(boards: BoardRef[]): BoardRef[] {
  const seen = new Set<string>();
  const out: BoardRef[] = [];
  for (const board of boards ?? []) {
    const key = boardKey(board);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(board);
  }
  return out;
}

export function boardUrl(board: BoardRef): string {
  const slug = encodeURIComponent(board.slug.trim().toLowerCase());
  switch (board.ats) {
    case 'greenhouse':
      return `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=false`;
    case 'lever':
      return `https://api.lever.co/v0/postings/${slug}?mode=json`;
    case 'ashby':
      return `https://api.ashbyhq.com/posting-api/job-board/${slug}`;
  }
}

function extractArray(ats: AtsKind, body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (body && typeof body === 'object') {
    const jobs = (body as Record<string, unknown>).jobs;
    if (Array.isArray(jobs)) return jobs;
  }
  return [];
}

/**
 * Fetch and normalise every board. Sequential on purpose: parallel fan-out across
 * dozens of slugs is how you earn a 429 from the same provider.
 */
export async function discoverBoards(
  boards: BoardRef[],
  opts: BoardDiscoveryOptions = {},
): Promise<DiscoveryResult> {
  const now = (opts.now ?? new Date().toISOString()) as IsoDateTime;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const limit = opts.limitPerBoard ?? Number.POSITIVE_INFINITY;

  const jobs: Job[] = [];
  const errors: BoardError[] = [];
  const counts: { board: BoardRef; count: number }[] = [];
  const seen = new Set<string>();

  for (const board of boards ?? []) {
    try {
      const res = await fetchImpl(boardUrl(board), {
        headers: { accept: 'application/json' },
      });

      if (!res.ok) {
        const msg =
          res.status === 429
            ? `HTTP 429 rate limited on ${board.ats}/${board.slug}`
            : `HTTP ${res.status} from ${board.ats}/${board.slug}`;
        errors.push({ board, message: msg });
        counts.push({ board, count: 0 });
        continue;
      }

      const body = await res.json();
      const raw = extractArray(board.ats, body).slice(0, limit);

      let added = 0;
      for (const item of raw) {
        const job =
          board.ats === 'greenhouse'
            ? normalizeGreenhouseJob(item, board.slug, now)
            : board.ats === 'lever'
              ? normalizeLeverPosting(item, board.slug, now)
              : normalizeAshbyJob(item, board.slug, now);

        if (!job) continue;
        const key = `${job.platform}:${job.platformJobId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        jobs.push(job);
        added += 1;
      }
      counts.push({ board, count: added });
    } catch (err) {
      errors.push({ board, message: err instanceof Error ? err.message : String(err) });
      counts.push({ board, count: 0 });
    }
  }

  // Freshest first; undated last so they never outrank a job with a real date.
  jobs.sort((a, b) => {
    const ta = a.postedAt ? Date.parse(a.postedAt) : Number.NEGATIVE_INFINITY;
    const tb = b.postedAt ? Date.parse(b.postedAt) : Number.NEGATIVE_INFINITY;
    return tb - ta;
  });

  return { jobs, errors, boards: counts };
}
