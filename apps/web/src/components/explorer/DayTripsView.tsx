import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useDayTrips, useMultiDayTrips, useNamedTrips, usePlaceLabels, useTripSummary } from '../../hooks/useApi';
import { describeTrip } from '../../lib/explorer/trip-story';
import { formatDate, formatMilesOrKm } from '../../utils/format';
import { useUnits } from '../../lib/units';
import { MODE_COLORS, MODE_LABELS } from '../../types';
import type { DayTrip } from '../../types';
import { enrichMultiDayTripsWithSaved, multiDayTripLabel } from '../../lib/explorer/trips';
import { tripPath } from '../../lib/nav/paths';
import { Button } from '../ui/button';
import { EjectField } from '../ui/eject-field';
import { Skeleton } from '../ui/skeleton';
import { EmptyState, ErrorState } from '../ui/states';
import FilterPresets from './FilterPresets';
import { parseDayTripsQuery, serializeDayTripsQuery } from '../../lib/nav/view-search-params';
import {
  Compass,
  Filter,
  MapPin,
  Route,
  ChevronUp,
  ChevronDown,
  X,
} from 'lucide-react';

const ALL_MODES = ['car', 'train', 'bus', 'walking', 'cycling', 'subway', 'flying'] as const;

type SortField = 'date' | 'distance' | 'stops' | 'range';
type SortDir = 'asc' | 'desc';

interface Props {
  onSelectDate: (date: string) => void;
}

function SortBtn({
  field,
  label,
  sortField,
  sortDir,
  onToggle,
}: {
  field: SortField;
  label: string;
  sortField: SortField;
  sortDir: SortDir;
  onToggle: (field: SortField) => void;
}) {
  const active = sortField === field;
  return (
    <button
      type="button"
      title={
        active
          ? `Sort by ${label} (${sortDir === 'desc' ? 'descending' : 'ascending'}); click to flip`
          : `Sort day trips by ${label}`
      }
      onClick={() => onToggle(field)}
      className={`min-h-11 rounded px-3 py-2 text-xs transition-colors duration-ui-fast ease-ui ${
        active ? 'bg-accent/20 text-accent-strong' : 'text-text-muted hover:bg-bg/50 hover:text-text'
      }`}
    >
      {label}
      {active &&
        (sortDir === 'desc' ? (
          <ChevronDown size={10} className="ml-0.5 inline" />
        ) : (
          <ChevronUp size={10} className="ml-0.5 inline" />
        ))}
    </button>
  );
}

export default function DayTripsView({ onSelectDate }: Props) {
  const { data: trips, isLoading, isError, refetch } = useDayTrips();
  const { data: multiDay } = useMultiDayTrips();
  const { data: savedNamedTrips } = useNamedTrips();
  const { data: labels } = usePlaceLabels();
  const { unit } = useUnits();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = parseDayTripsQuery(params);
  const yearFilter = query.year;
  const minRange = query.min;
  const modeFilter = useMemo(() => new Set(query.modes), [query.modes]);
  const clusterFilter = query.q;
  const patchQuery = (next: Partial<{ year: string; modes: string[]; min: number; q: string }>) => {
    setParams(
      serializeDayTripsQuery({
        year: next.year ?? yearFilter,
        modes: next.modes ?? query.modes,
        min: next.min ?? minRange,
        q: next.q ?? clusterFilter,
      }),
      { replace: true },
    );
  };
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const years = useMemo(() => {
    if (!trips) return [];
    const yrs = [...new Set(trips.map((t) => t.date.slice(0, 4)))];
    return yrs.sort().reverse();
  }, [trips]);

  const availableModes = useMemo(() => {
    if (!trips) return [];
    const set = new Set<string>();
    trips.forEach((t) => t.modes.forEach((m) => set.add(m)));
    return ALL_MODES.filter((m) => set.has(m));
  }, [trips]);

  const toggleMode = (mode: string) => {
    const next = new Set(modeFilter);
    if (next.has(mode)) next.delete(mode);
    else next.add(mode);
    patchQuery({ modes: [...next] });
  };

  const filtered = useMemo(() => {
    if (!trips) return [];
    return trips.filter((t) => {
      if (yearFilter !== 'all' && !t.date.startsWith(yearFilter)) return false;
      if (t.max_range < minRange) return false;
      if (modeFilter.size > 0 && !t.modes.some((m) => modeFilter.has(m))) return false;
      if (clusterFilter && !t.clusters.some((c) => c.toLowerCase().includes(clusterFilter.toLowerCase()))) return false;
      return true;
    });
  }, [trips, yearFilter, minRange, modeFilter, clusterFilter]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      switch (sortField) {
        case 'date': return dir * a.date.localeCompare(b.date);
        case 'distance': return dir * (a.total_miles - b.total_miles);
        case 'stops': return dir * (a.stops - b.stops);
        case 'range': return dir * (a.max_range - b.max_range);
        default: return 0;
      }
    });
    return list;
  }, [filtered, sortField, sortDir]);

  const hiddenKeys = useMemo(
    () => new Set((labels ?? []).filter((l) => l.hidden).map((l) => l.placeKey)),
    [labels],
  );

  const namedMultiDay = useMemo(() => {
    const combined = enrichMultiDayTripsWithSaved(multiDay, savedNamedTrips);
    return combined
      .filter((t) => {
        if (yearFilter === 'all') return true;
        const dates = t.dates?.length ? t.dates : [t.start, t.end];
        return dates.some((d) => d.startsWith(yearFilter));
      })
      // "Trip" is the server's placeholder when every area is a grid code; treat it as
      // no name so the card says what happened instead.
      .map((t) => ({ trip: t, name: multiDayTripLabel(t.name === 'Trip' ? { ...t, name: '' } : t, hiddenKeys) }))
      // Newest first, like the day trips below.
      .sort((a, b) => b.trip.start.localeCompare(a.trip.start))
      .slice(0, 20);
  }, [multiDay, savedNamedTrips, yearFilter, hiddenKeys]);

  // One request covers every trip card shown.
  const summaryRange = useMemo(() => {
    if (!namedMultiDay.length) return null;
    const starts = namedMultiDay.map((r) => r.trip.start).sort();
    const ends = namedMultiDay.map((r) => r.trip.end).sort();
    return { from: starts[0], to: ends[ends.length - 1] };
  }, [namedMultiDay]);
  const { data: tripSummary } = useTripSummary(summaryRange);
  const stories = useMemo(() => {
    const out = new Map<string, ReturnType<typeof describeTrip>>();
    if (!tripSummary) return out;
    for (const { trip } of namedMultiDay) {
      const dates = trip.dates?.length ? trip.dates : [trip.start, trip.end];
      out.set(`${trip.start}|${trip.end}`, describeTrip(dates, tripSummary.days, { unit, knowsHome: tripSummary.knows_home }));
    }
    return out;
  }, [tripSummary, namedMultiDay, unit]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const activeFilters = (yearFilter !== 'all' ? 1 : 0) + (minRange > 5 ? 1 : 0) + modeFilter.size + (clusterFilter ? 1 : 0);

  const filterControls = (
    <>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {availableModes.map((mode) => {
          const active = modeFilter.has(mode);
          const color = MODE_COLORS[mode] || 'var(--text-muted)';
          return (
            <button
              key={mode}
              type="button"
              title={
                active
                  ? `Remove ${MODE_LABELS[mode] || mode} filter`
                  : `Filter trips that used ${MODE_LABELS[mode] || mode}`
              }
              aria-pressed={active}
              onClick={() => toggleMode(mode)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium transition-all duration-ui-fast ease-ui ${active ? '' : 'border border-border text-text hover:border-text-muted'}`}
              style={
                active
                  ? {
                      backgroundColor: `color-mix(in srgb, ${color} 22%, transparent)`,
                      color,
                      border: `1.5px solid ${color}`,
                    }
                  : undefined
              }
            >
              <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
              {MODE_LABELS[mode] || mode}
              {active && <X size={10} className="-mr-0.5 ml-1 inline" />}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <EjectField label="Year" htmlFor="day-trips-year">
          <select
            id="day-trips-year"
            value={yearFilter}
            onChange={(e) => patchQuery({ year: e.target.value })}
            title="Filter day trips by year"
            aria-label="Year"
            className="h-11 min-w-32 rounded-lg border border-border bg-bg px-2 text-xs text-text"
          >
            <option value="all">All Years</option>
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </EjectField>

        <div className="flex min-h-11 items-center gap-1.5">
          <span className="text-xs text-text-muted">Range:</span>
          <input
            type="range"
            min={unit === 'km' ? 2 : 1}
            max={unit === 'km' ? 160 : 100}
            value={unit === 'km' ? Math.max(2, Math.round(minRange / 0.621371)) : minRange}
            onChange={(e) => {
              const raw = Number(e.target.value);
              patchQuery({
                min: unit === 'km' ? Math.max(1, Math.round(raw * 0.621371)) : raw,
              });
            }}
            title={unit === 'km' ? 'Minimum trip range in kilometres' : 'Minimum trip range in miles'}
            aria-label={unit === 'km' ? 'Minimum trip range in kilometres' : 'Minimum trip range in miles'}
            className="h-11 w-20 cursor-pointer accent-accent"
          />
          <span className="w-12 text-xs text-text-muted">
            {unit === 'km' ? `${Math.max(2, Math.round(minRange / 0.621371))} km` : `${minRange} mi`}
          </span>
        </div>

        <EjectField label="Search places" htmlFor="day-trips-search" className="min-w-0 flex-1">
          <input
            id="day-trips-search"
            type="text"
            value={clusterFilter}
            onChange={(e) => patchQuery({ q: e.target.value })}
            title="Filter trips by place name"
            aria-label="Search places"
            className="h-11 w-full rounded-lg border border-border bg-bg px-2 text-xs text-text"
          />
        </EjectField>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        <span className="mr-1 text-[11px] text-text-muted">Sort:</span>
        <SortBtn field="date" label="Date" sortField={sortField} sortDir={sortDir} onToggle={toggleSort} />
        <SortBtn field="distance" label="Distance" sortField={sortField} sortDir={sortDir} onToggle={toggleSort} />
        <SortBtn field="range" label="Range" sortField={sortField} sortDir={sortDir} onToggle={toggleSort} />
        <SortBtn field="stops" label="Stops" sortField={sortField} sortDir={sortDir} onToggle={toggleSort} />
      </div>
      <FilterPresets />
    </>
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-surface">
      <div className="shrink-0 border-b border-border p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Compass size={20} className="text-accent" />
          <h2 className="text-lg font-semibold">Day Trips</h2>
          <Button asChild variant="outline" size="sm" title="Create or manage named multi-day trips">
            <Link to="/trips/new">Name a trip</Link>
          </Button>
          <span className="ml-auto text-sm text-text-muted">
            {sorted.length} trips
            {activeFilters > 0 && (
              <button
                type="button"
                title="Clear year, range, mode, and place filters"
                onClick={() => { patchQuery({ year: 'all', min: 5, modes: [], q: '' }); }}
                className="ml-2 text-xs text-accent transition-colors duration-ui-fast ease-ui hover:text-accent/80"
              >
                Clear filters
              </button>
            )}
          </span>
          <button
            type="button"
            title={filtersOpen ? 'Hide filters' : 'Show filters'}
            aria-expanded={filtersOpen}
            aria-label={filtersOpen ? 'Hide filters' : 'Show filters'}
            onClick={() => setFiltersOpen((v) => !v)}
            className="flex h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-xs text-text-muted transition-colors duration-ui-hover ease-ui hover:bg-bg/50 hover:text-text lg:hidden"
          >
            <Filter size={14} />
            Filters
            {activeFilters > 0 && (
              <span className="rounded-full bg-accent/20 px-1.5 py-0.5 font-mono text-accent-strong">
                {activeFilters}
              </span>
            )}
            <ChevronDown
              size={14}
              className={`transition-transform duration-ui-enter ease-ui ${filtersOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        <div className="hidden lg:block">{filterControls}</div>
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-ui-enter ease-ui lg:hidden ${
            filtersOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="min-h-0 overflow-hidden">{filterControls}</div>
        </div>
      </div>

      {/* Trip list */}
      <div className="flex-1 overflow-y-auto" ref={listRef}>
        {isLoading ? (
          <div className="space-y-2 p-2" aria-busy="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : isError && !trips ? (
          <ErrorState title="Your trips did not load." onRetry={() => void refetch()} />
        ) : (
          <div className="p-2 space-y-1.5">
            {namedMultiDay.length > 0 && (
              <div className="mb-3 space-y-1.5">
                <h3 className="px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
                  Multi-day trips
                </h3>
                {namedMultiDay.map(({ trip: t, name: placeName }) => {
                  const story = stories.get(`${t.start}|${t.end}`);
                  // Place names lead when there are any; otherwise what happened is the title.
                  const name = placeName || story?.headline || 'Trip';
                  const lines = [placeName ? story?.headline : null, story?.detail].filter(Boolean);
                  return (
                  <Button
                    key={`${t.start}-${t.end}`}
                    type="button"
                    variant="ghost"
                    title={`Open trip ${name}`}
                    className="h-auto min-h-11 w-full justify-start whitespace-normal rounded-lg border border-border bg-bg px-3 py-3 text-left font-normal"
                    onClick={() => void navigate(tripPath(t.start, t.end))}
                  >
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-text">{name}</span>
                        <span className="shrink-0 font-mono text-sm text-accent">
                          {formatMilesOrKm(t.total_miles, unit)}
                        </span>
                      </span>
                      <span className="text-xs text-text-muted">
                        {formatDate(t.start)} to {formatDate(t.end)}
                      </span>
                      {lines.map((line) => (
                        <span key={line} className="text-sm text-text">
                          {line}
                        </span>
                      ))}
                      {t.modes && t.modes.length > 0 && (
                        <span className="flex flex-wrap gap-1">
                          {t.modes.map((mode) => (
                            <span
                              key={mode}
                              className="rounded-full border px-2 py-0.5 text-[11px]"
                              style={{
                                color: MODE_COLORS[mode] || 'var(--text-muted)',
                                borderColor: MODE_COLORS[mode] || 'var(--border)',
                              }}
                            >
                              {MODE_LABELS[mode] || mode}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  </Button>
                  );
                })}
              </div>
            )}
            {sorted.map((trip) => (
              <TripCard
                key={trip.date}
                trip={trip}
                modeFilter={modeFilter}
                onSelect={() => onSelectDate(trip.date)}
              />
            ))}

            {sorted.length === 0 &&
              (trips?.length ? (
                <EmptyState title="No trips match the current filters." />
              ) : (
                <EmptyState title="No day trips yet." body="Trips appear here once your Timeline has a day out in it." />
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TripCard({ trip, modeFilter, onSelect }: {
  trip: DayTrip;
  modeFilter: Set<string>;
  onSelect: () => void;
}) {
  const { unit } = useUnits();
  const highlightedModes = modeFilter.size > 0
    ? trip.modes.filter((m) => modeFilter.has(m))
    : [];

  return (
    <button
      type="button"
      onClick={onSelect}
      title={`Open day view for ${formatDate(trip.date)}`}
      className="w-full rounded-lg border border-border bg-bg p-3 text-left transition-colors duration-ui-emphasis ease-ui hover:border-accent/40"
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-sm font-semibold text-text">
          {formatDate(trip.date)}
        </span>
        <span className="text-accent text-sm font-mono font-semibold">
          {formatMilesOrKm(trip.total_miles, unit)}
        </span>
      </div>

      {/* Places visited */}
      <div className="text-xs text-text/80 mb-1.5 leading-relaxed">
        {trip.clusters.join(' → ')}
      </div>

      <div className="flex items-center gap-4 text-xs text-text-muted mb-1.5">
        <span className="flex items-center gap-1">
          <MapPin size={11} />
          {trip.stops} stops
        </span>
        <span className="flex items-center gap-1">
          <Route size={11} />
          {trip.journeys} legs
        </span>
        <span>Range: {formatMilesOrKm(trip.max_range, unit)}</span>
      </div>

      {/* Mode badges: highlighted if matching filter */}
      {trip.modes.length > 0 && (
        <div className="flex gap-1.5">
          {trip.modes.map((mode) => {
            const color = MODE_COLORS[mode] || 'var(--text-muted)';
            const isHighlighted = highlightedModes.includes(mode);
            return (
              <span
                key={mode}
                className="text-[11px] px-1.5 py-0.5 rounded-full font-medium"
                style={{
                  backgroundColor: isHighlighted ? `color-mix(in srgb, ${color} 20%, transparent)` : `color-mix(in srgb, ${color} 8%, transparent)`,
                  color: isHighlighted ? color : `color-mix(in srgb, ${color} 60%, transparent)`,
                  border: isHighlighted ? `1px solid ${color}` : '1px solid transparent',
                }}
              >
                {MODE_LABELS[mode] || mode}
              </span>
            );
          })}
        </div>
      )}
    </button>
  );
}
