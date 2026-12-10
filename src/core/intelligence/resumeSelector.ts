/**
 * Resume selection.
 *
 * Scores existing library entries against a job and returns the best one. It
 * never edits a resume, never adds a qualification, and refuses to pick a
 * resume that has no active version (there would be nothing to upload).
 */
import type { Resume } from '../schemas/resume';

export interface ResumePick {
  resumeId: string;
  versionId: string;
  path: string;
  score: number;
  reasons: string[];
}

export interface ResumeJob {
  title: string;
  description?: string;
  requiredSkills?: string[];
}

/**
 * Category signal weights. Specific families outweigh the generic "software"
 * bucket, so "AI Engineer" does not lose to "Software Engineer" on the word
 * "engineer" alone.
 */
const CATEGORY_PATTERNS: Record<Resume['category'], { re: RegExp; weight: number } | null> = {
  ai: {
    weight: 8,
    re: /\b(ai|a\.i\.|ml|machine learning|llm|genai|generative|nlp|deep learning|agentic|rag|prompt|applied ai|ai agent)\b/i,
  },
  client: {
    weight: 8,
    re: /\b(solutions?|forward deployed|client|consulting|consultant|presales|pre-?sales|sales engineer|account manager|partner)\b/i,
  },
  support: {
    weight: 8,
    re: /\b(support|helpdesk|help desk|service desk|qa|quality assurance|technician|operations|troubleshooting)\b/i,
  },
  software: {
    weight: 4,
    re: /\b(software|full ?stack|back ?end|front ?end|developer|engineer|programmer|web)\b/i,
  },
  general: null,
};

/** Fallback preference when nothing scores. */
const FALLBACK_ORDER: Resume['category'][] = ['general', 'software', 'ai', 'client', 'support'];

const usable = (r: Resume): boolean =>
  Boolean(r.activeVersionId && (r.path || r.activeVersionId) && r.name);

export function scoreResume(job: ResumeJob, resume: Resume): { score: number; reasons: string[] } {
  const title = job.title ?? '';
  const description = job.description ?? '';
  const skills = (job.requiredSkills ?? []).join(' ');
  const reasons: string[] = [];
  let score = 0;

  const cat = CATEGORY_PATTERNS[resume.category];
  if (cat && cat.re.test(title)) {
    score += cat.weight;
    reasons.push(`title matches ${resume.category} category`);
  } else if (cat && cat.re.test(description)) {
    score += Math.round(cat.weight / 4);
    reasons.push(`description matches ${resume.category} category`);
  }

  for (const target of resume.targetTitles ?? []) {
    const t = target.trim().toLowerCase();
    if (t && title.toLowerCase().includes(t)) {
      score += 5;
      reasons.push(`title equals target "${target}"`);
      break;
    }
  }

  let tagHits = 0;
  for (const tag of resume.tags ?? []) {
    const t = tag.trim().toLowerCase();
    if (!t) continue;
    if (title.toLowerCase().includes(t)) {
      score += 2;
      tagHits += 1;
      reasons.push(`tag "${tag}" in title`);
      if (tagHits >= 3) break;
    }
  }

  if (tagHits < 3) {
    let hits = 0;
    for (const tag of resume.tags ?? []) {
      const t = tag.trim().toLowerCase();
      if (!t || title.toLowerCase().includes(t)) continue;
      if (description.toLowerCase().includes(t) || skills.toLowerCase().includes(t)) {
        score += 1;
        hits += 1;
        reasons.push(`tag "${tag}" in description`);
        if (hits >= 3) break;
      }
    }
  }

  return { score: Math.max(0, score), reasons };
}

export function selectResume(job: ResumeJob, library: Resume[]): ResumePick | null {
  const candidates = (library ?? []).filter(usable);
  if (candidates.length === 0) return null;

  const scored = candidates
    .map((resume) => ({ resume, ...scoreResume(job, resume) }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      // Deterministic: category preference, then id.
      const ca = FALLBACK_ORDER.indexOf(a.resume.category);
      const cb = FALLBACK_ORDER.indexOf(b.resume.category);
      if (ca !== cb) return ca - cb;
      return a.resume.id.localeCompare(b.resume.id);
    });

  const best = scored[0];

  if (best.score > 0) {
    return {
      resumeId: best.resume.id,
      versionId: best.resume.activeVersionId as string,
      path: best.resume.path,
      score: best.score,
      reasons: best.reasons,
    };
  }

  // Nothing matched: prefer a general-purpose resume, then software, then the
  // first usable entry. Say so, rather than pretending the choice was earned.
  for (const category of FALLBACK_ORDER) {
    const hit = scored.find((s) => s.resume.category === category);
    if (hit) {
      return {
        resumeId: hit.resume.id,
        versionId: hit.resume.activeVersionId as string,
        path: hit.resume.path,
        score: 0,
        reasons: ['no signal matched; using general-purpose fallback'],
      };
    }
  }

  return null;
}
