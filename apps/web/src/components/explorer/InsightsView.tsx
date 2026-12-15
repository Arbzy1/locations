import {
  useOverview,
  useMonthlyStats,
  useYearlyStats,
  useFunFacts,
  useCorridors,
  useHomeWork,
  usePlaceLabels,
  useFlights,
  useTrainHops,
  useLowMovementDays,
  useStreaks,
  useCachedAnalytics,
} from '../../hooks/useApi';
import StatCard from '../shell/StatCard';
import { Button } from '../ui/button';
import { MODE_COLORS, MODE_LABELS } from '../../types';
import { formatDate, formatMilesOrKm, formatMonth, formatNumber, localTodayIso } from '../../utils/format';
import { useUnits } from '../../lib/units';
import { formatFunFact, isGridCluster } from '../../lib/explorer/trips';
import { corridorPath, placePath } from '../../lib/nav/paths';
import { downloadElementPng, downloadTextFile, insightsCsv } from '../../lib/explorer/insights-export';
import { InsightsStory } from './InsightsStory';
import InsightsHighlights from './InsightsHighlights';
import RangeInsightsCard from './RangeInsightsCard';
import OnThisDayCard from './OnThisDayCard';
import { isStreaks } from '../../lib/explorer/year-review';
import { Link } from 'react-router-dom';
import type { ActivityGuessCount, BadgeSummary, FlightSummary } from '../../types';
import { useTheme } from '../../lib/theme';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { resolveCssColor } from '../../lib/map/journeyColors';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  Activity,
  MapPin,
  Calendar,
  TrendingUp,
  Globe,
  Zap,
  ArrowLeftRight,
  Plane,
  TrainFront,
} from 'lucide-react';

function useChartColors() {
  const { theme, mood } = useTheme();
  return useMemo(() => {
    const s = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) =>
      s.getPropertyValue(name).trim() || fallback;
    return {
      key: `${theme}:${mood}`,
      muted: read('--text-muted', 'rgb(139, 148, 158)'),
      surface: read('--surface', 'rgb(22, 27, 34)'),
      border: read('--border', 'rgb(48, 54, 61)'),
      text: read('--text', 'rgb(240, 246, 252)'),
      accent: read('--accent', 'rgb(76, 154, 255)'),
    };
  }, [theme, mood]);
}

export default function InsightsView() {
  const { data: overview } = useOverview();
  const { data: monthly } = useMonthlyStats();
  const { data: yearly } = useYearlyStats();
  const { data: facts } = useFunFacts();
  const { data: corridors } = useCorridors();
  const { data: homeWork } = useHomeWork();
  const { data: streaksRaw } = useStreaks();
  const { data: flights } = useFlights();
  const { data: trainHops } = useTrainHops();
  const { data: lowMovement } = useLowMovementDays();
  const { data: labels } = usePlaceLabels();
  const { data: badges } = useCachedAnalytics<BadgeSummary>('badges');
  const { data: guesses } = useCachedAnalytics<ActivityGuessCount[]>('activity-guesses');
  const { unit, timezone } = useUnits();
  const chart = useChartColors();
  const navigate = useNavigate();
  const [pickedA, setPickedA] = useState<number | null>(null);
  const [pickedB, setPickedB] = useState<number | null>(null);

  const hiddenKeys = useMemo(
    () => new Set((labels ?? []).filter((l) => l.hidden).map((l) => l.placeKey)),
    [labels],
  );

  const visibleCorridors = useMemo(
    () => (corridors ?? []).filter((c) => !hiddenKeys.has(c.from) && !hiddenKeys.has(c.to)),
    [corridors, hiddenKeys],
  );

  const years = useMemo(() => (yearly ?? []).map((y) => y.year), [yearly]);
  const compareYearA = pickedA ?? years[years.length - 1];
  const compareYearB = pickedB ?? years[Math.max(0, years.length - 2)] ?? years[0];
  const compareRowA = yearly?.find((y) => y.year === compareYearA);
  const compareRowB = yearly?.find((y) => y.year === compareYearB);

  const monthlyChartData = useMemo(
    () =>
      (monthly ?? []).map((m) => ({
        ...m,
        distance_plot:
          unit === 'km'
            ? Math.round((m.distance_miles / 0.621371) * 10) / 10
            : m.distance_miles,
      })),
    [monthly, unit],
  );

  const flightSummary = useMemo((): FlightSummary | null => {
    if (!flights || Array.isArray(flights)) return null;
    if (flights.tagged <= 0 && flights.guessed <= 0) return null;
    return flights;
  }, [flights]);

  const visibleTrainHops = useMemo(
    () =>
      (Array.isArray(trainHops) ? trainHops : []).filter(
        (h) =>
          !hiddenKeys.has(h.from) &&
          !hiddenKeys.has(h.to) &&
          !isGridCluster(h.from) &&
          !isGridCluster(h.to),
      ),
    [trainHops, hiddenKeys],
  );

  const visibleLowMovement = useMemo(
    () =>
      (Array.isArray(lowMovement) ? lowMovement : [])
        .map((d) => ({
          ...d,
          clusters: d.clusters.filter((c) => !hiddenKeys.has(c) && !isGridCluster(c)),
        }))
        .filter((d) => d.clusters.length > 0),
    [lowMovement, hiddenKeys],
  );

  // Mode breakdown for pie chart
  const modeData = yearly
    ? Object.entries(
        yearly.reduce(
          (acc, y) => {
            for (const [mode, count] of Object.entries(y.modes)) {
              acc[mode] = (acc[mode] || 0) + count;
            }
            return acc;
          },
          {} as Record<string, number>,
        ),
      )
        .map(([mode, count]) => ({
          name: MODE_LABELS[mode] || mode,
          value: count,
          // Recharts writes this into an SVG attribute, which cannot take var().
          color: MODE_COLORS[mode] ? resolveCssColor(MODE_COLORS[mode], chart.muted) : chart.muted,
        }))
        .sort((a, b) => b.value - a.value)
    : [];

  const tooltipStyle = {
    backgroundColor: chart.surface,
    border: `1px solid ${chart.border}`,
    borderRadius: '8px',
    color: chart.text,
  };

  return (
    <div className="h-full overflow-y-auto bg-surface">
      <div id="insights-export" className="mx-auto max-w-5xl space-y-6 bg-surface p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <TrendingUp size={22} className="text-accent" />
            Insights
          </h2>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              title="Download Insights as CSV"
              onClick={() => {
                const streaks = isStreaks(streaksRaw) ? streaksRaw : null;
                const csv = insightsCsv(
                  yearly,
                  monthly,
                  facts,
                  streaks,
                  { a: compareRowA, b: compareRowB },
                  unit,
                );
                const day = localTodayIso(timezone);
                downloadTextFile(`locations-insights-${day}.csv`, csv, 'text/csv');
              }}
            >
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              title="Save Insights as an image on your device"
              onClick={() =>
                void downloadElementPng(
                  'insights-export',
                  `locations-insights-${localTodayIso(timezone)}.png`,
                )
              }
            >
              Save image
            </Button>
          </div>
        </div>

        <InsightsHighlights
          badgesEarned={badges && !Array.isArray(badges) ? (badges.badges ?? []).filter((b) => b.earned).length : undefined}
          badgesTotal={badges && !Array.isArray(badges) ? badges.badges?.length : undefined}
        />

        <RangeInsightsCard />
        <OnThisDayCard />

        {/* Overview cards */}
        {overview && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard
              label="Total Distance"
              value={formatMilesOrKm(overview.total_distance_miles, unit)}
              icon={<Globe size={16} />}
            />
            <StatCard
              label="Days Tracked"
              value={formatNumber(overview.days_with_data)}
              icon={<Calendar size={16} />}
            />
            <StatCard
              label="Total Visits"
              value={formatNumber(overview.total_visits)}
              icon={<MapPin size={16} />}
            />
            <StatCard
              label="Total Journeys"
              value={formatNumber(overview.total_activities)}
              icon={<Activity size={16} />}
            />
            <StatCard
              label="Unique Places"
              value={formatNumber(overview.unique_places)}
              icon={<MapPin size={16} />}
            />
          </div>
        )}

        {Array.isArray(guesses) && guesses.length > 0 && (
          <div className="rounded-lg border border-border bg-bg p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text-muted">Activity guesses</h3>
            </div>
            <ul className="space-y-1 text-sm">
              {guesses.slice(0, 5).map((g) => (
                <li key={g.id} className="flex justify-between gap-2">
                  <span className="text-text">{g.label}</span>
                  <span className="text-text-muted">{g.count}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-text-muted">
              Rough labels from how long you stayed, the time of day and the place type.
            </p>
          </div>
        )}

        {/* Monthly distance chart */}
        {monthly && monthly.length > 0 && (
          <div className="bg-bg border border-border rounded-lg p-4">
            <h3 className="text-sm font-semibold text-text-muted mb-4">
              Monthly Distance ({unit})
            </h3>
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={monthlyChartData}>
                <XAxis
                  dataKey="month"
                  tick={{ fill: chart.muted, fontSize: 11 }}
                  tickFormatter={(v: string) => {
                    const [y, m] = v.split('-');
                    return m === '01' ? y : '';
                  }}
                />
                <YAxis tick={{ fill: chart.muted, fontSize: 11 }} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(_value, _name, item) => {
                    const miles = (item?.payload as { distance_miles?: number } | undefined)?.distance_miles ?? 0;
                    return [formatMilesOrKm(miles, unit), 'Distance'];
                  }}
                />
                <Bar dataKey="distance_plot" fill={chart.accent} radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[...monthly]
                .slice(-6)
                .reverse()
                .map((m) => {
                  const places = (m.top_places ?? []).filter(([name]) => !hiddenKeys.has(name)).slice(0, 3);
                  if (places.length === 0) return null;
                  return (
                    <div key={m.month} className="rounded-md border border-border/60 bg-surface/40 p-2">
                      <div className="mb-1 text-xs font-semibold text-text-muted">{formatMonth(m.month)}</div>
                      <ul className="space-y-0.5 text-xs">
                        {places.map((place) => {
                          const [name, count] = place;
                          const label = place[2] || name;
                          return (
                          <li key={name} className="flex justify-between gap-2">
                            <span className="truncate text-text">{label}</span>
                            <span className="shrink-0 font-mono text-text-muted">{count}</span>
                          </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Transport mode pie chart */}
          {modeData.length > 0 && (
            <div className="bg-bg border border-border rounded-lg p-4">
              <h3 className="text-sm font-semibold text-text-muted mb-4">
                Transport Modes
              </h3>
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie
                    data={modeData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={90}
                    innerRadius={50}
                    strokeWidth={0}
                  >
                    {modeData.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend
                    wrapperStyle={{ color: chart.muted, fontSize: '12px' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Top corridors */}
          {visibleCorridors.length > 0 && (
            <div className="bg-bg border border-border rounded-lg p-4">
              <h3 className="text-sm font-semibold text-text-muted mb-4 flex items-center gap-2">
                <ArrowLeftRight size={14} />
                Top Travel Corridors
              </h3>
              <div className="space-y-2">
                {visibleCorridors.slice(0, 10).map((c, i) => (
                  <Button
                    key={i}
                    variant="ghost"
                    asChild
                    title={`Open corridor ${c.from} to ${c.to}`}
                    className="h-auto min-h-11 w-full justify-start px-1 font-normal"
                  >
                    <Link to={corridorPath(c.from, c.to)}>
                      <div className="flex w-full items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs text-text">
                            {c.from} ↔ {c.to}
                          </div>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{
                                width: `${(c.count / visibleCorridors[0].count) * 100}%`,
                              }}
                            />
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-text-muted">{c.count}</span>
                      </div>
                    </Link>
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Yearly summary */}
        {yearly && yearly.length > 0 && (
          <div className="bg-bg border border-border rounded-lg p-4">
            <h3 className="text-sm font-semibold text-text-muted mb-4">
              Yearly Summary
            </h3>
            {/* Focusable so the arrow keys can scroll it. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <div className="overflow-x-auto" role="region" aria-label="Yearly summary table" tabIndex={0}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-text-muted text-xs border-b border-border">
                    <th className="text-left p-2">Year</th>
                    <th className="text-right p-2">Distance</th>
                    <th className="text-right p-2">Driving</th>
                    <th className="text-right p-2">Transit</th>
                    <th className="text-right p-2">Visits</th>
                    <th className="text-right p-2">Journeys</th>
                    <th className="text-right p-2">Days</th>
                  </tr>
                </thead>
                <tbody>
                  {yearly.map((y) => (
                    <tr
                      key={y.year}
                      className="border-b border-border/50 transition-colors duration-ui-emphasis ease-ui hover:bg-surface/50"
                    >
                      <td className="p-2 font-semibold">{y.year}</td>
                      <td className="p-2 text-right text-accent">
                        {formatMilesOrKm(y.distance_miles, unit)}
                      </td>
                      <td className="p-2 text-right text-text-muted">
                        {y.drive_miles != null ? formatMilesOrKm(y.drive_miles, unit) : '-'}
                      </td>
                      <td className="p-2 text-right text-text-muted">
                        {y.transit_miles != null ? formatMilesOrKm(y.transit_miles, unit) : '-'}
                      </td>
                      <td className="p-2 text-right">{formatNumber(y.visits)}</td>
                      <td className="p-2 text-right">
                        {formatNumber(y.activities)}
                      </td>
                      <td className="p-2 text-right">{y.days_tracked}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <InsightsStory
          yearly={yearly}
          monthly={monthly}
          hiddenKeys={hiddenKeys}
          chart={chart}
          pickedA={pickedA}
          pickedB={pickedB}
          onPickA={setPickedA}
          onPickB={setPickedB}
        />

        {homeWork && (homeWork.home || homeWork.work) && (
          <div className="rounded-lg border border-border bg-bg p-4">
            <h3 className="mb-3 text-sm font-semibold text-text-muted">Home and work (guessed)</h3>
            <p className="text-sm text-text">
              Home:{' '}
              {homeWork.home ? (
                <Link className="inline-flex min-h-11 items-center text-accent hover:underline" to={placePath(homeWork.home.cluster)} title="Open home guess">
                  {homeWork.home.label || homeWork.home.cluster}
                </Link>
              ) : (
                'unknown'
              )}
              {homeWork.home ? ` (${homeWork.home.visits} overnight visits)` : ''}
            </p>
            <p className="mt-1 text-sm text-text">
              Work: {homeWork.work ? (homeWork.work.label || homeWork.work.cluster) : 'unknown'}
              {homeWork.work ? ` (${homeWork.work.visits} weekday visits)` : ''}
            </p>
          </div>
        )}

        {flightSummary && (
          <div className="rounded-lg border border-border bg-bg p-4">
            <h3 className="mb-2 text-sm font-semibold text-text-muted flex items-center gap-2">
              <Plane size={14} />
              Flights
            </h3>
            <p className="text-sm text-text">
              {flightSummary.tagged} tagged as flying
              {flightSummary.taggedMiles > 0
                ? ` (${formatMilesOrKm(flightSummary.taggedMiles, unit)})`
                : ''}
              {flightSummary.guessed > 0
                ? ` · ${flightSummary.guessed} guessed from distance or speed (${formatMilesOrKm(flightSummary.guessedMiles, unit)})`
                : ''}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              Guessed legs are a heuristic (about 400 km or 250 km/h). Timeline flying mode is not overwritten.
            </p>
          </div>
        )}

        {visibleTrainHops.length > 0 && (
          <div className="rounded-lg border border-border bg-bg p-4">
            <h3 className="mb-3 text-sm font-semibold text-text-muted flex items-center gap-2">
              <TrainFront size={14} />
              Train hops (guess)
            </h3>
            <ul className="space-y-1 text-sm">
              {visibleTrainHops.slice(0, 12).map((h) => (
                <li key={`${h.date}-${h.from}-${h.to}`}>
                  <Button
                    type="button"
                    variant="ghost"
                    title={`Open Day View for ${h.date}`}
                    className="h-auto min-h-11 w-full justify-start whitespace-normal px-2 py-2 text-left font-normal"
                    onClick={() => void navigate(`/day/${h.date}`)}
                  >
                    {h.from} to {h.to} · {formatMilesOrKm(h.miles, unit)} · {h.hops} legs · {h.date}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {visibleLowMovement.length > 0 && (
          <div className="rounded-lg border border-border bg-bg p-4">
            <h3 className="mb-2 text-sm font-semibold text-text-muted">Low-movement days</h3>
            <p className="mb-3 text-xs text-text-muted">
              Little range and few places. A guess only, not a diagnosis.
            </p>
            <ul className="space-y-1 text-sm">
              {visibleLowMovement.slice(0, 12).map((d) => (
                <li key={d.date}>
                  <Button
                    type="button"
                    variant="ghost"
                    title={`Open Day View for ${d.date}`}
                    className="h-auto min-h-11 w-full justify-start whitespace-normal px-2 py-2 text-left font-normal"
                    onClick={() => void navigate(`/day/${d.date}`)}
                  >
                    {formatDate(d.date)} · {formatMilesOrKm(d.miles, unit)} · {d.clusters.join(', ')}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Fun facts */}
        {facts && facts.length > 0 && (
          <div className="bg-bg border border-border rounded-lg p-4">
            <h3 className="text-sm font-semibold text-text-muted mb-4 flex items-center gap-2">
              <Zap size={14} />
              Fun Facts
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {facts.map((fact, i) => {
                const formatted = formatFunFact(fact, unit);
                return (
                  <StatCard
                    key={i}
                    label={fact.label}
                    value={formatted.value}
                    description={formatted.description}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
