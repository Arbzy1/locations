/**
 * Which way a horizontal swipe on the Day View panel should move.
 * A mostly-vertical drag is the bottom sheet or a scroll, never a day change.
 */
export function swipeDirection(dx: number, dy: number): 'prev' | 'next' | null {
  if (Math.abs(dx) < 64) return null;
  if (Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  // Swiping left brings the next day in, like turning a page forwards.
  return dx < 0 ? 'next' : 'prev';
}
