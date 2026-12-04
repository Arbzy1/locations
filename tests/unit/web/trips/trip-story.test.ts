import { describe, expect, it } from 'vitest';
import { describeTrip, type TripDayFacts } from '@locations/web/lib/explorer/trip-story';

const day = (date: string, over: Partial<TripDayFacts> = {}): TripDayFacts => ({
  date,
  home: false,
  places: 3,
  mode_miles: {},
  longest: null,
  ...over,
});

describe('describeTrip', () => {
  it('says the days were away and names the main way of travelling', () => {
    const story = describeTrip(
      ['2020-01-01', '2020-01-02'],
      [
        day('2020-01-01', { mode_miles: { car: 120, walking: 2 }, longest: { mode: 'car', miles: 110 } }),
        day('2020-01-02', { mode_miles: { car: 30 }, longest: { mode: 'car', miles: 30 } }),
      ],
      { unit: 'mi', knowsHome: true },
    );
    expect(story?.headline).toMatch(/^2 days away from home, drove 150/);
    expect(story?.detail).toMatch(/^Longest journey 110.* by car on Wed, 1 Jan 2020 · 6 stops$/);
  });

  it('names a second mode only when it carried a real share', () => {
    const story = describeTrip(
      ['2020-01-01', '2020-01-02'],
      [day('2020-01-01', { home: true, mode_miles: { train: 60, car: 40, walking: 3 } }), day('2020-01-02', { home: true })],
      { unit: 'mi', knowsHome: true },
    );
    expect(story?.headline).toMatch(/^2 days around home, 60.* by train and drove 40/);
    expect(story?.headline).not.toMatch(/walked/);
  });

  it('counts mixed days and leaves out "away" when home is unknown', () => {
    const facts = [day('2020-01-01', { home: true }), day('2020-01-02')];
    expect(describeTrip(['2020-01-01', '2020-01-02'], facts, { unit: 'mi', knowsHome: true })?.headline).toBe(
      '2 days, 1 away from home',
    );
    expect(describeTrip(['2020-01-01', '2020-01-02'], facts, { unit: 'mi', knowsHome: false })?.headline).toBe('2 days');
  });

  it('returns nothing without facts for those dates', () => {
    expect(describeTrip(['2020-01-01'], [day('2021-01-01')], { unit: 'mi', knowsHome: true })).toBeNull();
  });
});
