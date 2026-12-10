/**
 * Eligibility gate.
 *
 * V2's rule was implicit: try everything, let the platform reject it. That
 * produced 1,293 qualification blockers and 933 offsite skips — accurate, but
 * wasteful, and it created no record of *why* a job was never attempted.
 *
 * V4 filters explicitly and separately tracks two outcomes:
 *
 *   eligible: false      → do not queue. Terminal INELIGIBLE with specific reasons.
 *   liveBlocked: true    → queue and prepare, but never submit.
 *
 * Keeping those apart matters: an unconfirmed profile must not stop discovery,
 * only submission. Otherwise a user cannot build a queue before reviewing their
 * own facts.
 */
import type { BlockReason } from '../schemas/common';
import type { RemoteMode } from '../schemas/platform';
import { normalizeCompany, normalizeTitle } from '../dedupe/normalize';

export interface EligibilityJob {
  title: string;
  company: string;
  location: string;
  remoteMode: RemoteMode;
  postedAt: string | null;
  platform: string;
  description?: string;
}

export interface EligibilitySettings {
  /** Role families the user actually wants. */
  roleCategories: string[];
  /** Permitted locations for onsite roles. */
  locations: string[];
  remoteOnly: boolean;
  blockedCompanies: string[];
  maxAgeDays?: number;
  /** True only after the Profile Review screen has been confirmed. */
  profileConfirmed: boolean;
}

export interface EligibilityContext {
  pendingQuestions?: string[];
  trapDetected?: boolean;
}

export interface EligibilityResult {
  eligible: boolean;
  blockers: BlockReason[];
  liveBlocked: boolean;
  liveBlockers: BlockReason[];
  notes: string[];
}

const PLACEHOLDER_TITLES = new Set(['', 'untitled', 'unknown', 'n a', 'none']);

function titleMatchesCategories(title: string, categories: string[]): boolean {
  const t = normalizeTitle(title);
  if (!t || PLACEHOLDER_TITLES.has(t)) return false;

  for (const raw of categories) {
    const c = normalizeTitle(raw);
    if (!c) continue;
    if (t.includes(c)) return true;
    // Token-subset match: "AI Engineer" satisfies category "AI Engineer" and
    // category "AI"; it does not satisfy "Machine Learning Engineer".
    const catTokens = c.split(' ').filter((w) => w.length > 1);
    if (catTokens.length === 0) continue;
    const titleTokens = new Set(t.split(' '));
    if (catTokens.every((w) => titleTokens.has(w))) return true;
  }
  return false;
}

function locationPermitted(location: string, allowed: string[]): boolean {
  const l = (location ?? '').toLowerCase();
  if (!l) return false;
  for (const raw of allowed) {
    const a = (raw ?? '').trim().toLowerCase();
    if (!a) continue;
    if (l.includes(a) || a.includes(l)) return true;
  }
  return false;
}

export function evaluateEligibility(
  job: EligibilityJob,
  settings: EligibilitySettings,
  context: EligibilityContext = {},
): EligibilityResult {
  const blockers: BlockReason[] = [];
  const notes: string[] = [];

  const add = (b: BlockReason, note: string) => {
    if (!blockers.includes(b)) blockers.push(b);
    notes.push(note);
  };

  // 1. Role family.
  if (!titleMatchesCategories(job.title, settings.roleCategories)) {
    add('INELIGIBLE', `role "${job.title || '(empty)'}" is outside the configured role categories`);
    add('ROLE_MISMATCH', `title did not match: ${settings.roleCategories.join(', ') || '(none configured)'}`);
  }

  // 2. Remote / onsite preference.
  if (settings.remoteOnly) {
    if (job.remoteMode === 'onsite') {
      add('INELIGIBLE', 'onsite role while remote-only is enabled');
      add('LOCATION_MISMATCH', 'onsite work type');
    } else if (job.remoteMode === 'hybrid') {
      notes.push('hybrid role — allowed under remote-only, but requires office days');
    }
  } else if (job.remoteMode !== 'remote') {
    if (!locationPermitted(job.location, settings.locations)) {
      add('INELIGIBLE', `location "${job.location || '(unknown)'}" is not in the permitted list`);
      add('LOCATION_MISMATCH', 'location filter');
    }
  }

  // 3. Company blocklist.
  const company = normalizeCompany(job.company ?? '');
  if (company) {
    for (const blocked of settings.blockedCompanies ?? []) {
      const b = normalizeCompany(blocked);
      if (b && (company === b || company.includes(b))) {
        add('INELIGIBLE', `company "${job.company}" is on the blocklist`);
        add('COMPANY_BLOCKED', `blocked company match: ${blocked}`);
        break;
      }
    }
  }

  // 4. Posting age.
  if (settings.maxAgeDays && job.postedAt) {
    const posted = new Date(job.postedAt).getTime();
    if (Number.isFinite(posted)) {
      const ageDays = (Date.now() - posted) / 86400000;
      if (ageDays > settings.maxAgeDays) {
        add('INELIGIBLE', `posting is ${Math.round(ageDays)} days old (limit ${settings.maxAgeDays})`);
        add('JOB_TOO_OLD', 'posting age filter');
      }
    }
  }

  // Live gates — these do not stop queueing.
  const liveBlockers: BlockReason[] = [];
  if (!settings.profileConfirmed) {
    liveBlockers.push('PROFILE_UNCONFIRMED');
    notes.push('profile facts are unconfirmed — queueing allowed, submission blocked');
  }
  if ((context.pendingQuestions ?? []).length > 0) {
    liveBlockers.push('UNANSWERED_REQUIRED_QUESTION');
    notes.push(`${context.pendingQuestions!.length} required question(s) still unanswered`);
  }
  if (context.trapDetected) {
    liveBlockers.push('ANTI_AUTOMATION_TRAP');
    notes.push('anti-automation trap detected on the form — requires a human');
  }

  return {
    eligible: blockers.length === 0,
    blockers,
    liveBlocked: liveBlockers.length > 0,
    liveBlockers,
    notes,
  };
}
