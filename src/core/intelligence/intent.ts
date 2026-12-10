/**
 * Canonical screening-question intents (spec §8, tier 3).
 *
 * One shared taxonomy used by the importer, the answer engine and the unknown
 * question triage UI. Ordering matters: the first matching rule wins, so
 * specific families come before generic ones.
 */
export const INTENT_RULES: readonly [RegExp, string][] = [
  // Sensitive self-identification — never derived, only used to block.
  [/\bgender\b|\bsex\b/, 'identity.gender'],
  [/\brace\b|\bethnic/, 'identity.race'],
  [/\bveteran\b|\bvevraa\b/, 'identity.veteran'],
  [/\bdisabilit|\bcc-?\s?305\b/, 'identity.disability'],
  [/\bpronoun/, 'identity.pronouns'],
  [/\bsexual orientation\b/, 'identity.orientation'],

  [/\b(desired salary|expected salary|salary expectation|salary expectations|compensation|salary range|total comp|expected compensation|salary requirement)/, 'salary.expected'],
  [/\b(hourly rate|per hour|\/hr|w2 rate)/, 'salary.hourly'],
  [/\b(when can you start|available to start|start date|notice period|earliest start|date available|able to join)/, 'availability.start'],
  [/\bsponsor/, 'auth.sponsorship'],
  [/\b(visa status|visa type|what type of visa)/, 'auth.visa'],
  [/\b(authorized to work|legally authorized|legal right to (live and )?work|right to work|eligible to work|authorized to work in the)/, 'auth.work'],
  [/\b(relocat)/, 'availability.relocation'],
  [/\b(work remotely|remote work|comfortable working remotely|work from home)/, 'availability.remote'],
  [/\b(contractor|b2b|contract basis)/, 'availability.contract'],
  [/\b(years of|how many years)/, 'experience.years'],
  [/\b(linkedin)/, 'link.linkedin'],
  [/\b(github)/, 'link.github'],
  [/\b(portfolio|personal website|personal url)/, 'link.portfolio'],
  [/\b(highest.*education|level of education|degree)/, 'education.level'],
  [/\b(university|college|undergraduate institution|school)/, 'education.institution'],
  [/\b(certification|licensure)/, 'education.certification'],
  [/\b(how did you hear|where did you hear|find out about)/, 'referral.source'],
  [/\b(referred|referral)/, 'referral.employee'],
  [/\b(at least 18|18 years of age|18 or older)/, 'age.minimum'],
  [/\b(clearance)/, 'clearance.level'],
  [/\b(time ?zone)/, 'availability.timezone'],
  [/\b(government employee|current or former employee of any government)/, 'history.government'],
  [/\b(previously applied|previously worked|ever been employed)/, 'history.previous'],
  [/\b(non-?compete|non-?solicitation|restrictive covenant)/, 'legal.noncompete'],
  [/\b(travel)/, 'availability.travel'],
  [/\b(citizenship|nationality)/, 'identity.citizenship'],
  [/\bcurrent country|country of residence|what country|which country\b/, 'identity.country'],
  [/\b(language)/, 'skills.language'],
];

/** Intents that must never be inferred from profile data (spec §8). */
export const SENSITIVE_INTENTS: ReadonlySet<string> = new Set([
  'identity.gender',
  'identity.race',
  'identity.veteran',
  'identity.disability',
  'identity.pronouns',
  'identity.orientation',
]);

export function inferIntent(question: string): string {
  const q = (question ?? '').toLowerCase();
  for (const [re, intent] of INTENT_RULES) if (re.test(q)) return intent;
  return 'uncategorized';
}
