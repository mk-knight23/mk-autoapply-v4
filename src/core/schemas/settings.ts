/**
 * Runtime settings, execution sessions, and error records (spec §12–§16).
 */
import { z } from 'zod';
import { isoDateTime } from './common';

export const AI_PROVIDER = ['chrome_builtin', 'gemini', 'openai', 'anthropic'] as const;

export const aiProviderConfigSchema = z.object({
  provider: z.enum(AI_PROVIDER),
  enabled: z.boolean().default(false),
  model: z.string().default(''),
  /** Stored encrypted at rest; never logged, never exported. */
  apiKeyCipher: z.string().default(''),
  baseUrl: z.string().default(''),
  /** If true, generated answers are only suggested, never auto-applied. */
  suggestOnly: z.boolean().default(true),
});

export const settingsSchema = z.object({
  id: z.literal('default'),
  /** Global mode. DRY_RUN is the only safe default (spec §16). */
  mode: z.enum(['DRY_RUN', 'LIVE']).default('DRY_RUN'),
  paused: z.boolean().default(false),
  panicStopAt: isoDateTime.nullable().default(null),
  globalLimits: z
    .object({
      maxPerDay: z.number().int().positive().default(500),
      maxPerHour: z.number().int().positive().default(60),
      maxConcurrentTabs: z.number().int().positive().default(3),
      maxConcurrentApplications: z.number().int().positive().default(2),
    })
    .default({ maxPerDay: 500, maxPerHour: 60, maxConcurrentTabs: 3, maxConcurrentApplications: 2 }),
  /** Role categories driving discovery rotation (spec §5). */
  roleCategories: z.array(z.string()).default([]),
  locations: z.array(z.string()).default([]),
  remoteOnly: z.boolean().default(true),
  answerEngine: z
    .object({
      fuzzyThreshold: z.number().min(0.5).max(1).default(0.85),
      autoApplyMediumConfidence: z.boolean().default(false),
      aiFallbackEnabled: z.boolean().default(false),
      /** Below this the answer engine must ask rather than guess. */
      minConfidenceToAutofill: z.enum(['HIGH', 'MEDIUM']).default('HIGH'),
    })
    .default({
      fuzzyThreshold: 0.85,
      autoApplyMediumConfidence: false,
      aiFallbackEnabled: false,
      minConfidenceToAutofill: 'HIGH',
    }),
  aiProviders: z.array(aiProviderConfigSchema).default([]),
  updatedAt: isoDateTime,
});
export type Settings = z.infer<typeof settingsSchema>;
export type AiProviderConfig = z.infer<typeof aiProviderConfigSchema>;
export type AiProvider = (typeof AI_PROVIDER)[number];

export const executionSessionSchema = z.object({
  id: z.string().min(1),
  startedAt: isoDateTime,
  endedAt: isoDateTime.nullable().default(null),
  mode: z.enum(['DRY_RUN', 'LIVE']),
  platforms: z.array(z.string()).default([]),
  /** Counters, always derived from applicationEvents rather than incremented blindly. */
  counters: z
    .object({
      discovered: z.number().int().nonnegative().default(0),
      eligible: z.number().int().nonnegative().default(0),
      submitted: z.number().int().nonnegative().default(0),
      failed: z.number().int().nonnegative().default(0),
      needsUser: z.number().int().nonnegative().default(0),
      unknownResult: z.number().int().nonnegative().default(0),
    })
    .default({ discovered: 0, eligible: 0, submitted: 0, failed: 0, needsUser: 0, unknownResult: 0 }),
  stopReason: z.string().default(''),
});
export type ExecutionSession = z.infer<typeof executionSessionSchema>;

export const errorRecordSchema = z.object({
  id: z.string().min(1),
  at: isoDateTime,
  platform: z.string().default(''),
  applicationId: z.string().nullable().default(null),
  stage: z.string().min(1),
  message: z.string().min(1),
  /** Stack traces stay local; they are never exported with job data. */
  detail: z.string().default(''),
  recoverable: z.boolean().default(true),
  attempts: z.number().int().nonnegative().default(1),
});
export type ErrorRecord = z.infer<typeof errorRecordSchema>;
