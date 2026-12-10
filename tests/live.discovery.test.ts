/**
 * Live discovery smoke test — opt-in, never part of the default suite.
 *
 *   LIVE=1 npx vitest run tests/live.discovery.test.ts
 *
 * It hits the real public ATS endpoints to prove the pipeline works against
 * production data, not just fixtures. Kept out of CI because it depends on
 * third-party availability.
 */
import { describe, it, expect } from 'vitest';
import { discoverBoards, type BoardRef } from '@/core/discovery/atsBoards';
import { jobSchema } from '@/core/schemas/platform';
import { scoreJob } from '@/core/intelligence/priority';

const LIVE = process.env.LIVE === '1';

const BOARDS: BoardRef[] = [
  { ats: 'greenhouse', slug: 'anthropic' },
  { ats: 'greenhouse', slug: 'databricks' },
  { ats: 'ashby', slug: 'openai' },
  { ats: 'lever', slug: 'palantir' },
];

describe.skipIf(!LIVE)('live ATS discovery', () => {
  it('pulls fresh, dated AI jobs from real boards', async () => {
    const r = await discoverBoards(BOARDS, { limitPerBoard: 120 });

    console.log(
      `\n[live] jobs=${r.jobs.length} errors=${r.errors.length} boards=${r.boards
        .map((b) => `${b.board.slug}:${b.count}`)
        .join(' ')}`,
    );

    const dated = r.jobs.filter((j) => j.postedAt).length;
    console.log(
      `[live] dated=${dated}/${r.jobs.length} (${((dated / Math.max(1, r.jobs.length)) * 100).toFixed(0)}%)`,
    );

    const nowMs = Date.now();
    const ageDays = (j: (typeof r.jobs)[number]) =>
      j.postedAt ? (nowMs - Date.parse(j.postedAt)) / 86_400_000 : Number.POSITIVE_INFINITY;

    const buckets = {
      '<=3d': r.jobs.filter((j) => ageDays(j) <= 3).length,
      '4-7d': r.jobs.filter((j) => ageDays(j) > 3 && ageDays(j) <= 7).length,
      '8-14d': r.jobs.filter((j) => ageDays(j) > 7 && ageDays(j) <= 14).length,
      '>14d': r.jobs.filter((j) => ageDays(j) > 14).length,
      undated: r.jobs.filter((j) => !j.postedAt).length,
    };
    console.log('[live] freshness buckets', buckets);

    const aiTitles = r.jobs.filter((j) => /\b(ai|ml|llm|machine learning|applied)\b/i.test(j.title));
    console.log(`[live] AI-titled roles: ${aiTitles.length}`);

    const ranked = r.jobs
      .map((j) => ({ j, p: scoreJob(j, { roleCategories: ['AI Engineer', 'Software Engineer', 'Machine Learning Engineer'] }) }))
      .sort((a, b) => b.p.score - a.p.score);
    console.log(
      `[live] top 5 by priority:\n${ranked
        .slice(0, 5)
        .map((x) => `  ${x.p.score} ${x.p.band} ${x.j.company} — ${x.j.title.slice(0, 60)}`)
        .join('\n')}`,
    );

    expect(r.errors, `board errors: ${JSON.stringify(r.errors)}`).toEqual([]);
    expect(r.jobs.length).toBeGreaterThan(50);
    expect(dated / r.jobs.length).toBeGreaterThan(0.95);

    for (const job of r.jobs.slice(0, 200)) {
      expect(() => jobSchema.parse(job)).not.toThrow();
    }
  }, 120_000);
});
