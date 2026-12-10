/**
 * Global stop controls.
 *
 * PANIC STOP is durable: it lives in the `meta` store, so it survives service
 * worker eviction, a browser restart, and an extension reload. Nothing starts
 * work while it is set — the check happens before the first claim, not after.
 *
 * Note the deliberate asymmetry: pausing can be resumed, panic must be cleared
 * explicitly. A stop that silently expires is not a stop.
 */
import type { AutoApplyDB } from '../database/db';
import { getMeta, setMeta } from '../database/db';

const PANIC_KEY = 'panic';

export interface PanicRecord {
  at: string;
  reason: string;
}

export async function panicStop(
  db: AutoApplyDB,
  opts: { at?: string; reason?: string } = {},
): Promise<PanicRecord> {
  const record: PanicRecord = {
    at: opts.at ?? new Date().toISOString(),
    reason: opts.reason ?? 'panic stop engaged',
  };
  await setMeta(db, PANIC_KEY, JSON.stringify(record));
  return record;
}

export async function clearPanic(db: AutoApplyDB): Promise<void> {
  await db.meta.delete(PANIC_KEY);
}

export async function isPanicked(db: AutoApplyDB): Promise<boolean> {
  return (await getMeta(db, PANIC_KEY)) !== null;
}

export async function getPanic(db: AutoApplyDB): Promise<PanicRecord | null> {
  const raw = await getMeta(db, PANIC_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PanicRecord;
  } catch {
    return { at: '', reason: raw };
  }
}

/* ---------------------------------------------------------------- */
/* Session lifecycle                                                 */
/* ---------------------------------------------------------------- */

export interface SessionStart {
  id: string;
  mode: 'DRY_RUN' | 'LIVE';
  platforms: string[];
}

export async function startSession(
  db: AutoApplyDB,
  opts: SessionStart & { at?: string },
): Promise<string> {
  const at = opts.at ?? new Date().toISOString();
  await db.executionSessions.put({
    id: opts.id,
    startedAt: at,
    endedAt: null,
    mode: opts.mode,
    platforms: opts.platforms,
    counters: { discovered: 0, eligible: 0, submitted: 0, failed: 0, needsUser: 0, unknownResult: 0 },
    stopReason: '',
  });
  return opts.id;
}

export async function endSession(
  db: AutoApplyDB,
  id: string,
  opts: { stopReason?: string; at?: string } = {},
): Promise<void> {
  const session = await db.executionSessions.get(id);
  if (!session) return;
  await db.executionSessions.put({
    ...session,
    endedAt: opts.at ?? new Date().toISOString(),
    stopReason: opts.stopReason ?? '',
  });
}

/**
 * Live submission requires an explicit LIVE setting AND an unset panic stop.
 * Dry run is the default everywhere else in the system.
 */
export async function canSubmitLive(db: AutoApplyDB): Promise<{ allowed: boolean; reason: string }> {
  if (await isPanicked(db)) return { allowed: false, reason: 'panic stop engaged' };
  const settings = await db.settings.get('default');
  if (!settings) return { allowed: false, reason: 'no settings record — defaulting to dry run' };
  if (settings.mode !== 'LIVE') return { allowed: false, reason: `mode is ${settings.mode}` };
  if (settings.paused) return { allowed: false, reason: 'paused' };
  return { allowed: true, reason: '' };
}
