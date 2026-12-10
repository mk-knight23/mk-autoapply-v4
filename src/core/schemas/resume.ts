/**
 * Resume library and answer engine records (spec §7, §8).
 */
import { z } from 'zod';
import { CONFIDENCE, isoDateTime } from './common';

export const RESUME_CATEGORY = ['ai', 'software', 'client', 'support', 'general'] as const;

export const resumeVersionSchema = z.object({
  id: z.string().min(1),
  resumeId: z.string().min(1),
  version: z.number().int().positive(),
  fileName: z.string().min(1),
  /** Blob key inside IndexedDB; the original file stays on disk as backup. */
  blobKey: z.string().default(''),
  byteSize: z.number().int().nonnegative().default(0),
  notes: z.string().default(''),
  createdAt: isoDateTime,
});
export type ResumeVersion = z.infer<typeof resumeVersionSchema>;

export const resumeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(RESUME_CATEGORY),
  /** Free-text tags the selector scores against job titles/descriptions. */
  tags: z.array(z.string()).default([]),
  targetTitles: z.array(z.string()).default([]),
  activeVersionId: z.string().nullable().default(null),
  path: z.string().default(''),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type Resume = z.infer<typeof resumeSchema>;

/**
 * One canonical screening question and its approved answer.
 * `pattern` holds normalised variants that should resolve to this answer.
 */
export const answerSchema = z.object({
  id: z.string().min(1),
  /** The canonical question text shown to the user. */
  question: z.string().min(1),
  questionNorm: z.string().min(1),
  answer: z.string(),
  /** Canonical intent bucket, e.g. 'salary.expected', 'auth.sponsorship'. */
  intent: z.string().default('uncategorized'),
  inputType: z
    .enum(['text', 'number', 'date', 'select', 'radio', 'checkbox', 'textarea', 'file', 'unknown'])
    .default('unknown'),
  confidence: z.enum(CONFIDENCE).default('HIGH'),
  /** Sensitive voluntary self-identification answers are never auto-applied. */
  sensitive: z.boolean().default(false),
  source: z.enum(['manual', 'imported_v2', 'learned']).default('manual'),
  updatedAt: isoDateTime,
});
export type Answer = z.infer<typeof answerSchema>;

export const unknownQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  questionNorm: z.string().min(1),
  platform: z.string().default(''),
  jobId: z.string().nullable().default(null),
  inputType: z.string().default('unknown'),
  options: z.array(z.string()).default([]),
  suggestedAnswer: z.string().default(''),
  confidence: z.enum(CONFIDENCE).default('UNKNOWN'),
  status: z.enum(['OPEN', 'ANSWERED', 'IGNORED']).default('OPEN'),
  resolvedAnswerId: z.string().nullable().default(null),
  occurrences: z.number().int().positive().default(1),
  firstSeenAt: isoDateTime,
  lastSeenAt: isoDateTime,
});
export type UnknownQuestion = z.infer<typeof unknownQuestionSchema>;
