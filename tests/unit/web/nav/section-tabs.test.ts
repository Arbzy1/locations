import { describe, expect, it } from 'vitest';
import { EXPLORE_LINKS, RETIRED_PATHS, SECTION_TABS, sectionFor } from '../../../../apps/web/src/lib/nav/paths';

describe('section tabs', () => {
  it('puts each page under its main tab', () => {
    expect(sectionFor('/')).toBe('map');
    expect(sectionFor('/replay')).toBe('map');
    expect(sectionFor('/month/2024-05')).toBe('day');
    expect(sectionFor('/gaps')).toBe('day');
    expect(sectionFor('/trips/2024-05-01_2024-05-04')).toBe('trips');
    expect(sectionFor('/holidays')).toBe('trips');
    expect(sectionFor('/visited')).toBe('places');
    expect(sectionFor('/corridors/a-b')).toBe('places');
    expect(sectionFor('/review/2024')).toBe('insights');
    expect(sectionFor('/imports')).toBe('settings');
  });

  it('lists every section page once in the page directory', () => {
    const fromTabs = Object.values(SECTION_TABS).flat().map((t) => t.to);
    expect(new Set(fromTabs).size).toBe(fromTabs.length);
    expect(EXPLORE_LINKS.map((l) => l.to).sort()).toEqual([...fromTabs].sort());
  });

  it('sends retired pages somewhere that still exists', () => {
    const live = new Set(Object.values(SECTION_TABS).flat().map((t) => t.to));
    for (const target of Object.values(RETIRED_PATHS)) expect(live.has(target)).toBe(true);
  });
});
