import type { Activity, Visit } from '../../../types';
import { MODE_LABELS } from '../../../types';
import { formatDistance, formatDuration, formatTime } from '../../../utils/format';
import { journeyColor } from '../../../lib/map/journeyColors';

type Props = {
  visits: Visit[];
  sortedActivities: Activity[];
  sourceColors?: Record<string, string>;
  unit: 'mi' | 'km';
  coloring: 'mode' | 'journey';
  totalJourneys: number;
  isNarrow: boolean;
};

/** On-map "your day" card for narrow screens; desktop lists the day in the side panel. */
export default function MapDayLegend({ visits, sortedActivities, sourceColors, unit, coloring, totalJourneys, isNarrow }: Props) {
  return (
    // Desktop already lists the day in the side panel, so the card only covered the route there.
    // Focusable so the arrow keys can scroll it.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div role="region" aria-label="Your day" tabIndex={0} className="pointer-events-auto absolute right-3 bottom-10 z-[400] lg:hidden max-h-[min(140px,28vh)] min-w-0 max-w-[min(12rem,42vw)] overflow-y-auto rounded-lg border border-border bg-surface p-2 text-xs text-text lg:max-h-[260px] lg:min-w-[160px] lg:max-w-none lg:p-2.5">
      <div className="mb-1.5 text-xs font-semibold text-text-muted">YOUR DAY</div>
      {[
        ...visits.map((v) => ({
          time: v.start,
          type: 'visit' as const,
          label: v.place_name || v.cluster,
          color: v.source_id && sourceColors?.[v.source_id] ? sourceColors[v.source_id] : 'var(--visit)',
          sub: formatDuration(v.duration_minutes),
        })),
        ...sortedActivities.map((a, i) => ({
          time: a.start,
          type: 'journey' as const,
          label: `${i + 1}. ${MODE_LABELS[a.mode] || a.mode} - ${formatDistance(a.distance_meters, unit)}`,
          color: journeyColor(a, i, totalJourneys, coloring, sourceColors),
          sub: formatTime(a.start),
        })),
      ]
        .sort((a, b) => a.time.localeCompare(b.time))
        .map((item, i) => (
          <div key={`${item.type}-${i}`} className="flex items-center gap-1.5 py-0.5">
            {item.type === 'visit' ? (
              <span className="h-2 w-2 shrink-0 rounded-full border border-white" style={{ background: item.color }} />
            ) : (
              <svg width="16" height="6" className="shrink-0">
                <line x1="0" y1="3" x2="16" y2="3" stroke={item.color} strokeWidth="2" />
              </svg>
            )}
            <span className="min-w-0 flex-1 truncate" style={item.type === 'journey' ? { color: item.color } : undefined}>
              {item.label}
            </span>
            <span className="shrink-0 text-text-muted">{item.sub}</span>
          </div>
        ))}
      <p className="mt-1 text-xs text-text-muted opacity-70">
        {isNarrow ? 'Tap the timeline to focus the map.' : 'Zoom in further for on-map labels. Click the timeline to focus the map.'}
      </p>
    </div>
  );
}
