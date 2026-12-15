import { formatNumber } from '../../utils/format';
/** Phone sync status as the API returns it (GET /api/live/status). */
export type LiveStatus = {
  token: { createdAt: number; device: string | null } | null;
  lastReceivedAt: number | null;
  today: { day: string; requests: number; points: number; dropped: number; rejected: number; unsupported: number };
  pending: { points: number; batches: number; oldest: number | null; newest: number | null };
  caps: { requests: number; points: number };
};

export type LiveStatusResponse = { enabled: boolean; status: LiveStatus | null };

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function agoText(sec: number | null, nowSec: number): string {
  if (sec === null) return "never";
  const d = Math.max(0, nowSec - sec);
  if (d < 90) return "just now";
  if (d < 3_600) return `${Math.round(d / 60)} min ago`;
  if (d < 2 * 86_400) return `${Math.round(d / 3_600)} h ago`;
  return `${Math.round(d / 86_400)} days ago`;
}

/** Problems worth telling the user about, most important first. */
export function liveWarnings(s: LiveStatus, nowSec: number): string[] {
  const out: string[] = [];
  if (s.today.unsupported > 0) {
    out.push("Your phone is sending encrypted points. Turn off encryption in OwnTracks (clear the encryption key).");
  }
  if (s.today.dropped > 0) {
    out.push(
      `Today's limit was reached, so ${formatNumber(s.today.dropped)} points were not kept. Use Significant mode in OwnTracks (not Move), and in Overland keep Pause Updates Automatically on.`,
    );
  } else if (s.today.requests > s.caps.requests * 0.8 || s.today.points > s.caps.points * 0.8) {
    out.push("Your phone is close to today's limit. A lower tracking frequency will keep every point.");
  }
  if (s.token && s.lastReceivedAt !== null && nowSec - s.lastReceivedAt > 2 * 86_400) {
    out.push("Nothing has arrived for over two days. Check the app is still running and has location access set to Always.");
  }
  return out;
}
