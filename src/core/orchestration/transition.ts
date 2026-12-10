/**
 * The only legal way to change an application's state.
 *
 * Writes the record and its audit event in one IndexedDB transaction, so a crash
 * can never leave a state change without its event (which would make the ledger
 * unreconstructable).
 */
import type { AutoApplyDB } from '../database/db';
import {
  IllegalTransitionError,
  assertTransition,
  isTerminal,
  type Application,
  type ApplicationEvent,
  type ApplicationState,
} from '../schemas/application';
import type { BlockReason } from '../schemas/common';

export { IllegalTransitionError };

export interface TransitionOptions {
  at?: string;
  reason?: string;
  blockReason?: BlockReason | null;
  evidence?: string;
  sessionId?: string | null;
  platform?: string;
}

export interface TransitionResult {
  application: Application;
  event: ApplicationEvent;
}

export async function transition(
  db: AutoApplyDB,
  applicationId: string,
  to: ApplicationState,
  options: TransitionOptions = {},
): Promise<TransitionResult> {
  const at = options.at ?? new Date().toISOString();

  return db.transaction('rw', db.applications, db.applicationEvents, async () => {
    const application = await db.applications.get(applicationId);
    if (!application) throw new Error(`application not found: ${applicationId}`);

    const from = application.state as ApplicationState;
    if (isTerminal(from)) throw new IllegalTransitionError(from, to);
    assertTransition(from, to);

    const next: Application = {
      ...application,
      state: to,
      updatedAt: at,
      reason: options.reason ?? application.reason,
      blockReason: options.blockReason !== undefined ? options.blockReason : application.blockReason,
      confirmationEvidence: options.evidence ?? application.confirmationEvidence,
      sessionId: options.sessionId !== undefined ? options.sessionId : application.sessionId,
    };

    if (to === 'SUBMITTED') next.submittedAt = at;
    if (to === 'RETRY_PENDING') next.attempts = application.attempts + 1;
    // Reconciling an ambiguous outcome is a distinct, auditable act.
    if (to === 'SUBMITTED' && from === 'UNKNOWN_RESULT') next.reconciledAt = at;
    if (to === 'ALREADY_APPLIED' && application.submittedAt === null) {
      next.reconciledAt = at;
    }

    const nextSeq = (await db.applicationEvents.where('applicationId').equals(applicationId).count()) + 1;

    const event: ApplicationEvent = {
      id: `${applicationId}:${String(nextSeq).padStart(6, '0')}`,
      applicationId,
      from,
      to,
      at,
      platform: options.platform ?? application.platform,
      reason: options.reason ?? '',
      blockReason: options.blockReason ?? null,
      evidence: options.evidence ?? '',
      sessionId: options.sessionId ?? application.sessionId,
      attempt: next.attempts,
      seq: nextSeq,
    };

    await db.applications.put(next);
    await db.applicationEvents.put(event);

    return { application: next, event };
  });
}
