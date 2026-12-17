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

/**
 * Whether a touch that starts here may become a day swipe. Not on something that uses a
 * sideways drag itself (the playback slider, a text box, a table that scrolls sideways),
 * and not in a dialog: React passes a dialog's touches to the panel that opened it.
 */
export function canStartDaySwipe(target: EventTarget | null, panel: Element): boolean {
  if (!(target instanceof Element) || !panel.contains(target)) return false;
  if (target.closest('input, select, textarea, [contenteditable="true"], [role="slider"]')) return false;
  for (let el: Element | null = target; el && el !== panel; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) return false;
  }
  return true;
}
