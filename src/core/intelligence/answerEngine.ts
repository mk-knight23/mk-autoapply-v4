/**
 * Four-tier answer engine.
 *
 *   trap guard  → exact → fuzzy → semantic intent → (tier 4 AI, gated + suggest-only)
 *
 * Guarantees:
 *  - A detected anti-automation trap is never answered, even if the bank has a
 *    value for it. V2 stored "Nelly" as an answer; using it would expose the
 *    account as automated.
 *  - Tier 3 only reads *verified* profile facts and never derives a sensitive
 *    characteristic. An explicit banked answer is allowed, because the user
 *    entered it themselves.
 *  - An unmatched question returns `unknown` with the closest candidates; it is
 *    never invented.
 */
import type { Confidence } from '../schemas/common';
import { normalizeQuestion } from '../dedupe/normalize';
import { detectQuestionTrap, type TrapVerdict } from './trapDetector';
import { SENSITIVE_INTENTS, inferIntent } from './intent';

export interface AnswerBankEntry {
  id: string;
  question: string;
  questionNorm: string;
  answer: string;
  intent: string;
  sensitive: boolean;
}

export interface AnswerContext {
  answers: AnswerBankEntry[];
  /** VERIFIED profile facts only, keyed by canonical fact key. */
  facts: Map<string, string>;
  fuzzyThreshold?: number;
}

export type AnswerOutcome =
  | {
      kind: 'matched';
      answer: string;
      tier: 1 | 2 | 3 | 4;
      confidence: Confidence;
      intent: string;
      sourceId: string | null;
      /** True when the resolved question is voluntary self-identification. */
      sensitive: boolean;
      rationale: string;
    }
  | { kind: 'trap'; verdict: TrapVerdict }
  | {
      kind: 'unknown';
      reason: 'empty' | 'no_match' | 'low_confidence' | 'sensitive' | 'no_verified_fact';
      intent: string;
      candidates: { question: string; score: number }[];
    };

/* ------------------------------------------------------------------ */
/* Similarity                                                          */
/* ------------------------------------------------------------------ */

const charBigrams = (s: string): Map<string, number> => {
  const out = new Map<string, number>();
  const t = s.replace(/\s+/g, ' ');
  for (let i = 0; i < t.length - 1; i += 1) {
    const bg = t.slice(i, i + 2);
    out.set(bg, (out.get(bg) ?? 0) + 1);
  }
  return out;
};

const tokens = (s: string): Set<string> => new Set(s.split(' ').filter((w) => w.length > 1));

/**
 * Blended similarity in [0,1]: Sørensen–Dice over character bigrams (≈ Python
 * difflib's ratio, which V2 thresholded at 0.85) plus an overlap coefficient
 * over tokens, which is what actually distinguishes "salary" questions from
 * "years of experience" ones.
 */
export function similarity(a: string, b: string): number {
  const x = normalizeQuestion(a);
  const y = normalizeQuestion(b);
  if (!x || !y) return 0;
  if (x === y) return 1;

  const A = charBigrams(x);
  const B = charBigrams(y);
  let shared = 0;
  let total = 0;
  for (const [bg, n] of A) {
    total += n;
    const m = B.get(bg);
    if (m) shared += Math.min(n, m);
  }
  for (const n of B.values()) total += n;
  const dice = total === 0 ? 0 : (2 * shared) / total;

  const ta = tokens(x);
  const tb = tokens(y);
  if (ta.size === 0 || tb.size === 0) return dice;
  let overlap = 0;
  for (const t of ta) if (tb.has(t)) overlap += 1;
  const overlapCoef = overlap / Math.min(ta.size, tb.size);

  return Math.min(1, 0.6 * dice + 0.4 * overlapCoef);
}

/* ------------------------------------------------------------------ */
/* Tier 3 fact mapping                                                 */
/* ------------------------------------------------------------------ */

type FactKind = 'text' | 'bool' | 'list';

const INTENT_FACTS: Record<string, { keys: string[]; kind: FactKind }> = {
  'auth.sponsorship': { keys: ['auth.requiresSponsorship'], kind: 'bool' },
  'auth.work': { keys: ['auth.workAuthorizedCountries', 'auth.workAuthorized'], kind: 'text' },
  'auth.visa': { keys: ['auth.currentVisaStatus'], kind: 'text' },
  'salary.expected': { keys: ['availability.salaryExpectation'], kind: 'text' },
  'salary.hourly': { keys: ['availability.hourlyRate'], kind: 'text' },
  'availability.start': { keys: ['availability.earliestStart', 'availability.noticePeriod'], kind: 'text' },
  'availability.relocation': { keys: ['availability.relocationWilling'], kind: 'bool' },
  'availability.remote': { keys: ['location.remotePreference'], kind: 'text' },
  'availability.contract': { keys: ['availability.contractOk'], kind: 'bool' },
  'availability.timezone': { keys: ['availability.timezone'], kind: 'text' },
  'availability.travel': { keys: ['availability.travel'], kind: 'text' },
  'experience.years': { keys: ['experience.years'], kind: 'text' },
  'education.level': { keys: ['education.degree'], kind: 'text' },
  'education.institution': { keys: ['education.institution'], kind: 'text' },
  'education.certification': { keys: ['education.certifications'], kind: 'list' },
  'link.linkedin': { keys: ['link.linkedin'], kind: 'text' },
  'link.github': { keys: ['link.github'], kind: 'text' },
  'link.portfolio': { keys: ['link.portfolio'], kind: 'text' },
  'identity.country': { keys: ['location.country'], kind: 'text' },
  'identity.citizenship': { keys: ['identity.citizenship'], kind: 'text' },
  'age.minimum': { keys: ['identity.minimumAgeConfirmed'], kind: 'bool' },
  'clearance.level': { keys: ['identity.clearance'], kind: 'text' },
  'legal.noncompete': { keys: ['legal.noncompete'], kind: 'bool' },
  'history.government': { keys: ['history.governmentEmployee'], kind: 'bool' },
  'history.previous': { keys: ['history.workedHereBefore'], kind: 'bool' },
  'referral.source': { keys: ['referral.source'], kind: 'text' },
  'skills.language': { keys: ['skills.languages'], kind: 'list' },
};

/** Facts explicitly marked unverified are stored under a suffixed key. */
const UNVERIFIED_SUFFIX = ':unverified';

/**
 * Nouns that mean "general experience" rather than a named technology.
 * "How many years of work experience?" is answerable from one number; "how many
 * years of Kubernetes?" is not, unless the user confirmed that skill.
 */
const GENERIC_EXPERIENCE_NOUNS: ReadonlySet<string> = new Set([
  'work', 'professional', 'relevant', 'industry', 'total', 'software',
  'development', 'software development', 'engineering', 'software engineering',
  'overall', 'combined', 'hands on', 'technical', 'technology', 'product',
  'it', 'experience', 'saas', 'startup', 'b2b', 'enterprise', 'client',
  'customer facing', 'full stack', 'backend', 'frontend',
]);

const SKILL_PATTERNS: RegExp[] = [
  /years?\s+of\s+([a-z0-9+#.\- ]{2,40}?)\s+experience/,
  /experience\s+(?:with|in|using)\s+([a-z0-9+#.\- ]{2,40})/,
  /(?:with|in|using)\s+([a-z0-9+#.\- ]{2,40})$/,
];

/** The technology a "years of X" question is actually about, if any. */
export function extractSkillTarget(question: string): string | null {
  const q = (question ?? '')
    .toLowerCase()
    .replace(/[?!.;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  for (const re of SKILL_PATTERNS) {
    const m = re.exec(q);
    if (!m) continue;
    const cand = m[1].trim().replace(/\s+/g, ' ');
    if (!cand || GENERIC_EXPERIENCE_NOUNS.has(cand)) continue;
    return cand;
  }
  return null;
}

const skillFactKey = (skill: string): string =>
  `skill.${skill.replace(/[^a-z0-9+#.]/g, ' ').replace(/\s+/g, '.').replace(/\.+/g, '.').replace(/^\.|\.$/g, '')}.years`;

function readFact(facts: Map<string, string>, key: string): string | null {
  if (facts.has(`${key}${UNVERIFIED_SUFFIX}`)) return null;
  const raw = facts.get(key);
  if (raw == null) return null;
  const value = String(raw).trim();
  return value ? value : null;
}

function renderFact(value: string, kind: FactKind): string {
  if (kind === 'bool') {
    const v = value.toLowerCase();
    if (['true', 'yes', '1', 'y'].includes(v)) return 'Yes';
    if (['false', 'no', '0', 'n'].includes(v)) return 'No';
  }
  if (kind === 'list') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map(String).join(', ');
    } catch {
      /* plain comma string already */
    }
  }
  return value;
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

export function answerQuestion(question: string, ctx: AnswerContext): AnswerOutcome {
  // 0. Trap guard runs first, before any lookup, so a banked honeypot answer is
  //    unreachable by construction.
  const trap = detectQuestionTrap(question);
  if (trap.isTrap) return { kind: 'trap', verdict: trap };

  const norm = normalizeQuestion(question);
  const intent = inferIntent(question);
  if (!norm) return { kind: 'unknown', reason: 'empty', intent, candidates: [] };

  const usable = ctx.answers.filter((a) => (a.answer ?? '').trim().length > 0);

  // 1. Exact.
  for (const entry of usable) {
    if (normalizeQuestion(entry.question) === norm || entry.questionNorm === norm) {
      return {
        kind: 'matched',
        answer: entry.answer.trim(),
        tier: 1,
        confidence: 'HIGH',
        intent: entry.intent || intent,
        sourceId: entry.id,
        sensitive: entry.sensitive,
        rationale: 'exact match in answer bank',
      };
    }
  }

  // 2. Fuzzy.
  const threshold = ctx.fuzzyThreshold ?? 0.85;
  let best: { entry: AnswerBankEntry; score: number } | null = null;
  for (const entry of usable) {
    const score = similarity(norm, entry.questionNorm || entry.question);
    if (!best || score > best.score) best = { entry, score };
  }
  if (best && best.score >= threshold) {
    return {
      kind: 'matched',
      answer: best.entry.answer.trim(),
      tier: 2,
      confidence: best.score >= 0.95 ? 'HIGH' : 'MEDIUM',
      intent: best.entry.intent || intent,
      sourceId: best.entry.id,
      sensitive: best.entry.sensitive,
      rationale: `fuzzy match ${best.score.toFixed(3)} >= ${threshold}`,
    };
  }

  // 3. Semantic intent against verified facts.
  if (SENSITIVE_INTENTS.has(intent)) {
    return { kind: 'unknown', reason: 'sensitive', intent, candidates: [] };
  }

  // Experience years is the one intent where a generic fact can be a lie:
  // answering "3" to "years with Rust" invents a skill. Require a per-skill fact.
  if (intent === 'experience.years') {
    const skill = extractSkillTarget(question);
    if (skill) {
      const key = skillFactKey(skill);
      const value = readFact(ctx.facts, key);
      if (!value) {
        return { kind: 'unknown', reason: 'no_verified_fact', intent, candidates: [] };
      }
      return {
        kind: 'matched',
        answer: value,
        tier: 3,
        confidence: 'MEDIUM',
        intent,
        sourceId: null,
        sensitive: false,
        rationale: `derived from verified per-skill fact ${key}`,
      };
    }
  }

  const mapping = INTENT_FACTS[intent];
  if (mapping) {
    for (const key of mapping.keys) {
      const value = readFact(ctx.facts, key);
      if (value) {
        return {
          kind: 'matched',
          answer: renderFact(value, mapping.kind),
          tier: 3,
          confidence: 'MEDIUM',
          intent,
          sourceId: null,
          sensitive: false,
          rationale: `derived from verified profile fact ${key}`,
        };
      }
    }
    return { kind: 'unknown', reason: 'no_verified_fact', intent, candidates: [] };
  }

  const candidates = best
    ? ctx.answers
        .map((e) => ({ question: e.question, score: similarity(norm, e.questionNorm || e.question) }))
        .filter((c) => c.score > 0.4)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
    : [];

  return {
    kind: 'unknown',
    reason: best && best.score > 0.4 ? 'low_confidence' : 'no_match',
    intent,
    candidates,
  };
}
