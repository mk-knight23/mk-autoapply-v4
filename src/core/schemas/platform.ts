/**
 * Platform registry records and the canonical job record (spec §4, §5).
 */
import { z } from 'zod';
import {
  BLOCK_REASON,
  IMPL_STATUS,
  PLATFORM_CLASS,
  isoDateTime,
  type BlockReason,
  type ImplStatus,
  type PlatformClass,
} from './common';

export const platformClassSchema = z.enum(PLATFORM_CLASS);
export const implStatusSchema = z.enum(IMPL_STATUS);
export const blockReasonSchema = z.enum(BLOCK_REASON);

/**
 * A registered platform. `capability` is what the adapter is *allowed* to do;
 * `status` is how far the implementation has actually been verified.
 */
export const platformSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(['job_board', 'ats', 'career_site', 'marketplace']),
  capability: platformClassSchema,
  status: implStatusSchema,
  /** Whether the user has explicitly opted this platform in for live submission. */
  enabled: z.boolean().default(false),
  /** Human-readable restriction shown before enabling, e.g. ToS note. */
  restrictionNote: z.string().default(''),
  requiresLogin: z.boolean().default(false),
  loginVerifiedAt: isoDateTime.nullable().default(null),
  /** Per-platform submission ceilings. */
  limits: z
    .object({
      maxPerDay: z.number().int().positive().default(100),
      maxPerHour: z.number().int().positive().default(20),
      minDelayMs: z.number().int().nonnegative().default(1500),
      jitterPct: z.number().min(0).max(0.9).default(0.25),
    })
    .default({ maxPerDay: 100, maxPerHour: 20, minDelayMs: 1500, jitterPct: 0.25 }),
  updatedAt: isoDateTime,
});
export type Platform = z.infer<typeof platformSchema>;
export { type PlatformClass, type ImplStatus, type BlockReason };

export const REMOTE_MODE = ['remote', 'hybrid', 'onsite', 'unknown'] as const;
export const EMPLOYMENT_TYPE = [
  'full_time',
  'part_time',
  'contract',
  'internship',
  'temporary',
  'unknown',
] as const;

/**
 * The unified job record every discovery adapter must normalise into (spec §5).
 * Provenance is mandatory: a job that cannot be traced to its source is not
 * trustworthy enough to apply to.
 */
export const jobSchema = z.object({
  id: z.string().min(1),
  platform: z.string().min(1),
  platformJobId: z.string().min(1),
  atsType: z.string().default('unknown'),
  title: z.string().min(1),
  company: z.string().min(1),
  description: z.string().default(''),
  requiredSkills: z.array(z.string()).default([]),
  experienceRequirement: z.string().default(''),
  employmentType: z.enum(EMPLOYMENT_TYPE).default('unknown'),
  location: z.string().default(''),
  remoteMode: z.enum(REMOTE_MODE).default('unknown'),
  salaryText: z.string().default(''),
  postedAt: isoDateTime.nullable().default(null),
  applyUrl: z.string().url(),
  sourceUrl: z.string().url().nullable().default(null),
  fingerprint: z.string().min(8),
  companyNorm: z.string().min(1),
  titleNorm: z.string().min(1),
  discoveredAt: isoDateTime,
  /** Set by the eligibility gate; null means "not yet evaluated". */
  eligibility: z
    .object({
      eligible: z.boolean(),
      blockers: z.array(blockReasonSchema),
      evaluatedAt: isoDateTime,
    })
    .nullable()
    .default(null),
});
export type Job = z.infer<typeof jobSchema>;
export type RemoteMode = (typeof REMOTE_MODE)[number];
export type EmploymentType = (typeof EMPLOYMENT_TYPE)[number];
