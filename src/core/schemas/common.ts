/**
 * Shared primitives: branded identifier types, ISO timestamps, and the
 * canonical status vocabularies used across every store and adapter.
 *
 * Branded ids prevent the classic bug of passing a jobId where a platform id
 * is expected. They cost nothing at runtime.
 */
import { z } from 'zod';

declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

export type JobId = Brand<string, 'JobId'>;
export type ApplicationId = Brand<string, 'ApplicationId'>;
export type ProfileId = Brand<string, 'ProfileId'>;
export type ResumeId = Brand<string, 'ResumeId'>;
export type PlatformId = Brand<string, 'PlatformId'>;
export type AnswerId = Brand<string, 'AnswerId'>;
export type UnknownQuestionId = Brand<string, 'UnknownQuestionId'>;
export type EventId = Brand<string, 'EventId'>;
export type SessionId = Brand<string, 'SessionId'>;
export type ErrorId = Brand<string, 'ErrorId'>;
export type QueueItemId = Brand<string, 'QueueItemId'>;
export type ProfileFactId = Brand<string, 'ProfileFactId'>;

/** ISO-8601 UTC timestamp, e.g. 2026-12-10T09:10:18.000Z */
export const isoDateTime = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/,
    'expected an ISO-8601 timestamp',
  );

export type IsoDateTime = z.infer<typeof isoDateTime>;

export const nowIso = (): IsoDateTime => new Date().toISOString();

/**
 * Platform automation capability (spec §4).
 * A platform being registered never implies it is implemented or verified.
 */
export const PLATFORM_CLASS = [
  'FULL_AUTO',
  'ASSISTED',
  'DISCOVERY_ONLY',
  'MANUAL_ONLY',
  'BLOCKED',
] as const;
export type PlatformClass = (typeof PLATFORM_CLASS)[number];

/** Implementation state, independent of capability class (spec §19). */
export const IMPL_STATUS = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'IMPLEMENTED',
  'TESTED',
  'VERIFIED_IN_PRODUCTION',
] as const;
export type ImplStatus = (typeof IMPL_STATUS)[number];

/** Why a job stopped short of submission. Mirrors the V2 reason vocabulary. */
export const BLOCK_REASON = [
  'ALREADY_APPLIED',
  'JOB_CLOSED',
  'INELIGIBLE',
  'ROLE_MISMATCH',
  'LOCATION_MISMATCH',
  'COMPANY_BLOCKED',
  'JOB_TOO_OLD',
  'CAPTCHA_REQUIRED',
  'LOGIN_REQUIRED',
  'RATE_LIMITED',
  'UNANSWERED_REQUIRED_QUESTION',
  'ANTI_AUTOMATION_TRAP',
  'PROFILE_UNCONFIRMED',
  'OFFSITE_ATS',
  'MODAL_INCOMPLETE',
  'NO_SUBMIT_CONTROL',
  'NETWORK_ERROR',
  'UNKNOWN',
] as const;
export type BlockReason = (typeof BLOCK_REASON)[number];

/** How much we trust a resolved answer (spec §8). */
export const CONFIDENCE = ['HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'] as const;
export type Confidence = (typeof CONFIDENCE)[number];

export const TRUTH_SOURCE = [
  'profile',
  'answer_bank',
  'user_confirmed',
  'imported_v2',
  'ai_generated',
  'unknown',
] as const;
export type TruthSource = (typeof TRUTH_SOURCE)[number];

/** Version stamped on every record so imports stay replayable. */
export const SCHEMA_VERSION = 1;
