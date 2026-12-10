/**
 * Durable queue.
 *
 * Claiming is transactional: the item moves to PREPARING inside the same
 * transaction that selected it, so two workers can never be handed the same job.
 * `notBefore` is an ISO string, which sorts lexicographically — the compound
 * [state+notBefore] index therefore supports an efficient range scan.
 */
import type { AutoApplyDB } from '../database/db';
import { fnv1a64 } from '../dedupe/normalize';
import type { QueueItem } from '../schemas/application';

export interface EnqueueOptions {
  applicationId: string;
  jobId: string;
  platform: string;
  at?: string;
  priority?: number;
  delayMs?: number;
}

export interface ClaimOptions {
  at?: string;
  platform?: string;
}

const iso = (ms: number): string => new Date(ms).toISOString();

export async function enqueue(db: AutoApplyDB, opts: EnqueueOptions): Promise<QueueItem> {
  const at = opts.at ?? new Date().toISOString();
  const atMs = Date.parse(at);
  const notBefore = iso(atMs + (opts.delayMs ?? 0));

  const item: QueueItem = {
    id: `q:${opts.platform}:${opts.applicationId}:${fnv1a64(`${opts.applicationId}|${at}`)}`,
    applicationId: opts.applicationId,
    jobId: opts.jobId,
    platform: opts.platform,
    priority: opts.priority ?? 0,
    state: 'QUEUED',
    notBefore,
    attempts: 0,
    lastError: '',
    enqueuedAt: at,
  };

  await db.queue.put(item);
  return item;
}

/**
 * Claim the next due item. Lower `priority` wins; ties break by enqueue time so
 * the queue is FIFO within a priority band.
 */
export async function claimNext(db: AutoApplyDB, opts: ClaimOptions = {}): Promise<QueueItem | null> {
  const at = opts.at ?? new Date().toISOString();

  return db.transaction('rw', db.queue, async () => {
    const due = await db.queue
      .where('[state+notBefore]')
      .between(['QUEUED', '0000-01-01'], ['QUEUED', at], true, true)
      .toArray();

    const candidates = opts.platform ? due.filter((i) => i.platform === opts.platform) : due;
    if (candidates.length === 0) return null;

    candidates.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.enqueuedAt.localeCompare(b.enqueuedAt);
    });

    const claimed: QueueItem = { ...candidates[0], state: 'PREPARING' };
    await db.queue.put(claimed);
    return claimed;
  });
}

export async function release(
  db: AutoApplyDB,
  id: string,
  opts: { notBefore: string; lastError?: string },
): Promise<void> {
  await db.transaction('rw', db.queue, async () => {
    const item = await db.queue.get(id);
    if (!item) return;
    await db.queue.put({
      ...item,
      state: 'QUEUED',
      notBefore: opts.notBefore,
      attempts: item.attempts + 1,
      lastError: opts.lastError ?? item.lastError,
    });
  });
}

export async function complete(db: AutoApplyDB, id: string): Promise<void> {
  await db.queue.delete(id);
}

/** Items waiting or in flight. */
export async function queueDepth(db: AutoApplyDB, platform?: string): Promise<number> {
  const all = platform
    ? await db.queue.where('platform').equals(platform).toArray()
    : await db.queue.toArray();
  return all.filter((i) => i.state !== 'FAILED').length;
}

export async function queueItems(db: AutoApplyDB, platform?: string): Promise<QueueItem[]> {
  return platform ? db.queue.where('platform').equals(platform).toArray() : db.queue.toArray();
}

/** Items stuck in a working state — the ones recovery has to reconcile. */
export const IN_FLIGHT_STATES = [
  'PREPARING',
  'FORM_FILLING',
  'VALIDATING',
  'READY_TO_SUBMIT',
  'SUBMISSION_PENDING',
  'CONFIRMATION_CHECK',
] as const;

export async function inFlight(db: AutoApplyDB): Promise<QueueItem[]> {
  const items = await db.queue.toArray();
  return items.filter((i) => (IN_FLIGHT_STATES as readonly string[]).includes(i.state));
}
