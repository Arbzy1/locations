import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDayData, useDays, useSources } from '../../hooks/useApi';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import MapView from './Map';
import Timeline from './Timeline';
import DayTable from './DayTable';
import { useDayListView } from '../../lib/explorer/day-list';
import DayEditTools from './DayEditTools';
import DayPhotos from './DayPhotos';
import { loadPhotos, photosForDay, type LoadedPhoto } from '../../lib/photos/day-photos';
import DayCalendar from './DayCalendar';
import DayPlaybackBar from './DayPlaybackBar';
import MobilePanel, { MobilePanelOpenButton, type MobilePanelHeight } from '../shell/MobilePanel';
import { formatDate, formatMilesOrKm, formatNumber } from '../../utils/format';
import { useUnits } from '../../lib/units';
import { MODE_COLORS, MODE_LABELS } from '../../types';
import type { Visit, Activity, Connector, MapFocusTarget, LineVariant } from '../../types';
import { withLineVariant } from '../../lib/map/lineVariant';
import {
  buildPlaybackSegments,
  playbackRange,
  positionAt,
  PLAYBACK_SPEEDS,
  DEFAULT_PLAYBACK_SPEED,
  type PlaybackSpeed,
} from '../../lib/explorer/dayPlayback';
import { sunTimes } from '../../utils/sunTimes';
import { isTypingTarget } from '../../lib/nav/command-query';
import { canStartDaySwipe, swipeDirection } from '../../lib/explorer/day-swipe';
import { sourceTokenVar } from '../../lib/explorer/hotspots';
import { Button } from '../ui/button';
import { ErrorState } from '../ui/states';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Loader2,
} from 'lucide-react';

const LINE_VARIANTS: { id: LineVariant; label: string; title: string }[] = [
  { id: 'best', label: 'Best', title: 'GPS points snapped onto roads where possible' },
  { id: 'recorded', label: 'Recorded', title: 'Only what your phone recorded: straight lines between GPS points' },
  { id: 'predicted', label: 'Predicted', title: 'A road route through your GPS points, or the rail line for a train' },
  { id: 'points', label: 'Points', title: 'Only the GPS points your phone recorded, with no lines between them' },
];

const LIST_VIEWS = [
  { id: 'timeline', label: 'Timeline', title: 'List the day as a timeline' },
  { id: 'table', label: 'Table', title: 'List the day as a table' },
] as const;

function formatMeters(m: number): string {
  return m >= 1000 ? `${formatNumber(m / 1000, 1)} km` : `${Math.round(m)} m`;
}

function focusTargetForVisit(v: Visit): MapFocusTarget {
  return { lat: v.lat, lon: v.lon, zoom: 16 };
}

function focusTargetForActivity(a: Activity): MapFocusTarget {
  if (a.route_geometry && a.route_geometry.length > 1) {
    return { bounds: a.route_geometry.map((c) => [c[0], c[1]] as [number, number]) };
  }
  return {
    bounds: [
      [a.start_lat, a.start_lon],
      [a.end_lat, a.end_lon],
    ],
  };
}

function focusTargetForConnector(c: Connector): MapFocusTarget {
  if (c.route_geometry && c.route_geometry.length > 1) {
    return { bounds: c.route_geometry.map((p) => [p[0], p[1]] as [number, number]) };
  }
  return {
    bounds: [
      [c.from_lat, c.from_lon],
      [c.to_lat, c.to_lon],
    ],
  };
}

interface Props {
  initialDate?: string;
}

/** Server progress stages in plain words. */
const DAY_STAGE_COPY: Record<string, string> = {
  'Loading day records': 'Reading your day',
  'Building timeline': 'Putting your day in order',
  'Routing journeys': 'Drawing journeys on real roads',
  'Connecting places': 'Joining up the gaps between places',
  'Resolving place names': 'Looking up place names',
  'Assembling day view': 'Almost there',
  Ready: 'Ready',
};

function plainDayStage(stage: string | undefined) {
  return (stage && DAY_STAGE_COPY[stage]) || 'Opening your day';
}

export default function DayView({ initialDate }: Props) {
  const [listView, setListView] = useDayListView();
  const navigate = useNavigate();
  const { data: allDays } = useDays();
  const { isDesktop, isPhone, isTablet } = useBreakpoint();
  const { unit, timezone } = useUnits();
  const [selectedDate, setSelectedDate] = useState(initialDate || '');
  const [mapFocus, setMapFocus] = useState<MapFocusTarget | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(() => {
    // Phones, and laptop-height screens where the open calendar left the timeline no room.
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px), (max-height: 1000px)').matches) {
      return false;
    }
    return true;
  });
  const [panelOpen, setPanelOpen] = useState(true);
  const [sheetHeight, setSheetHeight] = useState<MobilePanelHeight>('half');
  const [sizeSignal, setSizeSignal] = useState(0);
  const [prevInitialDate, setPrevInitialDate] = useState(initialDate);
  const [playTime, setPlayTime] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(DEFAULT_PLAYBACK_SPEED);
  const [followPlayhead, setFollowPlayhead] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<string[]>([]);
  const { data: sources } = useSources();
  const [lineVariant, setLineVariant] = useState<LineVariant>('best');
  const {
    data: dayData,
    isLoading,
    isFetching,
    progress,
    isError: dayFailed,
    error: dayError,
    refetch: refetchDay,
  } = useDayData(
    selectedDate,
    sourceFilter.length ? sourceFilter : undefined,
    { compare: lineVariant === 'predicted' },
  );
  /** Journeys with the line the toggle picked, for the map and playback alike. */
  const shownActivities = useMemo(
    () =>
      dayData && !('error' in dayData)
        ? lineVariant === 'best'
          ? dayData.activities
          : dayData.activities.map((a) => withLineVariant(a, lineVariant))
        : undefined,
    [dayData, lineVariant],
  );
  const gapSummary = useMemo(() => {
    const gaps = (dayData && !('error' in dayData) ? dayData.activities : [])
      .map((a) => a.prediction_gap)
      .filter((g): g is NonNullable<typeof g> => Boolean(g));
    if (!gaps.length) return null;
    return {
      within: Math.round(gaps.reduce((s, g) => s + g.within100Pct, 0) / gaps.length),
      maxM: Math.max(...gaps.map((g) => g.maxM)),
      journeys: gaps.length,
    };
  }, [dayData]);

  const sourceColors = useMemo(() => {
    const map: Record<string, string> = {};
    // One source would paint every journey the same colour; keep per-journey colours then.
    if ((sources?.length ?? 0) < 2) return map;
    for (const s of sources ?? []) map[s.id] = sourceTokenVar(s.color);
    return map;
  }, [sources]);

  const bumpSize = useCallback(() => setSizeSignal((n) => n + 1), []);

  const segments = useMemo(() => {
    if (!selectedDate || !dayData || 'error' in dayData) return [];
    return buildPlaybackSegments(selectedDate, dayData.visits, shownActivities ?? [], dayData.connectors);
  }, [dayData, selectedDate, shownActivities]);

  const range = useMemo(() => playbackRange(segments), [segments]);

  /** Photos picked from the device this visit to the page (never uploaded). */
  const [photos, setPhotos] = useState<LoadedPhoto[]>([]);
  const dayPhotos = useMemo(() => {
    if (!photos.length || !selectedDate) return { placed: [], unplaced: 0 };
    const firstIso =
      dayData && !('error' in dayData) ? (dayData.visits[0]?.start ?? dayData.activities[0]?.start ?? null) : null;
    // Within the recorded day (give or take 30 minutes), place by the timeline; otherwise leave it.
    const slack = 30 * 60_000;
    const locate = (ms: number) =>
      range && ms >= range.startMs - slack && ms <= range.endMs + slack ? positionAt(segments, ms) : null;
    return photosForDay(photos, selectedDate, firstIso, locate);
  }, [photos, selectedDate, dayData, range, segments]);
  const addPhotos = useCallback(async (files: File[], onProgress: (done: number) => void) => {
    const loaded = await loadPhotos(files, onProgress);
    setPhotos((prev) => {
      const seen = new Set(prev.map((p) => p.id));
      return [...prev, ...loaded.filter((p) => !seen.has(p.id))];
    });
  }, []);
  const rangeKey = range ? `${selectedDate}:${range.startMs}:${range.endMs}` : '';
  const [prevRangeKey, setPrevRangeKey] = useState(rangeKey);
  if (rangeKey !== prevRangeKey) {
    setPrevRangeKey(rangeKey);
    setPlaying(false);
    setFollowPlayhead(false);
    setPlayTime(range?.startMs ?? null);
  }

  const playTimeRef = useRef(playTime);
  const speedRef = useRef(speed);
  const rangeRef = useRef(range);
  useEffect(() => {
    playTimeRef.current = playTime;
    speedRef.current = speed;
    rangeRef.current = range;
  });

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const r = rangeRef.current;
      if (!r) {
        setPlaying(false);
        return;
      }
      const dt = now - last;
      last = now;
      const advanceMs = (speedRef.current * 60_000 * dt) / 1000;
      const next = Math.min(r.endMs, (playTimeRef.current ?? r.startMs) + advanceMs);
      setPlayTime(next);
      if (next >= r.endMs) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const playheadPos = useMemo(() => {
    if (playTime == null || segments.length === 0) return null;
    return positionAt(segments, playTime);
  }, [segments, playTime]);

  const sunLoc = useMemo(() => {
    if (!dayData || 'error' in dayData) return null;
    const v = dayData.visits[0];
    if (v) return { lat: v.lat, lon: v.lon };
    const a = dayData.activities[0];
    if (a) return { lat: a.start_lat, lon: a.start_lon };
    return null;
  }, [dayData]);

  const sun = useMemo(() => {
    if (!sunLoc || !selectedDate) return { sunrise: null as Date | null, sunset: null as Date | null };
    return sunTimes(sunLoc.lat, sunLoc.lon, selectedDate);
  }, [sunLoc, selectedDate]);

  const seek = useCallback((t: number) => {
    setPlayTime(t);
    setFollowPlayhead(true);
    setMapFocus(null);
  }, []);

  const togglePlay = useCallback(() => {
    const r = rangeRef.current;
    if (!r) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    const t = playTimeRef.current ?? r.startMs;
    if (t >= r.endMs) setPlayTime(r.startMs);
    setFollowPlayhead(true);
    setMapFocus(null);
    setPlaying(true);
  }, [playing]);

  const cycleSpeed = useCallback(() => {
    setSpeed((s) => PLAYBACK_SPEEDS[(PLAYBACK_SPEEDS.indexOf(s) + 1) % PLAYBACK_SPEEDS.length]);
  }, []);

  const handleVisitOnMap = useCallback((v: Visit) => {
    setPlaying(false);
    setFollowPlayhead(false);
    setPlayTime(Date.parse(v.start));
    setMapFocus(focusTargetForVisit(v));
  }, []);

  // The journey in focus on the map (others fade back), per day.
  const [journeyFocus, setJourneyFocus] = useState<{ date: string; start: string } | null>(null);
  const focusedJourney = journeyFocus && journeyFocus.date === selectedDate ? journeyFocus.start : null;
  const focusJourney = useCallback(
    (start: string | null) => setJourneyFocus(start && selectedDate ? { date: selectedDate, start } : null),
    [selectedDate],
  );

  const handleActivityOnMap = useCallback((a: Activity) => {
    setPlaying(false);
    setFollowPlayhead(false);
    setPlayTime(Date.parse(a.start));
    setMapFocus(focusTargetForActivity(a));
    focusJourney(a.start);
  }, [focusJourney]);

  const handleUnknownOnMap = useCallback((connector: Connector | null, startIso: string) => {
    setPlaying(false);
    setFollowPlayhead(false);
    setPlayTime(Date.parse(startIso));
    if (connector) setMapFocus(focusTargetForConnector(connector));
    else setMapFocus(null);
  }, []);

  const dateList = useMemo(
    () => allDays?.map((d) => d.date) ?? [],
    [allDays],
  );

  const setDateAndClearFocus = useCallback(
    (date: string) => {
      setSelectedDate(date);
      setMapFocus(null);
      void navigate(`/day/${date}`);
    },
    [navigate],
  );

  if (initialDate !== prevInitialDate) {
    setPrevInitialDate(initialDate);
    if (initialDate && initialDate !== selectedDate) {
      setSelectedDate(initialDate);
      setMapFocus(null);
    }
  } else if (!selectedDate && dateList.length) {
    setSelectedDate(dateList[dateList.length - 1]);
  }

  const currentIdx = dateList.indexOf(selectedDate);
  const canPrev = currentIdx > 0;
  const canNext = currentIdx >= 0 && currentIdx < dateList.length - 1;

  const goToPrev = useCallback(() => {
    if (canPrev) setDateAndClearFocus(dateList[currentIdx - 1]);
  }, [canPrev, currentIdx, dateList, setDateAndClearFocus]);
  const goToNext = useCallback(() => {
    if (canNext) setDateAndClearFocus(dateList[currentIdx + 1]);
  }, [canNext, currentIdx, dateList, setDateAndClearFocus]);

  // Swipe on the panel (never the map, which pans) moves between days with
  // data. Mostly-vertical drags belong to the bottom sheet and scrolling.
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const onPanelTouchStart = useCallback((e: React.TouchEvent) => {
    const t = e.touches[0];
    // A second finger is a pinch, not a swipe.
    const ok = t && e.touches.length === 1 && canStartDaySwipe(e.target, e.currentTarget);
    touchStart.current = ok ? { x: t.clientX, y: t.clientY } : null;
  }, []);
  const onPanelTouchCancel = useCallback(() => {
    touchStart.current = null;
  }, []);
  const onPanelTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const start = touchStart.current;
      touchStart.current = null;
      const t = e.changedTouches[0];
      if (!start || !t) return;
      const dir = swipeDirection(t.clientX - start.x, t.clientY - start.y);
      if (!dir) return;
      if (dir === 'next' ? !canNext : !canPrev) return;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) navigator.vibrate?.(10);
      if (dir === 'next') goToNext();
      else goToPrev();
    },
    [canNext, canPrev, goToNext, goToPrev],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey) return;
      if (e.key === '[') {
        e.preventDefault();
        goToPrev();
      } else if (e.key === ']') {
        e.preventDefault();
        goToNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goToPrev, goToNext]);

  const iconBtn =
    'flex h-11 w-11 items-center justify-center rounded border border-border transition-colors duration-ui-fast ease-ui hover:bg-bg disabled:cursor-not-allowed disabled:opacity-30';

  const barInPanel =
    !isDesktop && ((isPhone && panelOpen && sheetHeight === 'full') || (isTablet && panelOpen));

  const playbackBar =
    range && playTime != null ? (
      <DayPlaybackBar
        rangeStart={range.startMs}
        rangeEnd={range.endMs}
        time={playTime}
        playing={playing}
        speed={speed}
        sunriseMs={sun.sunrise?.getTime() ?? null}
        sunsetMs={sun.sunset?.getTime() ?? null}
        timezone={timezone}
        compact={!isDesktop}
        onTogglePlay={togglePlay}
        onCycleSpeed={cycleSpeed}
        onSeek={seek}
      />
    ) : null;

  const overlayClass = isDesktop
    ? 'bottom-3 left-3 w-[min(22rem,calc(100%-11rem))]'
    : isTablet
      ? 'left-3 right-3 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px)+0.75rem)]'
      : !panelOpen || sheetHeight === 'peek'
        ? 'left-3 right-3 bottom-[calc(38%+0.5rem)]'
        : 'left-3 right-3 bottom-[calc(55%+0.5rem)]';

  const fixSummary = useMemo(() => {
    if (!dayData || 'error' in dayData) return null;
    let points = 0;
    let withFixes = 0;
    let maxGapS = 0;
    for (const a of dayData.activities) {
      const fixes = a.gps_fixes ?? [];
      points += fixes.length;
      if (fixes.length) withFixes += 1;
      for (let k = 1; k < fixes.length; k++) maxGapS = Math.max(maxGapS, fixes[k][2] - fixes[k - 1][2]);
    }
    return {
      points,
      withFixes,
      journeys: dayData.activities.length,
      maxGapMin: maxGapS ? Math.round(maxGapS / 60) : null,
    };
  }, [dayData]);

  const mapProps = {
    visits: dayData && !('error' in dayData) ? dayData.visits : undefined,
    activities: shownActivities,
    lineVariant,
    connectors: dayData && !('error' in dayData) ? dayData.connectors : undefined,
    focusTarget: mapFocus,
    sizeSignal,
    playhead: playheadPos ? { lat: playheadPos.lat, lon: playheadPos.lon } : null,
    followPlayhead,
    dayDate: selectedDate || undefined,
    sourceColors,
    focusedJourney,
    onFocusJourney: focusJourney,
    photoPins: dayPhotos.placed,
  };

  const sourceChips =
    sources && sources.length > 1 ? (
      <div className="mt-3 flex flex-wrap gap-1">
        {sources.map((s) => {
          const on = sourceFilter.includes(s.id) || sourceFilter.length === 0;
          return (
            <Button
              key={s.id}
              type="button"
              variant={on ? 'default' : 'outline'}
              size="sm"
              title={on ? `Hide ${s.label}` : `Show ${s.label}`}
              onClick={() =>
                setSourceFilter((current) => {
                  if (current.includes(s.id)) return current.filter((id) => id !== s.id);
                  if (current.length === 0) return sources.filter((x) => x.id !== s.id).map((x) => x.id);
                  return [...current, s.id];
                })
              }
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: sourceTokenVar(s.color) }} />
              {s.label}
            </Button>
          );
        })}
      </div>
    ) : null;

  const sidePanel = (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden bg-surface"
      onTouchStart={onPanelTouchStart}
      onTouchEnd={onPanelTouchEnd}
      onTouchCancel={onPanelTouchCancel}
    >
      <div className="shrink-0 border-b border-border p-4">
        <div className="mb-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar size={20} className="text-accent" />
            <h1 className="text-lg font-semibold">Day View</h1>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={goToPrev}
              disabled={!canPrev}
              className={iconBtn}
              aria-label="Previous day with data"
              title="Go to previous day with data"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={goToNext}
              disabled={!canNext}
              className={iconBtn}
              aria-label="Next day with data"
              title="Go to next day with data"
            >
              <ChevronRight size={16} />
            </button>
            <button
              type="button"
              onClick={() => setCalendarOpen((o) => !o)}
              className={iconBtn}
              aria-expanded={calendarOpen}
              aria-label={calendarOpen ? 'Hide calendar' : 'Show calendar'}
              title={calendarOpen ? 'Hide calendar' : 'Show calendar'}
            >
              <ChevronDown
                size={16}
                className={`transition-transform duration-ui-drawer ease-ui-drawer ${
                  calendarOpen ? 'rotate-180' : 'rotate-0'
                }`}
              />
            </button>
          </div>
        </div>

        {selectedDate && (
          <div className="text-sm text-text-muted">{formatDate(selectedDate)}</div>
        )}
        {sourceChips}

        {allDays && allDays.length > 0 && (
          <div
            className={`grid transition-[grid-template-rows,opacity] duration-ui-drawer ease-ui-drawer ${
              calendarOpen
                ? 'grid-rows-[1fr] opacity-100'
                : 'grid-rows-[0fr] opacity-0'
            }`}
          >
            <div className="min-h-0 overflow-hidden">
              <DayCalendar
                days={allDays}
                selectedDate={selectedDate}
                onSelectDate={setDateAndClearFocus}
              />
            </div>
          </div>
        )}
      </div>

      {dayData && !('error' in dayData) && (
        <div className="shrink-0 border-b border-border p-4">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <div className="text-lg font-semibold text-accent">
                {formatMilesOrKm(dayData.total_distance_miles, unit)}
              </div>
              <div className="text-xs text-text-muted">Total</div>
            </div>
            <div>
              <div className="text-lg font-semibold text-visit">
                {dayData.visits.length}
              </div>
              <div className="text-xs text-text-muted">Visits</div>
            </div>
            <div>
              <div className="text-lg font-semibold text-walk">
                {dayData.activities.length}
              </div>
              <div className="text-xs text-text-muted">Journeys</div>
            </div>
          </div>

          {Object.keys(dayData.modes).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {Object.entries(dayData.modes).map(([mode, count]) => (
                <span
                  key={mode}
                  className="rounded-full px-2 py-0.5 text-xs"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${MODE_COLORS[mode] || 'var(--text-muted)'} 13%, transparent)`,
                    color: MODE_COLORS[mode] || 'var(--text-muted)',
                  }}
                >
                  {MODE_LABELS[mode] || mode} ({count})
                </span>
              ))}
            </div>
          )}

          {dayData.clusters.length > 0 && (
            <div className="mt-2 text-xs text-text-muted">
              {dayData.clusters.join(' / ')}
            </div>
          )}

          <div className="mt-3">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">Journey lines</div>
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-bg p-1" role="radiogroup" aria-label="Journey lines">
              {LINE_VARIANTS.map((v) => (
                <Button
                  key={v.id}
                  role="radio"
                  aria-checked={lineVariant === v.id}
                  variant={lineVariant === v.id ? 'default' : 'ghost'}
                  size="sm"
                  title={v.title}
                  onClick={() => setLineVariant(v.id)}
                >
                  {v.label}
                </Button>
              ))}
            </div>
            {lineVariant === 'predicted' && gapSummary && (
              <p className="mt-2 text-xs text-text-muted">
                OSRM's predicted routes pass within 100 m of {gapSummary.within}% of your GPS points
                (worst {formatMeters(gapSummary.maxM)} off, {gapSummary.journeys} journey
                {gapSummary.journeys === 1 ? '' : 's'} with GPS).
              </p>
            )}
            {lineVariant === 'recorded' && (
              <p className="mt-2 text-xs text-text-muted">Straight lines between the GPS points your phone recorded.</p>
            )}
            {lineVariant === 'points' && fixSummary && (
              <p className="mt-2 text-xs text-text-muted">
                {formatNumber(fixSummary.points)} GPS point{fixSummary.points === 1 ? '' : 's'} across{' '}
                {fixSummary.withFixes} of {fixSummary.journeys} journeys
                {fixSummary.maxGapMin !== null && `; longest gap between points ${fixSummary.maxGapMin} min`}.
                {fixSummary.withFixes < fixSummary.journeys &&
                  ` ${fixSummary.journeys - fixSummary.withFixes} had none, so they show nothing here.`}{' '}
                Tap a point for its time.
              </p>
            )}
          </div>
        </div>
      )}

      {barInPanel && playbackBar && (
        <div className="shrink-0 border-b border-border p-3">{playbackBar}</div>
      )}

      <div className="min-h-40 flex-1 overflow-y-auto">
        {isLoading || (isFetching && progress) ? (
          <div className="flex flex-col gap-4 p-6" aria-live="polite">
            <div className="flex items-center gap-3">
              <Loader2 size={22} className="shrink-0 animate-spin text-accent" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="truncate text-sm font-medium text-text">
                    {plainDayStage(progress?.stage)}
                  </div>
                  <div className="shrink-0 font-mono text-sm text-accent">
                    {Math.round(progress?.percent ?? 0)}%
                  </div>
                </div>
                {progress?.total ? (
                  <div className="mt-0.5 truncate text-xs text-text-muted">
                    {progress.done ?? 0} of {progress.total}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="h-1.5 overflow-hidden rounded-full bg-border">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-ui-progress ease-ui"
                style={{ width: `${Math.min(100, Math.max(0, progress?.percent ?? 0))}%` }}
              />
            </div>

            <p className="text-xs leading-relaxed text-text-muted">
              The first time you open a day, its journeys are matched to real roads and its places
              are named. That is saved, so the day opens straight away next time.
            </p>
          </div>
        ) : dayData && !('error' in dayData) ? (
          <>
          <div role="group" aria-label="Show this day as" className="grid grid-cols-2 gap-1 border-b border-border p-2">
            {LIST_VIEWS.map((v) => (
              <Button
                key={v.id}
                variant={listView === v.id ? 'default' : 'ghost'}
                size="sm"
                aria-pressed={listView === v.id}
                title={v.title}
                onClick={() => setListView(v.id)}
              >
                {v.label}
              </Button>
            ))}
          </div>
          {listView === 'table' ? (
            <DayTable
              visits={dayData.visits}
              activities={dayData.activities}
              connectors={dayData.connectors}
              date={selectedDate}
              onVisitClick={handleVisitOnMap}
              onActivityClick={handleActivityOnMap}
              onUnknownClick={handleUnknownOnMap}
            />
          ) : (
            <Timeline
              visits={dayData.visits}
              activities={dayData.activities}
              connectors={dayData.connectors}
              date={selectedDate}
              activeTime={playTime}
              onVisitClick={handleVisitOnMap}
              onActivityClick={handleActivityOnMap}
              onUnknownClick={handleUnknownOnMap}
              sourceColors={sourceColors}
            />
          )}
          {selectedDate && (
            <DayPhotos
              date={selectedDate}
              all={photos}
              placed={dayPhotos.placed}
              unplaced={dayPhotos.unplaced}
              onLoad={addPhotos}
              onClear={() => setPhotos([])}
              onShow={(p) => setMapFocus({ lat: p.lat, lon: p.lon, zoom: 16 })}
              onGoToDay={setDateAndClearFocus}
            />
          )}
          {selectedDate && (
            <DayEditTools
              date={selectedDate}
              sampleStart={dayData.visits[0]?.start ?? dayData.activities[0]?.start ?? null}
            />
          )}
          </>
        ) : dayFailed ? (
          <ErrorState
            title="This day did not load."
            message={`${dayError instanceof Error ? dayError.message : 'Something went wrong.'} Your data is safe; routing or the connection may have been slow.`}
            retryTitle="Load this day again"
            onRetry={() => void refetchDay()}
          />
        ) : (
          <div className="p-4 text-sm text-text-muted">
            {selectedDate
              ? 'No data for this date'
              : 'Select a date to view'}
          </div>
        )}
      </div>
    </div>
  );

  const mapWithOverlay = (
    <div
      role="region"
      aria-label="Map of this day. The Day View panel lists the same stays and journeys, and can show them as a table."
      className="relative min-h-0 flex-1"
    >
      <MapView {...mapProps} hideMiniMap={Boolean(!barInPanel && playbackBar)} />
      {!barInPanel && playbackBar && (
        <div className={`pointer-events-none absolute z-[1000] ${overlayClass}`}>
          <div className="pointer-events-auto">{playbackBar}</div>
        </div>
      )}
    </div>
  );

  // A flex column, so the map wrapper inside (flex-1) gets a height; as a block it collapsed to 0.
  const mapPane = (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {mapWithOverlay}
      <MobilePanelOpenButton
        label="Show day panel"
        visible={!panelOpen}
        onClick={() => setPanelOpen(true)}
      />
      <MobilePanel
        open={panelOpen}
        onOpenChange={setPanelOpen}
        height={sheetHeight}
        onHeightChange={setSheetHeight}
        title="Day View"
        onLayoutChange={bumpSize}
        bodyClassName="flex min-h-0 flex-col overflow-hidden"
      >
        {sidePanel}
      </MobilePanel>
    </div>
  );

  if (isDesktop) {
    return (
      <div className="flex h-full min-h-0">
        <div className="flex w-96 shrink-0 flex-col overflow-hidden border-r border-border bg-surface">
          {sidePanel}
        </div>
        {mapWithOverlay}
      </div>
    );
  }

  return <div className="relative flex h-full min-h-0">{mapPane}</div>;
}
