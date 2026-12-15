import { useState } from 'react';
import { preferenceStorage } from '../preference-storage';

export type DayListView = 'timeline' | 'table';

const KEY = 'locations-day-list';

/** How the Day panel lists the day, remembered on this device when storage is allowed. */
export function useDayListView(): [DayListView, (next: DayListView) => void] {
  const [view, setView] = useState<DayListView>(() =>
    preferenceStorage.getItem(KEY) === 'table' ? 'table' : 'timeline',
  );
  return [
    view,
    (next) => {
      preferenceStorage.setItem(KEY, next);
      setView(next);
    },
  ];
}
