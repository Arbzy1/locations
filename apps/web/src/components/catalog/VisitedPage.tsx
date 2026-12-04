import { useMemo, useState } from 'react';
import CatalogPage from './CatalogPage';
import { Card } from '../ui/card';
import { ErrorState } from '../ui/states';
import { Skeleton } from '../ui/skeleton';
import { useAreaPoints, useGeoFile } from '../../hooks/useApi';
import {
  computeAreaStats,
  indexBoundaries,
  type AreaTally,
  type BoundaryFile,
  type CityRow,
} from '../../lib/explorer/area-stats';
import { formatDate, formatDuration } from '../../utils/format';
import { cn } from '../../lib/utils';

type Tab = 'countries' | 'cities' | 'counties' | 'councils' | 'boroughs';
const TABS: { id: Tab; label: string }[] = [
  { id: 'countries', label: 'Countries' },
  { id: 'cities', label: 'Cities' },
  { id: 'counties', label: 'UK counties' },
  { id: 'councils', label: 'UK councils' },
  { id: 'boroughs', label: 'London boroughs' },
];
const UK_COUNCILS = 361;

function Tile({ label, value, of, hint }: { label: string; value: number; of?: number; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-bg p-3" title={hint}>
      <div className="text-xs text-text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-text">
        {value.toLocaleString()}
        {of ? <span className="text-sm font-normal text-text-muted"> of {of}</span> : null}
      </div>
      {of ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
          <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (value / of) * 100)}%` }} />
        </div>
      ) : null}
    </div>
  );
}

function TallyList({ rows }: { rows: AreaTally[] }) {
  if (!rows.length) return <p className="text-sm text-text-muted">None yet.</p>;
  const top = rows[0].visits || 1;
  return (
    <ol className="space-y-2">
      {rows.slice(0, 15).map((r, i) => (
        <li key={r.code} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-text">
              <span className="mr-2 text-text-muted">{i + 1}.</span>
              {r.name}
              {r.extra && r.extra !== r.name ? <span className="text-text-muted"> · {r.extra}</span> : null}
            </span>
            <span className="shrink-0 text-xs text-text-muted">
              {r.visits.toLocaleString()} {r.visits === 1 ? 'visit' : 'visits'}
              {r.minutes ? ` · ${formatDuration(r.minutes)}` : ''}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-border" aria-hidden="true">
              <div className="h-full rounded-full bg-accent" style={{ width: `${(r.visits / top) * 100}%` }} />
            </div>
            <span className="shrink-0 text-xs text-text-muted">first {formatDate(r.first)}</span>
          </div>
        </li>
      ))}
      {rows.length > 15 && <li className="text-xs text-text-muted">and {rows.length - 15} more</li>}
    </ol>
  );
}

/** Countries, UK areas and cities visited, worked out in the browser from boundary files. */
export function VisitedPage() {
  const [tab, setTab] = useState<Tab>('countries');
  const points = useAreaPoints();
  const countries = useGeoFile<BoundaryFile>('countries.json');
  const nations = useGeoFile<BoundaryFile>('uk-nations.json');
  const counties = useGeoFile<BoundaryFile>('uk-counties.json');
  const councils = useGeoFile<BoundaryFile>('uk-councils.json');
  const cities = useGeoFile<CityRow[]>('cities.json');
  const queries = [points, countries, nations, counties, councils, cities];
  const failed = queries.some((q) => q.isError);

  const stats = useMemo(() => {
    if (!points.data || !countries.data || !nations.data || !counties.data || !councils.data || !cities.data) return null;
    return computeAreaStats(points.data.points, {
      countries: indexBoundaries(countries.data, 'continent'),
      nations: indexBoundaries(nations.data),
      counties: indexBoundaries(counties.data),
      councils: indexBoundaries(councils.data),
      cities: cities.data,
    });
  }, [points.data, countries.data, nations.data, counties.data, councils.data, cities.data]);

  const visitedBoroughs = useMemo(() => new Set(stats?.boroughs.map((b) => b.code)), [stats]);

  return (
    <CatalogPage
      title="Where you've been"
      description="Countries, cities and UK areas your stays fall in, matched against official boundaries."
    >
      {failed ? (
        <ErrorState title="Could not work this out." onRetry={() => queries.forEach((q) => void q.refetch())} />
      ) : !stats ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Countries" value={stats.countries.length} />
            <Tile label="Continents" value={stats.continents.length} hint={stats.continents.join(', ')} />
            <Tile label="Cities" value={stats.cities.length} hint="Places with 100,000+ people, or capitals" />
            <Tile label="UK nations" value={stats.nations.length} of={4} />
            <Tile label="UK counties and unitary areas" value={stats.counties.length} />
            <Tile label="UK councils" value={stats.councils.length} of={UK_COUNCILS} />
            <Tile label="London boroughs" value={stats.boroughs.length} of={stats.allBoroughs.length || 33} />
            <Tile label="Places counted" value={points.data?.points.length ?? 0} hint="Stays grouped to about 100 m" />
          </section>

          <Card>
            <h3 className="text-sm font-semibold text-text">Most visited</h3>
            <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Area type">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'min-h-9 rounded-full border px-3 text-sm',
                    tab === t.id ? 'border-accent bg-accent/15 text-text' : 'border-border text-text-muted hover:text-text',
                  )}
                >
                  {t.label} ({stats[t.id].length})
                </button>
              ))}
            </div>
            <div className="mt-4">
              <TallyList rows={stats[tab]} />
            </div>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            {stats.extremes && (
              <Card>
                <h3 className="text-sm font-semibold text-text">Furthest you've been</h3>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  {(['north', 'south', 'east', 'west'] as const).map((dir) => {
                    const e = stats.extremes![dir];
                    return (
                      <div key={dir}>
                        <dt className="text-xs capitalize text-text-muted">Most {dir}erly</dt>
                        <dd className="text-text">{e.area || 'Unnamed spot'}</dd>
                        <dd className="text-xs text-text-muted">first {formatDate(e.first)}</dd>
                      </div>
                    );
                  })}
                </dl>
              </Card>
            )}
            <Card>
              <h3 className="text-sm font-semibold text-text">New each year</h3>
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-text-muted">
                    <th className="font-normal">Year</th>
                    <th className="font-normal">Countries</th>
                    <th className="font-normal">Cities</th>
                    <th className="font-normal">UK councils</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.byYear.map((y) => (
                    <tr key={y.year} className="border-t border-border">
                      <td className="py-1.5 text-text">{y.year}</td>
                      <td>{y.countries}</td>
                      <td>{y.cities}</td>
                      <td>{y.councils}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          {stats.allBoroughs.length > 0 && (
            <Card>
              <h3 className="text-sm font-semibold text-text">
                London boroughs: {stats.boroughs.length} of {stats.allBoroughs.length}
              </h3>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {stats.allBoroughs.map((b) => {
                  const been = visitedBoroughs.has(b.code);
                  return (
                    <li
                      key={b.code}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-xs',
                        been ? 'border-accent bg-accent/15 text-text' : 'border-border text-text-muted',
                      )}
                    >
                      {been ? '✓ ' : ''}
                      {b.name}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          <p className="text-xs text-text-muted">
            Country borders and cities: Natural Earth (public domain). UK boundaries: Office for National Statistics,
            licensed under the Open Government Licence v3.0; contains OS data © Crown copyright and database right 2024.
            Boundaries are simplified, so a stay right on a border can land on either side.
          </p>
        </>
      )}
    </CatalogPage>
  );
}
