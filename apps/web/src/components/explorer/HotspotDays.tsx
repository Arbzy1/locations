import { useState } from 'react';
import { Link } from 'react-router-dom';
import { format, parseISO } from 'date-fns';
import { ArrowLeft, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '../ui/button';
import { useHotspotDays } from '../../hooks/useApi';
import { formatDuration, formatTime, type DistanceUnit } from '../../utils/format';
import { useUnits } from '../../lib/units';
import { InlineNote } from '../ui/states';

const RADIUS_OPTIONS_M = [50, 150, 500, 1000] as const;

function formatRadiusOption(radiusM: number, unit: DistanceUnit): string {
  if (unit === 'km') {
    return radiusM >= 1000 ? `${radiusM / 1000} km` : `${radiusM} m`;
  }
  if (radiusM >= 500) {
    return `${(radiusM * 0.000621371).toFixed(1)} mi`;
  }
  return `${Math.round((radiusM * 1.09361) / 5) * 5} yd`;
}

interface Props {
  point: { lat: number; lon: number };
  label: string;
  onBack: () => void;
}

/** Days with a stay at one hotspot, each one tap from Day View (new tab keeps this list). */
export default function HotspotDays({ point, label, onBack }: Props) {
  const [radiusM, setRadiusM] = useState<number>(150);
  const { data, isLoading, isError } = useHotspotDays(point, radiusM);
  const { timezone, unit } = useUnits();

  return (
    <div className="ui-enter p-3">
      <div className="mb-3 flex items-start gap-2">
        <Button
          variant="ghost"
          size="icon"
          title="Back to the hotspot list"
          aria-label="Back to the hotspot list"
          onClick={onBack}
        >
          <ArrowLeft size={16} />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-text">{label}</div>
          {data && (
            <div className="text-xs text-text-muted">
              {data.total_days} day{data.total_days === 1 ? '' : 's'} · {formatDuration(data.total_minutes)} in total ·
              within {formatRadiusOption(data.radius_m, unit)}
            </div>
          )}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Search radius">
        <span className="mr-1 text-xs text-text-muted">Radius:</span>
        {RADIUS_OPTIONS_M.map((r) => {
          const text = formatRadiusOption(r, unit);
          const active = radiusM === r;
          return (
            <Button
              key={r}
              type="button"
              size="sm"
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              title={`Show stays within ${text}`}
              onClick={() => setRadiusM(r)}
            >
              {text}
            </Button>
          );
        })}
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 p-2 text-sm text-text-muted">
          <Loader2 size={14} className="animate-spin text-accent" /> Finding your days here...
        </div>
      )}
      {isError && <InlineNote className="p-2">Could not load days for this spot.</InlineNote>}
      {data && !data.days.length && <p className="p-2 text-sm text-text-muted">No stays recorded within this radius.</p>}

      <ul className="flex flex-col gap-1">
        {data?.days.map((d) => (
          <li
            key={d.date}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors duration-ui-emphasis ease-ui hover:bg-bg/60"
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm text-text">{format(parseISO(d.date), 'EEE d MMM yyyy')}</div>
              <div className="text-[11px] text-text-muted">
                {formatDuration(d.minutes)}
                {d.visits > 1 ? ` · ${d.visits} stays` : ''} · {formatTime(d.first, timezone)} to{' '}
                {formatTime(d.last, timezone)}
              </div>
            </div>
            <Button asChild variant="outline" size="sm" title="Open this day in a new tab (keeps this list here)">
              <a href={`/day/${d.date}`} target="_blank" rel="noopener">
                <ExternalLink size={12} /> New tab
              </a>
            </Button>
            <Button asChild variant="ghost" size="sm" title="Open this day here">
              <Link to={`/day/${d.date}`}>Open</Link>
            </Button>
          </li>
        ))}
      </ul>
      {data?.truncated && <p className="mt-2 text-xs text-text-muted">Showing the most recent {data.days.length} days.</p>}
    </div>
  );
}
