import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import CatalogPage from './CatalogPage';
import { Card } from '../ui/card';
import { ErrorState } from '../ui/states';
import { Skeleton } from '../ui/skeleton';
import { useAreaStats } from '../../hooks/useAreaStats';
import { areaDaysSummary, type AreaCells, type AreaTally } from '../../lib/explorer/area-stats';
import { useAreaDays, type AreaDay } from '../../hooks/useApi';
import { formatDate, formatDuration, formatNumber } from '../../utils/format';
import { cn } from '../../lib/utils';
import { continentProgress } from '../../lib/explorer/explored';

const VisitedWorldMap = lazy(() => import('./VisitedWorldMap'));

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
        {formatNumber(value)}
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
              {r.visits
                ? `${formatNumber(r.visits)} ${r.visits === 1 ? 'visit' : 'visits'}`
                : `${formatNumber(r.journeys)} ${r.journeys === 1 ? 'journey' : 'journeys'}`}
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

function AreaDays({ name, code, cells, onClose }: { name: string; code: string; cells?: AreaCells; onClose: () => void }) {
  const { data, isLoading, isError, refetch } = useAreaDays(code, cells);
  const [all, setAll] = useState(false);
  const days = data?.days ?? [];
  const shown = all ? days : days.slice(0, 20);
  const stayed = days.filter((d) => d.stays || d.journeys).length;
  return (
    <div className="mt-3 rounded-lg border border-border bg-bg p-3" aria-live="polite">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold text-text">
          {name}
          {data ? (
            <span className="font-normal text-text-muted">
              {' '}
              · {areaDaysSummary(stayed, days.length - stayed)}
            </span>
          ) : null}
        </h4>
        <button title="Close the list of days" type="button" onClick={onClose} className="min-h-11 px-2 text-xs text-text-muted hover:text-text">
          Close
        </button>
      </div>
      {isLoading && <p className="mt-2 text-xs text-text-muted">Finding the days…</p>}
      {isError && (
        <p className="mt-2 text-xs text-text-muted">
          Could not load the days.{' '}
          <button title="Load the days again" type="button" className="text-accent hover:underline" onClick={() => void refetch()}>
            Try again
          </button>
        </p>
      )}
      {data && !days.length && <p className="mt-2 text-xs text-text-muted">No days found.</p>}
      {shown.length > 0 && (
        <ul className="mt-2 max-h-72 divide-y divide-border overflow-y-auto text-sm">
          {shown.map((d) => (
            <li key={d.date} className="flex items-center justify-between gap-3 py-1.5">
              <Link to={`/day/${d.date}`} className="text-accent hover:underline">
                {formatDate(d.date)}
              </Link>
              <span className="text-xs text-text-muted">{dayNote(d)}</span>
            </li>
          ))}
        </ul>
      )}
      {days.length > shown.length && (
        <button title="Show every day you were here" type="button" onClick={() => setAll(true)} className="mt-2 min-h-11 text-xs text-accent hover:underline">
          Show all {days.length} days
        </button>
      )}
    </div>
  );
}

function dayNote(d: AreaDay): string {
  const parts: string[] = [];
  if (d.stays) parts.push(`${d.stays} ${d.stays === 1 ? 'stay' : 'stays'}`);
  if (d.journeys) parts.push(`${d.journeys} ${d.journeys === 1 ? 'journey' : 'journeys'} started or ended`);
  if (!parts.length && d.passed) parts.push('Passed through');
  return parts.join(' · ');
}

function Checklist({
  title,
  note,
  items,
  visited,
  passed,
  cells,
}: {
  title: string;
  note?: string;
  items: { code: string; name: string }[];
  visited: Set<string>;
  passed: Set<string>;
  cells: Map<string, AreaCells>;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const done = items.filter((i) => visited.has(i.code)).length;
  const through = items.filter((i) => !visited.has(i.code) && passed.has(i.code)).length;
  if (!items.length) return null;
  const openItem = items.find((i) => i.code === open);
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        <span className="text-sm text-text-muted">
          <span className="font-semibold text-text">{done}</span> been
          {through ? (
            <>
              {' '}
              · <span className="font-semibold text-text">{through}</span> passed through
            </>
          ) : null}{' '}
          of {items.length}
        </span>
      </div>
      <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
        <div className="h-full bg-accent" style={{ width: `${(done / items.length) * 100}%` }} />
        <div className="h-full bg-accent/40" style={{ width: `${(through / items.length) * 100}%` }} />
      </div>
      {note && <p className="mt-2 text-xs text-text-muted">{note}</p>}
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {items.map((i) => {
          const been = visited.has(i.code);
          const via = !been && passed.has(i.code);
          const label = been ? `${i.name}: been there. Show the days` : via ? `${i.name}: passed through. Show the days` : `${i.name}: not yet`;
          return (
            <li key={i.code}>
              {been || via ? (
                <button
                  type="button"
                  onClick={() => setOpen(open === i.code ? null : i.code)}
                  aria-expanded={open === i.code}
                  title={label}
                  className={cn(
                    'min-h-11 rounded-full border px-2.5 py-1 text-xs hover:border-accent',
                    been ? 'border-accent bg-accent/15 text-text' : 'border-dashed border-accent/70 text-text',
                    open === i.code && 'ring-2 ring-accent',
                  )}
                >
                  {been ? '✓ ' : '↝ '}
                  {i.name}
                </button>
              ) : (
                <span title={label} className="inline-block rounded-full border border-border px-2.5 py-1 text-xs text-text-muted">
                  {i.name}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-text-muted">✓ been there (a stay, or a journey started or ended) · ↝ passed through. Tap one to see the days.</p>
      {openItem && <AreaDays key={openItem.code} name={openItem.name} code={openItem.code} cells={cells.get(openItem.code)} onClose={() => setOpen(null)} />}
    </Card>
  );
}

/** Countries, UK areas and cities visited, worked out in the browser from boundary files. */
export function VisitedPage() {
  const [tab, setTab] = useState<Tab>('countries');
  const { stats, regions, explored, pointCount, isError: failed, retry } = useAreaStats();
  const beenCountries = useMemo(() => new Set(stats?.countries.map((c) => c.code)), [stats]);
  const passedCountries = useMemo(
    () => new Set(stats?.passed.countries.map((c) => c.code).filter((c) => !beenCountries.has(c))),
    [stats, beenCountries],
  );
  const continents = useMemo(
    () => (regions ? continentProgress(regions.countries, beenCountries, passedCountries) : []),
    [regions, beenCountries, passedCountries],
  );

  const visitedBoroughs = useMemo(() => new Set(stats?.boroughs.map((b) => b.code)), [stats]);
  const visitedCities = useMemo(() => new Set(stats?.cities.map((c) => c.code)), [stats]);
  const passedBoroughs = useMemo(() => new Set(stats?.passed.boroughs.map((b) => b.code)), [stats]);
  const passedCities = useMemo(() => new Set(stats?.passed.cities.map((c) => c.code)), [stats]);

  return (
    <CatalogPage
      title="Where you've been"
      description="Countries, cities and UK areas you stayed in or started or ended a journey in, and those you passed through, matched against official boundaries."
    >
      {failed ? (
        <ErrorState title="Could not work this out." onRetry={retry} />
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
            <Tile
              label="London boroughs"
              value={stats.boroughs.length}
              of={stats.allBoroughs.length || 33}
              hint={stats.passed.boroughs.length ? `Plus ${stats.passed.boroughs.length} passed through` : undefined}
            />
            <Tile label="Places counted" value={pointCount} hint="Stays grouped to about 100 m" />
          </section>

          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-text">World map</h3>
              {explored ? (
                <p className="text-sm text-text-muted">
                  Explored <span className="font-semibold text-text">{formatNumber(explored.km2)} km²</span> in{' '}
                  {formatNumber(explored.squares.length)} squares of about 1 km
                </p>
              ) : null}
            </div>
            <p className="mt-1 mb-3 text-xs text-text-muted">
              Countries you stayed in are filled, ones you only passed through are faint. Zoom in to see each square of about
              1 km you have stayed in or travelled through.
            </p>
            {regions && explored ? (
              <Suspense fallback={<Skeleton className="h-[360px] md:h-[440px]" />}>
                <VisitedWorldMap
                  countries={regions.countries}
                  been={beenCountries}
                  passed={passedCountries}
                  squares={explored.squares}
                />
              </Suspense>
            ) : (
              <Skeleton className="h-[360px] md:h-[440px]" />
            )}
            {continents.length ? (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Countries by continent">
                {continents.map((c) => (
                  <li key={c.continent} className="text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-text">{c.continent}</span>
                      <span className="text-xs text-text-muted">
                        {c.been} of {c.total}
                        {c.passed ? ` · ${c.passed} passed through` : ''}
                      </span>
                    </div>
                    <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
                      <div className="h-full bg-accent" style={{ width: `${(c.been / c.total) * 100}%` }} />
                      <div className="h-full bg-accent/40" style={{ width: `${(c.passed / c.total) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="mt-3 text-xs text-text-muted">Counts include territories, as on the Natural Earth map.</p>
          </Card>

          <div id="checklists" className="grid gap-4 lg:grid-cols-2">
            {stats.allBoroughs.length > 0 && (
              <Checklist
                title="London boroughs"
                items={stats.allBoroughs}
                visited={visitedBoroughs}
                passed={passedBoroughs}
                cells={stats.cells}
              />
            )}
            <Checklist
              title="UK cities"
              note="Cities and large towns with 100,000+ people, largest first."
              items={stats.allUkCities}
              visited={visitedCities}
              passed={passedCities}
              cells={stats.cells}
            />
          </div>

          <Card>
            <h3 className="text-sm font-semibold text-text">Most visited</h3>
            <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Area type">
              {TABS.map((t) => (
                <button
                  title={`Show ${t.label.toLowerCase()}`}
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'min-h-11 rounded-full border px-3 text-sm',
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
                        <dt className="text-xs text-text-muted">Most {dir}erly</dt>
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
