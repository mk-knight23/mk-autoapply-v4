/**
 * ATS public board discovery.
 *
 * All three feeds are unauthenticated JSON, which means unlimited discovery with
 * zero ban risk and — critically — a real posting date:
 *
 *   Greenhouse  first_published  (ISO)
 *   Lever       createdAt        (epoch ms)
 *   Ashby       publishedAt      (ISO)
 *
 * V2 discovered 6,885 jobs and captured a date for none of them, which made the
 * strongest known response-rate lever (29% inside 72h vs 17% after a week)
 * unusable. Fixtures here are real trimmed responses captured 2026-12-10.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_BOARDS,
  boardKey,
  boardUrl,
  discoverBoards,
  normalizeAshbyJob,
  normalizeGreenhouseJob,
  normalizeLeverPosting,
  uniqueBoards,
  type BoardRef,
} from '@/core/discovery/atsBoards';
import { jobSchema } from '@/core/schemas/platform';

const FIX = join(import.meta.dirname, 'fixtures', 'ats');
const readJson = (f: string) => JSON.parse(readFileSync(join(FIX, f), 'utf8'));
const gh = readJson('greenhouse-anthropic.json');
const lv = readJson('lever-palantir.json');
const ab = readJson('ashby-openai.json');

const NOW = '2026-12-10T12:00:00.000Z';

describe('boardUrl', () => {
  it('builds the public JSON endpoint for each ATS', () => {
    expect(boardUrl({ ats: 'greenhouse', slug: 'anthropic' })).toContain(
      'boards-api.greenhouse.io/v1/boards/anthropic/jobs',
    );
    expect(boardUrl({ ats: 'lever', slug: 'palantir' })).toContain('api.lever.co/v0/postings/palantir');
    expect(boardUrl({ ats: 'ashby', slug: 'openai' })).toContain('api.ashbyhq.com/posting-api/job-board/openai');
  });
});

describe('normalizeGreenhouseJob', () => {
  const job = normalizeGreenhouseJob(gh.jobs[0], 'anthropic', NOW)!;

  it('captures the real posting date, normalised to UTC', () => {
    expect(job.postedAt).toBe('2026-10-19T15:17:24.000Z');
  });

  it('uses the absolute application URL and numeric id', () => {
    expect(job.applyUrl).toBe('https://job-boards.greenhouse.io/anthropic/jobs/5456619008');
    expect(job.platformJobId).toBe('5456619008');
  });

  it('records the employer and platform', () => {
    expect(job.platform).toBe('greenhouse');
    expect(job.company).toBe('Anthropic');
    expect(job.atsType).toBe('greenhouse');
  });

  it('maps the Location Type metadata to a remote mode', () => {
    expect(job.remoteMode).toBe('onsite');
  });

  it('produces a record that satisfies the job schema', () => {
    expect(() => jobSchema.parse(job)).not.toThrow();
  });

  it('returns null for a payload with no title or id', () => {
    expect(normalizeGreenhouseJob({ id: 1 }, 'x', NOW)).toBeNull();
    expect(normalizeGreenhouseJob({ title: 'x' }, 'x', NOW)).toBeNull();
    expect(normalizeGreenhouseJob(null, 'x', NOW)).toBeNull();
  });

  it('tolerates a missing posting date rather than inventing one', () => {
    const j = normalizeGreenhouseJob({ ...gh.jobs[0], first_published: undefined }, 'anthropic', NOW)!;
    expect(j.postedAt).toBeNull();
  });

  it('does not substitute updated_at, which is an edit time and would fake recency', () => {
    const j = normalizeGreenhouseJob({ ...gh.jobs[0], first_published: null }, 'anthropic', NOW)!;
    expect(j.postedAt).toBeNull();
    expect(gh.jobs[0].updated_at).toBeDefined();
  });
});

describe('normalizeLeverPosting', () => {
  const raw = lv[0];
  const job = normalizeLeverPosting(raw, 'palantir', NOW)!;

  it('converts epoch-ms createdAt to an ISO date', () => {
    expect(job.postedAt).toBe(new Date(raw.createdAt).toISOString());
  });

  it('maps workplaceType and commitment', () => {
    expect(job.remoteMode).toBe('hybrid');
    expect(job.employmentType).toBe('full_time');
  });

  it('uses the hosted URL and string id', () => {
    expect(job.applyUrl).toBe(raw.hostedUrl);
    expect(job.platformJobId).toBe(raw.id);
  });

  it('maps internship commitments', () => {
    const intern = normalizeLeverPosting(
      { ...raw, categories: { ...raw.categories, commitment: 'Internship/Co-op' } },
      'zoox',
      NOW,
    )!;
    expect(intern.employmentType).toBe('internship');
  });

  it('returns null when id, text or a usable URL is missing', () => {
    expect(normalizeLeverPosting({ ...raw, id: undefined }, 'p', NOW)).toBeNull();
    expect(normalizeLeverPosting({ ...raw, hostedUrl: undefined, applyUrl: undefined }, 'p', NOW)).toBeNull();
  });
});

describe('normalizeAshbyJob', () => {
  const job = normalizeAshbyJob(ab.jobs[0], 'openai', NOW)!;

  it('captures publishedAt and the apply URL', () => {
    expect(job.postedAt).toBe('2026-11-05T02:20:02.702Z');
    expect(job.applyUrl).toContain('jobs.ashbyhq.com/openai/');
  });

  it('prefers explicit workplaceType over the isRemote flag', () => {
    // This real fixture is isRemote:true with workplaceType:"Hybrid".
    expect(ab.jobs[0].isRemote).toBe(true);
    expect(job.remoteMode).toBe('hybrid');
  });

  it('falls back to isRemote when workplaceType is absent', () => {
    const j = normalizeAshbyJob({ ...ab.jobs[0], workplaceType: undefined }, 'openai', NOW)!;
    expect(j.remoteMode).toBe('remote');
  });

  it('maps FullTime employment', () => {
    expect(job.employmentType).toBe('full_time');
  });

  it('skips an unlisted job rather than queueing something invisible', () => {
    expect(normalizeAshbyJob({ ...ab.jobs[0], isListed: false }, 'openai', NOW)).toBeNull();
  });
});

describe('discoverBoards', () => {
  const fakeFetch = (map: Record<string, unknown>, fail: string[] = []) =>
    (async (url: string) => {
      if (fail.some((f) => url.includes(f))) {
        return { ok: false, status: 500, json: async () => ({}) } as unknown as Response;
      }
      const body = Object.entries(map).find(([k]) => url.includes(k))?.[1];
      return { ok: true, status: 200, json: async () => body } as unknown as Response;
    }) as unknown as typeof fetch;

  it('normalises every board in one pass', async () => {
    const r = await discoverBoards(
      [
        { ats: 'greenhouse', slug: 'anthropic' },
        { ats: 'lever', slug: 'palantir' },
        { ats: 'ashby', slug: 'openai' },
      ],
      { fetchImpl: fakeFetch({ anthropic: gh, palantir: lv, openai: ab }), now: NOW },
    );
    expect(r.jobs.length).toBe(gh.jobs.length + lv.length + ab.jobs.length);
    expect(r.errors).toEqual([]);
    expect(r.boards.map((b) => b.board.slug).sort()).toEqual(['anthropic', 'openai', 'palantir']);
  });

  it('isolates a failing board: the others still return jobs', async () => {
    const r = await discoverBoards(
      [
        { ats: 'greenhouse', slug: 'broken' },
        { ats: 'lever', slug: 'palantir' },
      ],
      { fetchImpl: fakeFetch({ palantir: lv }, ['broken']), now: NOW },
    );
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].board.slug).toBe('broken');
    expect(r.jobs).toHaveLength(lv.length);
  });

  it('reports a rate-limit response as an error, not as zero jobs', async () => {
    const r = await discoverBoards([{ ats: 'ashby', slug: 'openai' }], {
      fetchImpl: (async () => ({ ok: false, status: 429, json: async () => ({}) })) as unknown as typeof fetch,
      now: NOW,
    });
    expect(r.errors[0].message).toMatch(/429|rate/i);
  });

  it('sorts newest first, so the queue can take freshest work first', async () => {
    const r = await discoverBoards(
      [
        { ats: 'greenhouse', slug: 'anthropic' },
        { ats: 'ashby', slug: 'openai' },
      ],
      { fetchImpl: fakeFetch({ anthropic: gh, openai: ab }), now: NOW },
    );
    const dates = r.jobs.map((j) => (j.postedAt ? Date.parse(j.postedAt) : 0));
    for (let i = 1; i < dates.length; i += 1) {
      expect(dates[i - 1]).toBeGreaterThanOrEqual(dates[i]);
    }
  });

  it('dedupes the same role appearing twice within a board response', async () => {
    const dup = { jobs: [gh.jobs[0], gh.jobs[0]] };
    const r = await discoverBoards([{ ats: 'greenhouse', slug: 'anthropic' }], {
      fetchImpl: fakeFetch({ anthropic: dup }),
      now: NOW,
    });
    expect(r.jobs).toHaveLength(1);
  });

  it('every emitted job validates against the schema', async () => {
    const r = await discoverBoards(
      [
        { ats: 'greenhouse', slug: 'anthropic' },
        { ats: 'lever', slug: 'palantir' },
        { ats: 'ashby', slug: 'openai' },
      ],
      { fetchImpl: fakeFetch({ anthropic: gh, palantir: lv, openai: ab }), now: NOW },
    );
    for (const job of r.jobs) expect(() => jobSchema.parse(job)).not.toThrow();
  });

  it('is safe with an empty board list', async () => {
    const r = await discoverBoards([], { now: NOW });
    expect(r.jobs).toEqual([]);
    expect(r.errors).toEqual([]);
  });

  it('respects a per-board limit', async () => {
    const r = await discoverBoards([{ ats: 'greenhouse', slug: 'anthropic' }], {
      fetchImpl: fakeFetch({ anthropic: gh }),
      now: NOW,
      limitPerBoard: 2,
    });
    expect(r.jobs).toHaveLength(2);
  });
});

describe('BoardRef type accepts the shapes used by config', () => {
  it('holds an ats and a slug', () => {
    const ref: BoardRef = { ats: 'lever', slug: 'zoox' };
    expect(ref.slug).toBe('zoox');
  });

  it('ships a configured board list with no duplicates', () => {
    const keys = DEFAULT_BOARDS.map(boardKey);
    expect(DEFAULT_BOARDS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(keys).size).toBe(keys.length);
    expect(DEFAULT_BOARDS.every((b) => b.slug.trim().length > 0)).toBe(true);
  });

  it('dedupes a board list without reordering', () => {
    const list: BoardRef[] = [
      { ats: 'ashby', slug: 'openai' },
      { ats: 'lever', slug: 'zoox' },
      { ats: 'ashby', slug: 'openai' },
    ];
    expect(uniqueBoards(list).map(boardKey)).toEqual(['ashby:openai', 'lever:zoox']);
  });
});
