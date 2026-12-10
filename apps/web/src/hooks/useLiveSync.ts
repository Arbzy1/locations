import { useEffect } from 'react';
import { LIVE_SYNCED_EVENT, runLiveSync } from '../lib/live/sync';

/** Time between background syncs while the app is open and visible. */
export const LIVE_SYNC_EVERY_MS = 30 * 60_000;
/** Wait after opening the app, so the first screen loads first. */
const FIRST_SYNC_DELAY_MS = 15_000;

/**
 * Add finished days from the phone buffer to the Timeline: shortly after the app
 * opens, then every 30 minutes while the tab is visible. Stops for this visit when
 * phone sync is off, so accounts that never use it cost one request per visit.
 */
export function useLiveSync(opts: {
  enabled: boolean;
  timezone: string | null;
  onSynced: (written: number) => void;
}) {
  const { enabled, timezone, onSynced } = opts;
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer: number | undefined;
    const tick = () => {
      if (stopped) return;
      if (document.visibilityState !== 'visible') {
        timer = window.setTimeout(tick, LIVE_SYNC_EVERY_MS);
        return;
      }
      void runLiveSync({ timezone })
        .then((result) => {
          if (!stopped && result.active) timer = window.setTimeout(tick, LIVE_SYNC_EVERY_MS);
        })
        // Offline, a lapsed plan or an import running: try again later.
        .catch(() => {
          if (!stopped) timer = window.setTimeout(tick, LIVE_SYNC_EVERY_MS);
        });
    };
    timer = window.setTimeout(tick, FIRST_SYNC_DELAY_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [enabled, timezone]);

  useEffect(() => {
    const listen = (event: Event) => onSynced((event as CustomEvent<{ written: number }>).detail?.written ?? 0);
    window.addEventListener(LIVE_SYNCED_EVENT, listen);
    return () => window.removeEventListener(LIVE_SYNCED_EVENT, listen);
  }, [onSynced]);
}
