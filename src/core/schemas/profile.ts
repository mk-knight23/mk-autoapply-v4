/**
 * Professional profile and profile facts (spec §6).
 *
 * Every fact carries provenance and a verification flag. Nothing here is
 * inferred: a fact that the user has not confirmed has `verified: false`, and
 * the submission gate refuses live applications while required facts are
 * unverified.
 */
import { z } from 'zod';
import { TRUTH_SOURCE, isoDateTime } from './common';

export const profileFactSchema = z.object({
  id: z.string().min(1),
  profileId: z.string().min(1),
  /** Canonical key, e.g. 'location.city', 'auth.us_work_authorized'. */
  key: z.string().min(1),
  /** Always stored as text; numeric facts carry a `valueType`. */
  value: z.string(),
  valueType: z.enum(['text', 'number', 'bool', 'date', 'url', 'list']).default('text'),
  source: z.enum(TRUTH_SOURCE),
  /** True only after the user has seen and confirmed this exact value. */
  verified: z.boolean().default(false),
  confirmedAt: isoDateTime.nullable().default(null),
  /** Where the value came from, e.g. 'v2 profile.json:city'. */
  provenance: z.string().default(''),
  updatedAt: isoDateTime,
});
export type ProfileFact = z.infer<typeof profileFactSchema>;

export const experienceEntrySchema = z.object({
  company: z.string().min(1),
  title: z.string().min(1),
  startDate: z.string().default(''),
  endDate: z.string().default(''),
  current: z.boolean().default(false),
  responsibilities: z.array(z.string()).default([]),
  skills: z.array(z.string()).default([]),
});

export const educationEntrySchema = z.object({
  institution: z.string().min(1),
  degree: z.string().default(''),
  field: z.string().default(''),
  graduationYear: z.string().default(''),
  grade: z.string().default(''),
});

/**
 * A named professional positioning (spec §6). The same person, described
 * truthfully for a different role family. Never embellished.
 */
export const positioningSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  headline: z.string().default(''),
  summary: z.string().default(''),
  targetTitles: z.array(z.string()).default([]),
  preferredResumeId: z.string().nullable().default(null),
});

export const profileSchema = z.object({
  id: z.string().min(1),
  fullName: z.string().min(1),
  firstName: z.string().default(''),
  lastName: z.string().default(''),
  email: z.string().email(),
  phone: z.string().default(''),
  alternatePhones: z.array(z.string()).default([]),
  location: z.object({
    city: z.string().default(''),
    region: z.string().default(''),
    country: z.string().default(''),
    /** User's honest statement of where they can work from. */
    remotePreference: z.string().default(''),
  }),
  links: z.object({
    linkedin: z.string().default(''),
    github: z.string().default(''),
    portfolio: z.string().default(''),
  }),
  summary: z.string().default(''),
  headline: z.string().default(''),
  yearsOfExperience: z.number().nonnegative().default(0),
  experience: z.array(experienceEntrySchema).default([]),
  education: z.array(educationEntrySchema).default([]),
  certifications: z.array(z.string()).default([]),
  skills: z.array(z.string()).default([]),
  /** Declared availability and compensation expectations (user-stated). */
  availability: z.object({
    noticePeriod: z.string().default(''),
    earliestStart: z.string().default(''),
    salaryExpectation: z.string().default(''),
    salaryCurrency: z.string().default('USD'),
    relocationWilling: z.boolean().default(false),
    contractOk: z.boolean().default(false),
  }),
  workAuthorization: z.object({
    authorizedCountries: z.array(z.string()).default([]),
    requiresSponsorship: z.boolean().default(true),
    currentVisaStatus: z.string().default(''),
  }),
  positionings: z.array(positioningSchema).default([]),
  /** Gate: live submission is blocked until this is true. */
  factsConfirmed: z.boolean().default(false),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type Profile = z.infer<typeof profileSchema>;
