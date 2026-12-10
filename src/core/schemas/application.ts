/**
 * Application lifecycle state machine (spec §9).
 *
 * The machine is the single source of truth for what may happen next. Nothing
 * in the system may set an application's state directly; it must go through
 * `transition()`, which rejects illegal edges and records the reason.
 *
 * Key invariant: SUBMITTED is only reachable through CONFIRMATION_CHECK with
 * positive evidence. Clicking a submit button alone can only reach
 * SUBMISSION_PENDING.
 */
import { z } from 'zod';
import { BLOCK_REASON, isoDateTime } from './common';

export const APPLICATION_STATE = [
  'DISCOVERED',
  'NORMALIZED',
  'DEDUPLICATED',
  'ELIGIBILITY_CHECK',
  'QUEUED',
  'PREPARING',
  'FORM_FILLING',
  'VALIDATING',
  'READY_TO_SUBMIT',
  'SUBMISSION_PENDING',
  'CONFIRMATION_CHECK',
  'SUBMITTED',
  'NEEDS_USER',
  'ALREADY_APPLIED',
  'JOB_CLOSED',
  'INELIGIBLE',
  'CAPTCHA_REQUIRED',
  'LOGIN_REQUIRED',
  'RATE_LIMITED',
  'FAILED',
  'RETRY_PENDING',
  'UNKNOWN_RESULT',
] as const;
export type ApplicationState = (typeof APPLICATION_STATE)[number];

/** States from which no further progress is possible without user action. */
export const TERMINAL_STATES: ReadonlySet<ApplicationState> = new Set<ApplicationState>([
  'SUBMITTED',
  'ALREADY_APPLIED',
  'JOB_CLOSED',
  'INELIGIBLE',
]);

/** States that count as "an application exists in the world". */
export const COUNTED_AS_APPLIED: ReadonlySet<ApplicationState> = new Set<ApplicationState>([
  'SUBMITTED',
  'UNKNOWN_RESULT',
  'ALREADY_APPLIED',
]);

const T: Record<ApplicationState, readonly ApplicationState[]> = {
  DISCOVERED: ['NORMALIZED'],
  NORMALIZED: ['DEDUPLICATED'],
  DEDUPLICATED: ['ELIGIBILITY_CHECK', 'ALREADY_APPLIED'],
  ELIGIBILITY_CHECK: ['QUEUED', 'INELIGIBLE', 'JOB_CLOSED'],
  QUEUED: ['PREPARING', 'RATE_LIMITED', 'JOB_CLOSED'],
  PREPARING: [
    'FORM_FILLING',
    'NEEDS_USER',
    'LOGIN_REQUIRED',
    'CAPTCHA_REQUIRED',
    'FAILED',
  ],
  FORM_FILLING: ['VALIDATING', 'NEEDS_USER', 'FAILED', 'CAPTCHA_REQUIRED'],
  VALIDATING: ['READY_TO_SUBMIT', 'NEEDS_USER', 'FAILED'],
  READY_TO_SUBMIT: ['SUBMISSION_PENDING', 'NEEDS_USER'],
  SUBMISSION_PENDING: ['CONFIRMATION_CHECK', 'FAILED', 'CAPTCHA_REQUIRED', 'RATE_LIMITED'],
  CONFIRMATION_CHECK: ['SUBMITTED', 'UNKNOWN_RESULT', 'FAILED'],
  UNKNOWN_RESULT: ['SUBMITTED', 'RETRY_PENDING', 'NEEDS_USER', 'ALREADY_APPLIED'],
  NEEDS_USER: ['QUEUED', 'FAILED'],
  RATE_LIMITED: ['RETRY_PENDING', 'FAILED'],
  RETRY_PENDING: ['QUEUED', 'FAILED'],
  FAILED: ['RETRY_PENDING'],
  LOGIN_REQUIRED: ['QUEUED'],
  CAPTCHA_REQUIRED: ['NEEDS_USER'],
  // Terminal
  SUBMITTED: [],
  ALREADY_APPLIED: [],
  JOB_CLOSED: [],
  INELIGIBLE: [],
};

export class IllegalTransitionError extends Error {
  constructor(
    readonly from: ApplicationState,
    readonly to: ApplicationState,
  ) {
    super(`Illegal application transition ${from} -> ${to}`);
    this.name = 'IllegalTransitionError';
  }
}

export const canTransition = (from: ApplicationState, to: ApplicationState): boolean =>
  T[from].includes(to);

export const allowedFrom = (from: ApplicationState): readonly ApplicationState[] => T[from];

export const isTerminal = (s: ApplicationState): boolean => TERMINAL_STATES.has(s);

/** Throws unless the edge is legal. Use this everywhere; never assign states raw. */
export function assertTransition(from: ApplicationState, to: ApplicationState): void {
  if (!canTransition(from, to)) throw new IllegalTransitionError(from, to);
}

export const applicationEventSchema = z.object({
  id: z.string().min(1),
  applicationId: z.string().min(1),
  from: z.enum(APPLICATION_STATE).nullable(),
  to: z.enum(APPLICATION_STATE),
  at: isoDateTime,
  platform: z.string().default(''),
  reason: z.string().default(''),
  blockReason: z.enum(BLOCK_REASON).nullable().default(null),
  /** Free-form evidence, e.g. confirmation text hash or error string. */
  evidence: z.string().default(''),
  sessionId: z.string().nullable().default(null),
  attempt: z.number().int().nonnegative().default(0),
  /** Per-application monotonic order; the event log's source of truth for recency. */
  seq: z.number().int().nonnegative().default(0),
});
export type ApplicationEvent = z.infer<typeof applicationEventSchema>;

/**
 * The durable application record. One row per (platform, platformJobId).
 * `state` is always the `to` of the newest ApplicationEvent.
 */
export const applicationSchema = z.object({
  id: z.string().min(1),
  jobId: z.string().min(1),
  platform: z.string().min(1),
  platformJobId: z.string().min(1),
  title: z.string().default(''),
  company: z.string().default(''),
  companyNorm: z.string().default(''),
  titleNorm: z.string().default(''),
  url: z.string().default(''),
  applyUrl: z.string().default(''),
  fingerprint: z.string().default(''),
  state: z.enum(APPLICATION_STATE),
  blockReason: z.enum(BLOCK_REASON).nullable().default(null),
  reason: z.string().default(''),
  resumeId: z.string().nullable().default(null),
  resumeVersionId: z.string().nullable().default(null),
  coverLetterText: z.string().default(''),
  answersUsed: z.array(z.object({ question: z.string(), answer: z.string(), intent: z.string() })).default([]),
  /** Platform-side confirmation reference, when one exists. */
  confirmationId: z.string().default(''),
  /** Proof text captured from the success page; never synthesised. */
  confirmationEvidence: z.string().default(''),
  attempts: z.number().int().nonnegative().default(0),
  dryRun: z.boolean().default(true),
  sessionId: z.string().nullable().default(null),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  submittedAt: isoDateTime.nullable().default(null),
  reconciledAt: isoDateTime.nullable().default(null),
});
export type Application = z.infer<typeof applicationSchema>;

export const queueItemSchema = z.object({
  id: z.string().min(1),
  applicationId: z.string().min(1),
  jobId: z.string().min(1),
  platform: z.string().min(1),
  priority: z.number().int().default(0),
  state: z.enum(APPLICATION_STATE).default('QUEUED'),
  /** Earliest time this item may be picked up (backoff / rate-limit aware). */
  notBefore: isoDateTime,
  attempts: z.number().int().nonnegative().default(0),
  lastError: z.string().default(''),
  enqueuedAt: isoDateTime,
});
export type QueueItem = z.infer<typeof queueItemSchema>;
