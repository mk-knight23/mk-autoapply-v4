/**
 * MV3 service worker.
 *
 * Deliberately has no keepalive loop (spec §12): state lives in IndexedDB and
 * scheduled work is driven by chrome.alarms, so the worker may be evicted at
 * any time without losing progress.
 */
export default defineBackground(() => {
  // Make the toolbar icon open the side panel — Mission Control is the primary surface.
  chrome.sidePanel
    ?.setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err: unknown) => console.warn('[mkv4] sidePanel.setPanelBehavior failed', err));

  chrome.runtime.onInstalled.addListener(() => {
    // Recovery sweep: reconcile anything left mid-flight by a worker eviction or
    // browser restart. The reconciler is registered in Phase 4; until then this
    // only records the install event so the dashboard can show it.
    chrome.alarms.create('mkv4:recovery', { periodInMinutes: 5 });
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== 'mkv4:recovery') return;
    // Phase 4: queue.reconcileStale() runs here.
  });
});
