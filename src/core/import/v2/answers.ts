/**
 * V2 answer-bank importer.
 *
 * V2 shipped two files that together form the bank:
 *  - `answers.json`            — 204 curated, non-blank rules
 *  - `logs/unknown_questions.json` — every question ever seen; the non-blank
 *    entries duplicate answers.json, the 243 blank ones are genuinely
 *    unresolved and become the V4 triage queue.
 *
 * Sensitive voluntary self-identification questions (gender, race, veteran
 * status, disability, pronouns) are marked so auto-fill can never apply them
 * without explicit user action (spec §8).
 */
import { normalizeQuestion, fnv1a64 } from '../../dedupe/normalize';
import { inferIntent } from '../../intelligence/intent';
import type { Answer, UnknownQuestion } from '../../schemas/resume';

export { inferIntent };

const SENSITIVE_PATTERNS = [
  /\bgender\b/, /\bsex\b/, /\brace\b/, /\bethnic/, /\bhispanic\b/, /\bpronoun/,
  /\bveteran\b/, /\bdisabilit/, /\bcc-?305\b/, /\bsexual orientation\b/,
  /\btransgender\b/, /\bself-?identif/,
];

export const isSensitiveQuestion = (question: string): boolean => {
  const q = question.toLowerCase();
  return SENSITIVE_PATTERNS.some((re) => re.test(q));
};

export const answerId = (questionNorm: string) => `ans:${fnv1a64(questionNorm)}`;
export const unknownId = (questionNorm: string) => `uq:${fnv1a64(questionNorm)}`;

export interface V2AnswerImport {
  answers: Answer[];
  unknownQuestions: UnknownQuestion[];
  counts: {
    fromBank: number;
    fromOverflow: number;
    open: number;
    /** Bank entries that collapsed onto an existing normalised question. */
    collisions: number;
  };
}

export function importV2Answers(
  answersJson: Record<string, unknown>,
  unknownJson: Record<string, unknown>,
  now: string = new Date().toISOString(),
): V2AnswerImport {
  const answers: Answer[] = [];
  const unknownQuestions: UnknownQuestion[] = [];
  const seen = new Set<string>();
  let fromBank = 0;
  let fromOverflow = 0;
  let open = 0;
  let collisions = 0;

  const push = (question: string, rawAnswer: string, source: 'imported_v2' | 'learned'): boolean => {
    const questionNorm = normalizeQuestion(question);
    const value = String(rawAnswer ?? '').trim();
    if (!questionNorm || !value) return false;
    if (seen.has(questionNorm)) return false;
    seen.add(questionNorm);
    answers.push({
      id: answerId(questionNorm),
      question: question.trim(),
      questionNorm,
      answer: value,
      intent: inferIntent(question),
      inputType: 'unknown',
      confidence: 'HIGH',
      sensitive: isSensitiveQuestion(question),
      source,
      updatedAt: now,
    });
    return true;
  };

  // The curated bank is authoritative. Case/whitespace duplicates inside it
  // (V2 has 3: "Desired Salary"/"Desired salary", a trailing-space
  // "Legal Address", and two casings of the US-citizenship question) collapse
  // onto one rule — that is correct, but it must be counted, not hidden.
  for (const [question, value] of Object.entries(answersJson)) {
    const questionNorm = normalizeQuestion(question);
    if (seen.has(questionNorm)) {
      collisions += 1;
      continue;
    }
    if (push(question, String(value ?? ''), 'imported_v2')) fromBank += 1;
  }

  for (const [question, value] of Object.entries(unknownJson)) {
    const text = String(value ?? '').trim();
    const questionNorm = normalizeQuestion(question);
    if (!questionNorm) continue;

    if (text) {
      // Resolved over time in V2 — keep it only if the curated bank lacks it.
      if (push(question, text, 'learned')) fromOverflow += 1;
      continue;
    }
    if (seen.has(questionNorm)) continue;

    seen.add(questionNorm);
    unknownQuestions.push({
      id: unknownId(questionNorm),
      question: question.trim(),
      questionNorm,
      platform: '',
      jobId: null,
      inputType: 'unknown',
      options: [],
      suggestedAnswer: '',
      confidence: 'UNKNOWN',
      status: 'OPEN',
      resolvedAnswerId: null,
      occurrences: 1,
      firstSeenAt: now,
      lastSeenAt: now,
    });
    open += 1;
  }

  return {
    answers,
    unknownQuestions,
    counts: { fromBank, fromOverflow, open, collisions },
  };
}
