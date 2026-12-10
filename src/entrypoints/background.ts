/**
 * MV3 service worker.
 *
 * No keepalive loop (spec §12). The worker may be evicted at any moment, so:
 *  - all state lives in IndexedDB
 *  - recovery runs on every alarm tick, which is the only legitimate scheduling
 *    primitive available to an extension
 *
 * Recovery is what makes eviction survivable: work abandoned before a submit is
 * requeued, work abandoned during a submit becomes UNKNOWN_RESULT and waits for
 * reconciliation instead of double-applying.
 */
import { getDb } from '@/core/database/db';
import { recover } from '@/core/orchestration/recovery';
import { getPanic } from '@/core/orchestration/session';

const RECOVERY_ALARM = 'mkv4:recovery';

export default defineBackground(() => {
  // Make the toolbar icon open the side panel — Mission Control is the primary surface.
  chrome.sidePanel
    ?.setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err: unknown) => console.warn('[mkv4] sidePanel.setPanelBehavior failed', err));

  chrome.runtime.onInstalled.addListener(() => {
    chrome.alarms.create(RECOVERY_ALARM, { periodInMinutes: 5 });
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== RECOVERY_ALARM) return;
    void runRecovery();
  });
});

async function runRecovery(): Promise<void> {
  try {
    const db = getDb();
    await db.open();
    const panic = await getPanic(db);
    if (panic) return; // A stopped system must not self-heal back into activity.

    const report = await recover(db, { staleAfterMs: 5 * 60 * 1000 });
    if (report.requeued > 0 || report.needsReconciliation > 0) {
      console.info('[mkv4] recovery', report);
      if (report.needsReconciliation > 0) {
        // Notifications need a real icon asset; if it is absent, losing the
        // notification must never lose the recovery itself.
        try {
          chrome.notifications?.create({
            type: 'basic',
            iconUrl: chrome.runtime.getURL('icon/128.png'),
            title: 'MK AutoApply: reconcile needed',
            message: `${report.needsReconciliation} application(s) were interrupted after submit. Outcome unknown — check before retrying.`,
          });
        } catch {
          /* notification is best-effort */
        }
      }
    }
  } catch (err) {
    console.warn('[mkv4] recovery failed', err);
  }
}
