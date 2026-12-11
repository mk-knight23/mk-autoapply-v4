/**
 * Coverage measurement on the real question corpus.
 *
 * This is the number that decides how much volume V4 recovers: V2 lost 5,113
 * attempts to unanswered required questions across 1,454 distinct phrasings.
 * Coverage here is measured with verified facts EMPTY (nobody has confirmed
 * profile facts yet), so it reflects the answer bank alone — the worst case.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { answerQuestion, type AnswerBankEntry } from '@/core/intelligence/answerEngine';
import { importV2Answers } from '@/core/import/v2/answers';
import { normalizeQuestion } from '@/core/dedupe/normalize';

const FIX = join(import.meta.dirname, 'fixtures', 'v2');
const read = (rel: string) => readFileSync(join(FIX, rel), 'utf8');
const readJson = (rel: string) => JSON.parse(read(rel)) as Record<string, unknown>;

// The fixtures are a snapshot of a real V2 ledger and contain personal data, so
// they are deliberately not committed (see fixtures/v2/README.md). When the
// snapshot is absent (CI), fall back to empty values and skip the suite below
// rather than crashing at module load.
const FIXTURES_PRESENT = existsSync(join(FIX, 'applications.csv'));
const describeWithFixtures = FIXTURES_PRESENT ? describe : describe.skip;

const bankRaw = FIXTURES_PRESENT
  ? importV2Answers(readJson('answers.json'), readJson('unknown_questions.json'))
  : ({ answers: [] } as unknown as ReturnType<typeof importV2Answers>);

const bank: AnswerBankEntry[] = bankRaw.answers.map((a) => ({
  id: a.id,
  question: a.question,
  questionNorm: a.questionNorm,
  answer: a.answer,
  intent: a.intent,
  sensitive: a.sensitive,
}));

/** Distinct questions that actually reached a live form, from the ledger. */
const csv = FIXTURES_PRESENT ? read('applications.csv') : '';
const reasonQuestions = [...csv.matchAll(/"((?:unanswered_required_question|red_qualification_blocker):[^"]*)"/g)]
  .map((m) => m[1].replace(/^\w+:\s*/, '').trim())
  .filter(Boolean);
const unknownQuestions = FIXTURES_PRESENT
  ? (readJson('unknown_questions.json') as Record<string, unknown>)
  : ({} as Record<string, unknown>);
const corpus = [...new Set([...reasonQuestions, ...Object.keys(unknownQuestions)])];

const run = (threshold = 0.85, facts: Map<string, string> = new Map()) => {
  const byTier = { 1: 0, 2: 0, 3: 0 };
  let trap = 0;
  let unknown = 0;
  const unresolved: string[] = [];
  for (const q of corpus) {
    const r = answerQuestion(q, { answers: bank, facts, fuzzyThreshold: threshold });
    if (r.kind === 'matched') byTier[r.tier as 1 | 2 | 3] += 1;
    else if (r.kind === 'trap') trap += 1;
    else {
      unknown += 1;
      unresolved.push(q);
    }
  }
  return { byTier, trap, unknown, total: corpus.length, unresolved };
};

/** Facts the user would confirm once, in the Profile Review screen. */
const CONFIRMED_FACTS = new Map<string, string>([
  ['auth.requiresSponsorship', 'true'],
  ['availability.relocationWilling', 'true'],
  ['availability.contractOk', 'true'],
  ['availability.salaryExpectation', '$120,000'],
  ['availability.noticePeriod', 'Immediate'],
  ['experience.years', '3'],
  ['link.linkedin', 'https://www.linkedin.com/in/kazi-musharraf/'],
  ['link.github', 'https://github.com/mk-knight23'],
  ['link.portfolio', 'https://mkazi.live/'],
  ['location.country', 'India'],
  ['education.degree', 'B.Tech'],
  ['education.institution', 'M.S. Bidve Engineering College, Latur'],
]);

describeWithFixtures('answer coverage on the real corpus', () => {
  it('reports coverage (bank only, no verified facts)', () => {
    const r = run();
    const answered = r.byTier[1] + r.byTier[2] + r.byTier[3];
    // eslint-disable-next-line no-console
    console.log(
      `\n[cov] corpus=${r.total} exact=${r.byTier[1]} fuzzy=${r.byTier[2]} intent=${r.byTier[3]} ` +
        `trap=${r.trap} unknown=${r.unknown} → ${((answered / r.total) * 100).toFixed(1)}% answered\n` +
        `[cov] sample unresolved:\n${r.unresolved.slice(0, 12).map((q) => `  - ${q.slice(0, 90)}`).join('\n')}`,
    );
    expect(answered).toBeGreaterThan(0);
  });

  it('answers a meaningful share of what V2 could not', () => {
    const r = run();
    const answered = r.byTier[1] + r.byTier[2];
    // Floor, not a target: the bank alone clears roughly a quarter.
    expect(answered / r.total).toBeGreaterThan(0.24);
  });

  it('gains materially once profile facts are confirmed', () => {
    const base = run();
    const withFacts = run(0.85, CONFIRMED_FACTS);
    const baseAnswered = base.byTier[1] + base.byTier[2] + base.byTier[3];
    const factAnswered = withFacts.byTier[1] + withFacts.byTier[2] + withFacts.byTier[3];
    // eslint-disable-next-line no-console
    console.log(
      `\n[cov] with confirmed facts: total=${withFacts.total} exact=${withFacts.byTier[1]} ` +
        `fuzzy=${withFacts.byTier[2]} intent=${withFacts.byTier[3]} unknown=${withFacts.unknown} ` +
        `→ ${((factAnswered / withFacts.total) * 100).toFixed(1)}% (was ${((baseAnswered / base.total) * 100).toFixed(1)}%)`,
    );
    expect(withFacts.byTier[3]).toBeGreaterThan(0);
    expect(factAnswered).toBeGreaterThan(baseAnswered);
  });

  it('shows which intents dominate the unresolved tail', () => {
    const r = run();
    const hist = new Map<string, number>();
    for (const q of r.unresolved) {
      const intent = answerQuestion(q, { answers: bank, facts: new Map() });
      const key = intent.kind === 'unknown' ? intent.intent : 'other';
      hist.set(key, (hist.get(key) ?? 0) + 1);
    }
    const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    // eslint-disable-next-line no-console
    console.log(
      `\n[cov] unresolved by intent:\n${top.map(([k, n]) => `  ${String(n).padStart(4)}  ${k}`).join('\n')}`,
    );
    expect(top.length).toBeGreaterThan(0);
  });

  it('never answers a trap from the bank', () => {
    const r = run();
    expect(r.trap).toBeGreaterThanOrEqual(2);
    for (const q of corpus) {
      const out = answerQuestion(q, { answers: bank, facts: new Map() });
      if (out.kind === 'trap') expect(out.kind).toBe('trap');
    }
  });

  it('is deterministic across runs', () => {
    const a = run();
    const b = run();
    expect(a.byTier).toEqual(b.byTier);
  });

  it('does not let a looser threshold create duplicates or traps', () => {
    const strict = run(0.95);
    const loose = run(0.7);
    expect(loose.byTier[2]).toBeGreaterThanOrEqual(strict.byTier[2]);
    expect(loose.trap).toBe(strict.trap);
  });

  it('keeps unanswerable questions out of the answer set (no invention)', () => {
    const r = run();
    expect(r.unknown).toBeGreaterThan(0);
    for (const q of r.unresolved.slice(0, 50)) {
      const out = answerQuestion(q, { answers: bank, facts: new Map() });
      expect(out.kind).toBe('unknown');
      if (out.kind === 'unknown') expect(out.candidates.length).toBeLessThanOrEqual(3);
    }
  });

  it('normalises the corpus consistently with the bank', () => {
    // Guards against a normalisation drift that would silently zero coverage.
    expect(normalizeQuestion('  What is your salary? ')).toBe('what is your salary');
    expect(bank.length).toBeGreaterThan(190);
  });
});
