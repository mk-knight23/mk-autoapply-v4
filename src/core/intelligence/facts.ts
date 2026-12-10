/**
 * Profile facts → answer-engine facts.
 *
 * The answer engine only reads verified facts. Rather than passing a boolean
 * around (easy to get wrong), unverified facts are written under a suffixed key
 * so they can never be read by accident — `readFact` refuses the suffixed form
 * explicitly, and the plain key simply will not exist.
 */
import type { ProfileFact } from '../schemas/profile';

export const UNVERIFIED_SUFFIX = ':unverified';

/** Facts the Profile Review screen must confirm before live mode is allowed. */
export const REQUIRED_CONFIRMATIONS = [
  'identity.fullName',
  'identity.email',
  'location.city',
  'location.country',
  'experience.years',
  'auth.requiresSponsorship',
  'availability.salaryExpectation',
] as const;

/** Build the map handed to `answerQuestion`. Unverified facts are quarantined. */
export function toAnswerFacts(facts: ProfileFact[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const fact of facts ?? []) {
    const value = String(fact.value ?? '').trim();
    if (!value) continue;
    const key = fact.verified ? fact.key : `${fact.key}${UNVERIFIED_SUFFIX}`;
    out.set(key, value);
  }
  return out;
}

/** Keys whose current value the user has not yet confirmed. */
export function factsNeedingConfirmation(facts: ProfileFact[]): { key: string; value: string }[] {
  return (facts ?? [])
    .filter((f) => !f.verified && String(f.value ?? '').trim().length > 0)
    .map((f) => ({ key: f.key, value: f.value }));
}

/** Conflicts recorded at import time, surfaced for the review screen. */
export function conflictsRequiringDecision(
  conflicts: { key: string; v2Value: string; hardcodedValue: string; note: string }[],
): { key: string; v2Value: string; hardcodedValue: string; note: string }[] {
  return (conflicts ?? []).filter((c) => c.key && (c.v2Value !== c.hardcodedValue));
}

/**
 * Live submission is allowed only when every required fact exists, is
 * non-empty, and is verified. Missing is not the same as verified: a blank
 * email must block, not silently pass.
 */
export function isProfileConfirmed(
  facts: ProfileFact[],
  requiredKeys: readonly string[] = REQUIRED_CONFIRMATIONS,
): { confirmed: boolean; missing: string[]; unverified: string[] } {
  const byKey = new Map<string, ProfileFact>();
  for (const f of facts ?? []) byKey.set(f.key, f);

  const missing: string[] = [];
  const unverified: string[] = [];

  for (const key of requiredKeys) {
    const fact = byKey.get(key);
    if (!fact || !String(fact.value ?? '').trim()) {
      missing.push(key);
      continue;
    }
    if (!fact.verified) unverified.push(key);
  }

  return { confirmed: missing.length === 0 && unverified.length === 0, missing, unverified };
}

/** Mark facts confirmed. Returns the updated array; the caller persists it. */
export function confirmFacts(facts: ProfileFact[], keys: string[], at: string): ProfileFact[] {
  const wanted = new Set(keys);
  return (facts ?? []).map((f) =>
    wanted.has(f.key) ? { ...f, verified: true, confirmedAt: at, source: 'user_confirmed' as const, updatedAt: at } : f,
  );
}
