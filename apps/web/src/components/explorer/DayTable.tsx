import type { Activity, Connector, Visit } from '../../types';
import { MODE_LABELS } from '../../types';
import { continuesPastDate, startedBeforeDate } from '../../lib/explorer/dayPlayback';
import { buildTimelineEvents } from '../../lib/explorer/timeline-events';
import { useUnits } from '../../lib/units';
import { formatDate, formatDistance, formatDuration, formatTime } from '../../utils/format';

interface Props {
  visits: Visit[];
  activities: Activity[];
  connectors?: Connector[];
  date: string;
  onVisitClick: (visit: Visit) => void;
  onActivityClick: (activity: Activity) => void;
  onUnknownClick: (connector: Connector | null, startIso: string) => void;
}

const cell = 'px-2 py-1.5 align-top';
const number = `${cell} whitespace-nowrap text-right tabular-nums`;

/** The same day as the timeline, as a plain table for screen readers, keyboards and copying. */
export default function DayTable({
  visits,
  activities,
  connectors = [],
  date,
  onVisitClick,
  onActivityClick,
  onUnknownClick,
}: Props) {
  const { timezone, unit } = useUnits();
  const journeys = [...activities].sort((a, b) => a.start.localeCompare(b.start));
  const events = buildTimelineEvents(visits, journeys, connectors);
  if (events.length === 0) return <div className="p-4 text-sm text-text-muted">No events for this day.</div>;

  const rows = events.map((event) => {
    if (event.type === 'visit') {
      const v = event.data;
      const past = [
        startedBeforeDate(v.start, date) && 'since yesterday',
        continuesPastDate(v.end, date) && 'until the next day',
      ].filter(Boolean);
      return {
        name: v.place_name || v.cluster,
        detail: ['Stay', ...past].join(', '),
        minutes: v.duration_minutes,
        meters: null,
        title: 'Show this visit on the map',
        show: () => onVisitClick(v),
      };
    }
    if (event.type === 'activity') {
      const a = event.data;
      const mode = MODE_LABELS[a.mode] || a.mode;
      return {
        name: a.from_place && a.to_place ? `${a.from_place} to ${a.to_place}` : mode,
        detail: mode,
        minutes: a.duration_minutes,
        meters: a.distance_meters,
        title: 'Show this journey on the map',
        show: () => onActivityClick(a),
      };
    }
    return {
      name: 'Unknown movement',
      detail: 'Nothing recorded',
      minutes: event.gapMinutes,
      meters: event.connector?.distance_meters || null,
      title: 'Show unknown movement on the map',
      show: () => onUnknownClick(event.connector ?? null, event.time),
    };
  });

  return (
    // Focusable so the arrow keys can scroll it sideways when text is enlarged.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="overflow-x-auto" role="region" aria-label="Table of this day" tabIndex={0}>
      <table className="w-full text-left text-xs text-text">
        <caption className="sr-only">
          Stays and journeys on {formatDate(date)}, in order. Choosing a place or journey shows it on the map.
        </caption>
        <thead className="border-b border-border text-text-muted">
          <tr>
            <th scope="col" className={cell}>Time</th>
            <th scope="col" className={cell}>Place or journey</th>
            <th scope="col" className={`${cell} text-right`}>Duration</th>
            <th scope="col" className={`${cell} text-right`}>Distance</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={`${events[i].type}-${events[i].time}-${i}`} className="border-b border-border/60">
              <td className={`${cell} whitespace-nowrap tabular-nums`}>
                {formatTime(events[i].time, timezone)}
                <span className="sr-only"> to </span>
                <span className="block text-text-muted">{formatTime(events[i].endTime, timezone)}</span>
              </td>
              <th scope="row" className={`${cell} font-normal`}>
                <button
                  type="button"
                  title={row.title}
                  onClick={row.show}
                  className="flex min-h-11 w-full flex-col rounded text-left outline-none ring-accent hover:underline focus-visible:ring-2"
                >
                  <span className="block font-semibold">{row.name}</span>
                  <span className="block text-text-muted">{row.detail}</span>
                </button>
              </th>
              <td className={number}>{formatDuration(row.minutes)}</td>
              <td className={number}>
                {row.meters == null ? <span className="sr-only">None</span> : formatDistance(row.meters, unit)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
