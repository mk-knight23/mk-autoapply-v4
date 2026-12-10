/**
 * V2 profile importer (spec §6).
 *
 * Deliberately preserves contradictions instead of silently picking a winner.
 * V2's `profile.json` says `city: "Remote"` while its form filler hard-coded
 * "Pune, Maharashtra, India" on every application; it claims international
 * remote preference while answering "No" to US work authorization and "Yes" to
 * sponsorship. Those are claims filed on 1,904 live applications, so V4 imports
 * every value as UNVERIFIED and lists the conflicts for the user to resolve in
 * the Profile Review screen. Live submission stays blocked until
 * `factsConfirmed` is true.
 */
import { fnv1a64 } from '../../dedupe/normalize';
import type { Profile, ProfileFact } from '../../schemas/profile';

/** Shape of V2's profile.json (loosely typed — it is user-edited JSON). */
export interface V2Profile {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  headline?: string;
  email?: string;
  phone?: string;
  phoneIndia?: string;
  phoneUae?: string;
  phoneUsa?: string;
  city?: string;
  country?: string;
  linkedin?: string;
  github?: string;
  website?: string;
  portfolio?: string;
  yearsOfExperience?: string | number;
  currentCompany?: string;
  currentTitle?: string;
  previousCompany?: string;
  previousTitle?: string;
  degree?: string;
  college?: string;
  graduationYear?: string;
  cgpa?: string;
  certifications?: string[];
  workPreference?: string;
  targetMarkets?: string[];
  resumePath?: string;
  resumeVariants?: Record<string, string>;
}

export interface ProfileConflict {
  key: string;
  v2Value: string;
  hardcodedValue: string;
  note: string;
}

export interface V2ProfileImport {
  profile: Profile;
  facts: ProfileFact[];
  conflicts: ProfileConflict[];
}

const factId = (key: string) => `fact:${fnv1a64(key)}`;

/**
 * Contradictions found in V2 by reading `core/common/form_filler.py`, where the
 * values actually submitted are hard-coded rather than read from profile.json.
 */
export function detectV2Conflicts(p: V2Profile): ProfileConflict[] {
  const conflicts: ProfileConflict[] = [];
  const city = (p.city ?? '').trim();
  if (city.toLowerCase() === 'remote') {
    conflicts.push({
      key: 'location.city',
      v2Value: city,
      hardcodedValue: 'Pune, Maharashtra, India',
      note: 'profile.json says "Remote", but form_filler.py submitted "Pune, Maharashtra, India" on every application.',
    });
  }
  if (/international remote/i.test(p.workPreference ?? '')) {
    conflicts.push({
      key: 'auth.work',
      v2Value: p.workPreference ?? '',
      hardcodedValue: 'No (not authorized to work in the US); requires sponsorship = Yes',
      note: 'Declares international remote work, but the form filler answered "No" to US work authorization while asserting sponsorship is required. Confirm the truthful answer.',
    });
  }
  conflicts.push({
    key: 'availability.salaryExpectation',
    v2Value: '(absent from profile.json)',
    hardcodedValue: '$120,000 USD',
    note: 'Salary expectation was hard-coded in form_filler.py, not sourced from the profile. Confirm the real figure and currency.',
  });
  if (String(p.yearsOfExperience ?? '').trim() === '3') {
    conflicts.push({
      key: 'experience.years',
      v2Value: String(p.yearsOfExperience),
      hardcodedValue: '3 (also hard-coded as the default answer)',
      note: '3 years total, 2 React, 2 TypeScript, 3 Python were auto-answered. Confirm these counts are accurate and current.',
    });
  }
  conflicts.push({
    key: 'location.city (forms)',
    v2Value: city || '(empty)',
    hardcodedValue: 'Pune, Maharashtra, India',
    note: 'Every location field was filled with Pune regardless of profile setting. V4 will use one confirmed value.',
  });
  return conflicts;
}

export function importV2Profile(p: V2Profile, now: string = new Date().toISOString()): V2ProfileImport {
  const years = Number.parseInt(String(p.yearsOfExperience ?? '0'), 10);
  const profileId = 'profile:primary';

  const profile: Profile = {
    id: profileId,
    fullName: p.fullName ?? `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim(),
    firstName: p.firstName ?? '',
    lastName: p.lastName ?? '',
    email: p.email ?? '',
    phone: p.phoneUsa ?? p.phone ?? '',
    alternatePhones: [p.phoneIndia ?? '', p.phoneUae ?? ''].filter(Boolean),
    location: {
      city: p.city ?? '',
      region: '',
      country: p.country ?? '',
      remotePreference: p.workPreference ?? '',
    },
    links: {
      linkedin: p.linkedin ?? '',
      github: p.github ?? '',
      portfolio: p.portfolio ?? p.website ?? '',
    },
    summary: '',
    headline: p.headline ?? '',
    yearsOfExperience: Number.isFinite(years) ? years : 0,
    experience: [
      {
        company: p.currentCompany ?? '',
        title: p.currentTitle ?? '',
        startDate: '',
        endDate: '',
        current: true,
        responsibilities: [],
        skills: [],
      },
      {
        company: p.previousCompany ?? '',
        title: p.previousTitle ?? '',
        startDate: '',
        endDate: '',
        current: false,
        responsibilities: [],
        skills: [],
      },
    ].filter((e) => e.company || e.title),
    education: p.college
      ? [
          {
            institution: p.college,
            degree: p.degree ?? '',
            field: 'Computer Science',
            graduationYear: p.graduationYear ?? '',
            grade: p.cgpa ?? '',
          },
        ]
      : [],
    certifications: p.certifications ?? [],
    skills: [
      'Python', 'TypeScript', 'JavaScript', 'React', 'SQL',
      'OpenAI API', 'Anthropic API', 'Gemini API', 'LangGraph', 'RAG', 'FastAPI', 'Docker',
    ],
    availability: {
      noticePeriod: '',
      earliestStart: '',
      salaryExpectation: '',
      salaryCurrency: 'USD',
      relocationWilling: true,
      contractOk: true,
    },
    workAuthorization: {
      authorizedCountries: [],
      requiresSponsorship: true,
      currentVisaStatus: '',
    },
    positionings: [
      {
        id: 'pos:ai-engineer',
        name: 'AI Engineer',
        headline: p.headline ?? '',
        summary: '',
        targetTitles: ['AI Engineer', 'LLM Engineer', 'Generative AI Engineer', 'Machine Learning Engineer'],
        preferredResumeId: null,
      },
      {
        id: 'pos:software-developer',
        name: 'Software Developer',
        headline: '',
        summary: '',
        targetTitles: ['Software Engineer', 'Full Stack Engineer', 'Backend Developer', 'Python Developer'],
        preferredResumeId: null,
      },
      {
        id: 'pos:ai-automation',
        name: 'AI Automation Engineer',
        headline: '',
        summary: '',
        targetTitles: ['AI Automation Engineer', 'Agentic AI Engineer', 'AI Integration Engineer'],
        preferredResumeId: null,
      },
      {
        id: 'pos:solutions-support',
        name: 'Technical Support / Solutions Engineer',
        headline: '',
        summary: '',
        targetTitles: ['Solutions Engineer', 'Technical Support Engineer', 'Forward Deployed Engineer'],
        preferredResumeId: null,
      },
    ],
    factsConfirmed: false,
    createdAt: now,
    updatedAt: now,
  };

  const raw: [string, string, ProfileFact['valueType']][] = [
    ['identity.fullName', profile.fullName, 'text'],
    ['identity.email', profile.email, 'text'],
    ['identity.phone', profile.phone, 'text'],
    ['location.city', profile.location.city, 'text'],
    ['location.country', profile.location.country, 'text'],
    ['location.remotePreference', profile.location.remotePreference, 'text'],
    ['link.linkedin', profile.links.linkedin, 'url'],
    ['link.github', profile.links.github, 'url'],
    ['link.portfolio', profile.links.portfolio, 'url'],
    ['experience.years', String(profile.yearsOfExperience), 'number'],
    ['experience.currentCompany', p.currentCompany ?? '', 'text'],
    ['experience.currentTitle', p.currentTitle ?? '', 'text'],
    ['education.degree', p.degree ?? '', 'text'],
    ['education.institution', p.college ?? '', 'text'],
    ['education.graduationYear', p.graduationYear ?? '', 'date'],
    ['auth.requiresSponsorship', String(profile.workAuthorization.requiresSponsorship), 'bool'],
  ];

  const facts: ProfileFact[] = raw.map(([key, value, valueType]) => ({
    id: factId(key),
    profileId,
    key,
    value,
    valueType,
    source: 'imported_v2',
    verified: false,
    confirmedAt: null,
    provenance: 'v2 profile.json',
    updatedAt: now,
  }));

  return { profile, facts, conflicts: detectV2Conflicts(p) };
}
