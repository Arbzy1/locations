import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { ErrorState } from '../ui/states';
import { useInvalidateLocationQueries, useOverview, useRangeInsights, type RangeInsights } from '../../hooks/useApi';
import { useUnits } from '../../lib/units';
import { useSession } from '../../lib/auth';
import { formatDuration, formatMilesOrKm } from '../../utils/format';
import { placePath } from '../../lib/nav/paths';
import { localTodayIso } from '../../lib/explorer/year-review';
import { MODE_LABELS } from '../../types';
import { formatDayRange } from '../../lib/time/gap-ranges';

type Preset = 'year' | 'last-year' | '12m' | '90d' | 'all' | 'custom';

function presetRange(preset: Preset, firstDay?: string, todayIso = localTodayIso(null)): { from: string; to: string } {
  const y = Number(todayIso.slice(0, 4));
  if (preset === 'all') return { from: firstDay ?? `${y}-01-01`, to: todayIso };
  if (preset === 'year') return { from: `${y}-01-01`, to: todayIso };
  if (preset === 'last-year') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  const days = preset === '90d' ? 90 : 365;
  const anchorMs = Date.parse(`${todayIso}T00:00:00Z`);
  const fromIso = new Date(anchorMs - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  return { from: fromIso, to: todayIso };
}

function joinNames(labels: string[]) {
  if (labels.length < 2) return labels[0] ?? '';
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

const PRESETS: { id: Preset; label: string; title: string }[] = [
  { id: 'year', label: 'This year', title: 'From 1 January to today' },
  { id: 'last-year', label: 'Last year', title: 'The whole of last year' },
  { id: '12m', label: '12 months', title: 'The last 12 months' },
  { id: '90d', label: '90 days', title: 'The last 90 days' },
  { id: 'all', label: 'All time', title: 'Everything since your first recorded day' },
  { id: 'custom', label: 'Custom', title: 'Pick your own dates' },
];

/** "+12%" style change against the same dates last year, or nothing when there is no base. */
function change(now: number, before: number) {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return { pct, label: `${pct > 0 ? '+' : ''}${pct}%` };
}

function Stat({
  label,
  value,
  now,
  before,
  vs,
}: {
  label: string;
  value: string;
  now: number;
  before: number;
  vs: string;
}) {
  const delta = change(now, before);
  return (
    <div className="rounded-lg border border-border bg-bg p-3">
      <div className="text-xs text-text-muted">{label}</div>
      <div className="mt-1 text-lg font-semibold text-text">{value}</div>
      <div className="text-xs text-text-muted" title={`Compared with ${vs}`}>
        {delta ? (
          <span className={delta.pct >= 0 ? 'text-walk' : 'text-train'}>{delta.label}</span>
        ) : (
          'No data a year earlier'
        )}
        {delta && ` vs ${vs}`}
      </div>
    </div>
  );
}

/** Insights for any period, compared with the same dates a year earlier. */
export default function RangeInsightsCard() {
  const { unit, timezone } = useUnits();
  const todayIso = localTodayIso(timezone);
  const { data: session } = useSession();
  const isDemo = (session?.user as { role?: string } | undefined)?.role === 'demo';
  const invalidate = useInvalidateLocationQueries();
  const [preset, setPreset] = useState<Preset>('year');
  const [selected, setSelected] = useState<string[]>([]);
  const [mergeName, setMergeName] = useState('');
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState(() => presetRange('12m', undefined, todayIso));
  const firstDay = useOverview().data?.date_range?.[0];
  const range = useMemo(
    () => (preset === 'custom' ? custom : presetRange(preset, firstDay, todayIso)),
    [preset, custom, firstDay, todayIso],
  );
  const { data, isLoading, isError, error, refetch } = useRangeInsights(range);
  // "vs 2025" when the year before is one calendar year, otherwise "vs a year earlier".
  const vsLabel =
    data?.last_year && data.last_year.from.slice(0, 4) === data.last_year.to.slice(0, 4)
      ? data.last_year.from.slice(0, 4)
      : 'a year earlier';
  // The same name can belong to several Google place ids; list each name once.
  const newPlaces = useMemo(() => {
    const seen = new Set<string>();
    return (data?.new_places.sample ?? []).filter((p) => {
      const name = p.label.trim().toLowerCase();
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  }, [data]);

  const toggle = (key: string, places: RangeInsights['top_places']) => {
    const next = selected.includes(key) ? selected.filter((item) => item !== key) : [...selected, key];
    setSelected(next);
    const lead = places.filter((p) => next.includes(p.key)).sort((a, b) => b.minutes - a.minutes)[0];
    setMergeName(lead?.label ?? '');
  };

  const merge = async (keys: string[], into: string, label: string) => {
    const name = label.trim();
    if (keys.length < 2 || !into || !name || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/places/merge', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys, into, label: name }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error || 'Could not merge those places.');
        return;
      }
      setSelected([]);
      setMergeName('');
      invalidate();
      toast.success('Merged. They now count as one place.', {
        action: { label: 'Undo', onClick: () => void split(into) },
      });
    } finally {
      setBusy(false);
    }
  };

  const split = async (key: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/places/split', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error || 'Could not split that place.');
        return;
      }
      invalidate();
      toast.success('Split. They count as separate places again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardTitle className="flex items-center gap-2 text-base">
        <CalendarRange size={18} className="text-accent" />
        Any period
      </CardTitle>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Period">
        {PRESETS.map((p) => (
          <Button
            key={p.id}
            type="button"
            size="sm"
            variant={preset === p.id ? 'default' : 'outline'}
            aria-pressed={preset === p.id}
            title={p.title}
            onClick={() => setPreset(p.id)}
          >
            {p.label}
          </Button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="date"
            title="First day of the period"
            aria-label="From"
            value={custom.from}
            onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
            className="h-11 rounded-lg border border-border bg-bg px-2 text-sm text-text"
          />
          <input
            type="date"
            title="Last day of the period"
            aria-label="To"
            value={custom.to}
            onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
            className="h-11 rounded-lg border border-border bg-bg px-2 text-sm text-text"
          />
        </div>
      )}

      {isLoading ? (
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : isError || !data?.current || !data.last_year ? (
        <ErrorState
          title="This period did not load."
          message={error && !/^Request failed/.test(error.message) ? error.message : undefined}
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          <p className="mt-4 text-xs text-text-muted">
            Changes compare with the same dates a year earlier: {formatDayRange(data.last_year.from, data.last_year.to)}.
          </p>
          <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label="Distance"
              value={formatMilesOrKm(data.current.miles, unit)}
              now={data.current.miles}
              before={data.last_year.miles}
              vs={vsLabel}
            />
            <Stat
              label="Days recorded"
              value={data.current.days_with_data.toLocaleString()}
              now={data.current.days_with_data}
              before={data.last_year.days_with_data}
              vs={vsLabel}
            />
            <Stat
              label="Journeys"
              value={data.current.journeys.toLocaleString()}
              now={data.current.journeys}
              before={data.last_year.journeys}
              vs={vsLabel}
            />
            <Stat
              label="Places"
              value={data.current.places.toLocaleString()}
              now={data.current.places}
              before={data.last_year.places}
              vs={vsLabel}
            />
          </div>

          {Object.keys(data.current.modes).length > 0 && (
            <p className="mt-3 text-sm text-text-muted">
              {Object.entries(data.current.modes)
                .sort((a, b) => b[1].miles - a[1].miles)
                .slice(0, 4)
                .map(([mode, m]) => `${MODE_LABELS[mode] ?? mode} ${formatMilesOrKm(m.miles, unit)}`)
                .join(' · ')}
            </p>
          )}

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold text-text">Where you spent the most time</h3>
              {!isDemo &&
                (data.merge_suggestions ?? []).map((group) => (
                  <form
                    key={group.keys.join('|')}
                    className="mb-3 flex flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const name = new FormData(e.currentTarget).get('merge-name');
                      void merge(group.keys, group.keys[0], typeof name === 'string' ? name : '');
                    }}
                  >
                    <p className="w-full text-sm text-text-muted">
                      {joinNames(group.labels)} are within {data.merge_near_m ?? 180} m of each other, so they may be one place.
                    </p>
                    <input
                      name="merge-name"
                      defaultValue={group.labels[0] ?? ''}
                      maxLength={200}
                      aria-label="Name for the merged place"
                      title="Name for the merged place"
                      className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-bg px-2 text-sm text-text"
                    />
                    <Button type="submit" size="sm" disabled={busy} title="Count these as one place">
                      Merge
                    </Button>
                  </form>
                ))}
              {!isDemo && data.top_places.length > 1 && selected.length === 0 && (
                <p className="mb-1 text-xs text-text-muted">Tick two or more places to count them as one.</p>
              )}
              {data.top_places.length ? (
                <ol className="space-y-1 text-sm">
                  {data.top_places.map((p) => (
                    <li key={p.key} className="flex items-center gap-2">
                      {!isDemo && (
                        <label className="flex h-11 w-11 shrink-0 items-center justify-center">
                          <input
                            title={`Select ${p.label} to merge it with another place`}
                            type="checkbox"
                            className="h-5 w-5"
                            checked={selected.includes(p.key)}
                            aria-label={`Select ${p.label}`}
                            onChange={() => toggle(p.key, data.top_places)}
                          />
                        </label>
                      )}
                      <Link to={placePath(p.key)} title={`Open ${p.label}`} className="min-h-11 min-w-0 flex-1 truncate text-accent hover:underline">
                        {p.label}
                      </Link>
                      <span className="shrink-0 text-text-muted">{formatDuration(p.minutes)}</span>
                      {!isDemo && (p.members ?? 0) > 1 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          title="Count these as separate places again"
                          onClick={() => void split(p.key)}
                        >
                          Split
                        </Button>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-text-muted">No stays in this period.</p>
              )}
              {!isDemo && selected.length === 1 && (
                <div className="sticky bottom-0 mt-2 flex items-center justify-between gap-2 rounded-lg border border-border bg-surface p-2 text-sm text-text-muted">
                  <span>Tick one more place to merge.</span>
                  <Button title="Clear the selected places" type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>
                    Clear
                  </Button>
                </div>
              )}
              {!isDemo && selected.length >= 2 && (
                <form
                  aria-label="Merge selected places"
                  className="sticky bottom-0 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-accent/50 bg-surface p-2 shadow-md"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const chosen = data.top_places
                      .filter((p) => selected.includes(p.key))
                      .sort((a, b) => b.minutes - a.minutes);
                    if (chosen[0]) void merge(chosen.map((p) => p.key), chosen[0].key, mergeName);
                  }}
                >
                  <input
                    value={mergeName}
                    maxLength={200}
                    aria-label="Name for the merged place"
                    title="Name for the merged place"
                    onChange={(e) => setMergeName(e.target.value)}
                    className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-bg px-2 text-sm text-text"
                  />
                  <Button type="submit" size="sm" disabled={busy || !mergeName.trim()} title="Count the selected places as one">
                    Merge {selected.length}
                  </Button>
                  <Button title="Clear the selected places" type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>
                    Clear
                  </Button>
                </form>
              )}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold text-text">
                New places ({data.new_places.count.toLocaleString()})
              </h3>
              {newPlaces.length ? (
                <ul className="space-y-1 text-sm">
                  {newPlaces.map((p) => (
                    <li key={p.key}>
                      <Link to={placePath(p.key)} title={`Open ${p.label}`} className="block truncate py-3 text-accent hover:underline">
                        {p.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-text-muted">Nowhere new this time.</p>
              )}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
