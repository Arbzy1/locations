import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { canStartDaySwipe } from '@locations/web/lib/explorer/day-swipe';

function setup() {
  render(
    <div>
      <div data-testid="panel">
        <p>Plain text</p>
        <input type="range" aria-label="Scrub" />
        <div data-testid="table" style={{ overflowX: 'auto' }}>
          <span>Cell</span>
        </div>
      </div>
      <p>In a dialog</p>
    </div>,
  );
  return screen.getByTestId('panel');
}

describe('canStartDaySwipe', () => {
  it('starts on the panel, not on a slider or in a dialog', () => {
    const panel = setup();
    expect(canStartDaySwipe(screen.getByText('Plain text'), panel)).toBe(true);
    expect(canStartDaySwipe(screen.getByLabelText('Scrub'), panel)).toBe(false);
    expect(canStartDaySwipe(screen.getByText('In a dialog'), panel)).toBe(false);
  });

  it('leaves a table alone only when it scrolls sideways', () => {
    const panel = setup();
    const table = screen.getByTestId('table');
    expect(canStartDaySwipe(screen.getByText('Cell'), panel)).toBe(true);
    Object.defineProperty(table, 'scrollWidth', { value: 900 });
    Object.defineProperty(table, 'clientWidth', { value: 300 });
    expect(canStartDaySwipe(screen.getByText('Cell'), panel)).toBe(false);
  });
});
