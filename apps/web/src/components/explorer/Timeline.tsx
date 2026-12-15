import { useState } from 'react';
import type { Visit, Activity, Connector } from '../../types';
import TimelineItemEditor from './TimelineItemEditor';
import { useSession } from '../../lib/auth';
import { MODE_LABELS } from '../../types';
import { formatTime, formatDuration, formatDistance, type DistanceUnit } from '../../utils/format';
import { useUnits } from '../../lib/units';
import {
  continuesPastDate,
  startedBeforeDate,
  UNKNOWN_MOVEMENT_HINT,
} from '../../lib/explorer/dayPlayback';
import { cn } from '../../lib/utils';
import ModeDetectionChip from './ModeDetectionChip';
import { journeyColor, useJourneyColoring } from '../../lib/map/journeyColors';
import {
  MapPin,
  Footprints,
  Car,
  Bus,
  Train,
  Bike,
  Plane,
  CircleDot,
  HelpCircle,
  ChevronDown,
  ChevronRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  RotateCw,
  Navigation,
  GitFork,
  LogIn,
  LogOut,
  CornerDownRight,
  Clock,
} from 'lucide-react';

const MODE_ICONS: Record<string, React.ReactNode> = {
  walking: <Footprints size={12} />,
  car: <Car size={12} />,
  bus: <Bus size={12} />,
  train: <Train size={12} />,
  cycling: <Bike size={12} />,
  subway: <Train size={12} />,
  flying: <Plane size={12} />,
  unknown: <HelpCircle size={12} />,
};

function DirectionIcon({ direction }: { direction: string }) {
  const d = direction.toLowerCase();
  const size = 10;
  if (d.includes('sharp') && d.includes('left')) return <ArrowLeft size={size} />;
  if (d.includes('sharp') && d.includes('right')) return <ArrowRight size={size} />;
  if (d.includes('bear') || (d.includes('slight') && d.includes('left'))) return <ArrowUpLeft size={size} />;
  if (d.includes('bear') || (d.includes('slight') && d.includes('right'))) return <ArrowUpRight size={size} />;
  if (d.includes('left')) return <CornerDownRight size={size} style={{ transform: 'scaleX(-1)' }} />;
  if (d.includes('right')) return <CornerDownRight size={size} />;
  if (d.includes('straight') || d.includes('continue')) return <ArrowUp size={size} />;
  if (d.includes('roundabout') || d.includes('rotary')) return <RotateCw size={size} />;
  if (d.includes('depart')) return <Navigation size={size} />;
  if (d.includes('arrive')) return <MapPin size={size} />;
  if (d.includes('fork') || d.includes('keep')) return <GitFork size={size} />;
  if (d.includes('ramp') || d.includes('merge')) return <LogIn size={size} />;
  if (d.includes('exit')) return <LogOut size={size} />;
  return <ArrowUp size={size} />;
}

function ActivitySteps({ activity, unit }: { activity: Activity; unit: DistanceUnit }) {
  const [expanded, setExpanded] = useState(false);
  const steps = activity.steps?.filter((s) => s.distance_meters > 10) || [];
  if (steps.length === 0) return null;

  return (
    <div className="mt-1">
      <button
        type="button"
        title={expanded ? 'Hide road-by-road steps' : 'Show road-by-road steps'}
        onClick={(e) => {
          e.stopPropagation();
          setExpanded(!expanded);
        }}
        className="flex min-h-11 items-center gap-1 text-xs text-text-muted transition-colors duration-ui-fast ease-ui hover:text-text"
      >
        {expanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
        <Navigation size={9} />
        <span>{steps.length} {steps.length === 1 ? 'road' : 'roads'}</span>
      </button>
      {expanded && (
        <div className="mt-1 ml-0.5 border-l-2 border-border pl-2 space-y-0.5">
          {steps.map((step, i) => (
            <div key={i} className="text-xs flex items-start gap-1.5">
              <span className="text-text-muted mt-0.5 shrink-0">
                <DirectionIcon direction={step.direction} />
              </span>
              <div className="flex-1 min-w-0">
                <span className="text-accent font-medium">{step.direction}</span>
                {step.name && <span className="text-text ml-1">onto {step.name}</span>}
                <span className="text-text-muted ml-1">
                  {formatDistance(step.distance_meters, unit)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Build a short "story" summary of the day */
function buildDaySummary(visits: Visit[], activities: Activity[]): string {
  if (visits.length === 0) return '';

  // Deduplicate consecutive visits at same place
  const uniqueStops: string[] = [];
  for (const v of visits) {
    const name = v.place_name || v.cluster;
    if (uniqueStops.length === 0 || uniqueStops[uniqueStops.length - 1] !== name) {
      uniqueStops.push(name);
    }
  }

  // Find unique modes used
  const modes = [...new Set(activities.map((a) => (MODE_LABELS[a.mode] || a.mode).toLowerCase()))];
  const modeStr = modes.length > 0 ? modes.join(' & ') : 'travelling';

  if (uniqueStops.length <= 1) {
    const place = uniqueStops[0] || 'one location';
    // Same stop name either side of journeys (Home, walk, Home) is a round trip, not a quiet day.
    if (activities.length > 0) {
      return `Out and back from ${place}: ${activities.length} journey${activities.length === 1 ? '' : 's'} by ${modeStr}.`;
    }
    return `Stayed at ${place} all day.`;
  }

  if (uniqueStops.length === 2) {
    return `${uniqueStops[0]} → ${uniqueStops[1]} by ${modeStr}.`;
  }

  if (uniqueStops.length <= 5) {
    return uniqueStops.join(' → ');
  }

  // For long days, summarize
  const first = uniqueStops[0];
  const last = uniqueStops[uniqueStops.length - 1];
  const middle = uniqueStops.slice(1, -1);
  const uniqueMiddle = [...new Set(middle)];

  if (first === last) {
    return `Started & ended at ${first}. Visited ${uniqueMiddle.slice(0, 4).join(', ')}${uniqueMiddle.length > 4 ? ` + ${uniqueMiddle.length - 4} more` : ''}.`;
  }
  return `${first} → ${uniqueMiddle.slice(0, 3).join(' → ')}${uniqueMiddle.length > 3 ? ` → ...` : ''} → ${last}`;
}

type CoreEvent =
  | { type: 'visit'; data: Visit; time: string; endTime: string }
  | { type: 'activity'; data: Activity; time: string; endTime: string; journeyIndex: number };

type TimelineEvent =
  | CoreEvent
  | {
      type: 'unknown';
      time: string;
      endTime: string;
      gapMinutes: number;
      connector?: Connector;
    };

interface Props {
  visits: Visit[];
  activities: Activity[];
  connectors?: Connector[];
  date: string;
  /** Playback clock (ms). Highlights the matching row. */
  activeTime?: number | null;
  /** Focus the map on this visit (e.g. place name / stop). */
  onVisitClick?: (visit: Visit) => void;
  /** Focus the map on this journey segment (walking, car, etc.). */
  onActivityClick?: (activity: Activity) => void;
  onUnknownClick?: (connector: Connector | null, startIso: string) => void;
  sourceColors?: Record<string, string>;
}

function isActiveRow(startIso: string, endIso: string, activeTime?: number | null): boolean {
  if (activeTime == null) return false;
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  return activeTime >= start && activeTime < end;
}

function matchConnector(
  connectors: Connector[],
  fromIso: string,
  toIso: string,
  used: Set<Connector>,
): Connector | undefined {
  const exact = connectors.find(
    (c) => !used.has(c) && c.from_time === fromIso && c.to_time === toIso,
  );
  if (exact) return exact;
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  return connectors.find((c) => {
    if (used.has(c)) return false;
    return Math.abs(Date.parse(c.from_time) - fromMs) < 2000 && Math.abs(Date.parse(c.to_time) - toMs) < 2000;
  });
}

function buildTimelineEvents(
  visits: Visit[],
  sortedActivities: Activity[],
  connectors: Connector[],
): TimelineEvent[] {
  const core: CoreEvent[] = [
    ...visits.map((v) => ({ type: 'visit' as const, data: v, time: v.start, endTime: v.end })),
    ...sortedActivities.map((a, i) => ({
      type: 'activity' as const,
      data: a,
      time: a.start,
      endTime: a.end,
      journeyIndex: i,
    })),
  ].sort((a, b) => a.time.localeCompare(b.time));

  const used = new Set<Connector>();
  const events: TimelineEvent[] = [];
  for (let i = 0; i < core.length; i++) {
    const event = core[i];
    events.push(event);
    if (i === core.length - 1) break;
    const next = core[i + 1];
    const connector = matchConnector(connectors, event.endTime, next.time, used);
    const gapMinutes = Math.max(
      0,
      (Date.parse(next.time) - Date.parse(event.endTime)) / 60000,
    );
    if (connector) {
      used.add(connector);
      events.push({
        type: 'unknown',
        time: connector.from_time,
        endTime: connector.to_time,
        gapMinutes: Math.max(
          gapMinutes,
          (Date.parse(connector.to_time) - Date.parse(connector.from_time)) / 60000,
        ),
        connector,
      });
    } else if (gapMinutes > 5) {
      events.push({
        type: 'unknown',
        time: event.endTime,
        endTime: next.time,
        gapMinutes,
      });
    }
  }
  return events;
}

function accuracyTitle(acc: NonNullable<Activity['accuracy']>, unit: DistanceUnit): string {
  if (!acc.fixes) return 'Low confidence: no GPS points were recorded for this journey';
  const offset =
    acc.meanOffsetM == null
      ? ''
      : `, line sits ${unit === 'mi' ? `${Math.round(acc.meanOffsetM * 1.09361)} yd` : `${acc.meanOffsetM} m`} from them on average`;
  return `${acc.score[0].toUpperCase()}${acc.score.slice(1)} confidence: ${acc.fixes} GPS points, longest gap ${acc.maxGapMin} min${offset}`;
}

/** Translucent colour for hex values and `var(--token)` alike (`${hex}55` breaks on var()). */
const tint = (color: string, percent: number) =>
  `color-mix(in srgb, ${color} ${percent}%, transparent)`;

const rowBtnClass =
  'flex w-full text-left rounded-lg -mx-1 px-1 transition-colors duration-ui-emphasis ease-ui cursor-pointer hover:bg-bg/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

export default function Timeline({
  visits,
  activities,
  connectors = [],
  date,
  activeTime = null,
  onVisitClick,
  onActivityClick,
  onUnknownClick,
  sourceColors,
}: Props) {
  const { timezone, unit } = useUnits();
  const { data: session } = useSession();
  // The shared demo cannot write; everyone else can annotate their own day.
  const [coloring] = useJourneyColoring();
  const editable = Boolean(session?.user) && (session?.user as { role?: string } | undefined)?.role !== 'demo';
  const sortedActivities = [...activities].sort((a, b) => a.start.localeCompare(b.start));
  const totalJourneys = sortedActivities.length;
  const events = buildTimelineEvents(visits, sortedActivities, connectors);

  if (events.length === 0) {
    return <div className="text-text-muted text-sm p-4">No events for this day.</div>;
  }

  // "Merge with next stay" needs the stay that follows each one.
  const sortedVisits = [...visits].sort((a, b) => a.start.localeCompare(b.start));
  const nextVisitStart = new Map(sortedVisits.slice(0, -1).map((v, i) => [v.start, sortedVisits[i + 1]!.start]));

  const summary = buildDaySummary(visits, sortedActivities);
  // One note for a day with no GPS at all, instead of the same tag on every journey.
  const allLow =
    sortedActivities.length > 0 && sortedActivities.every((a) => a.accuracy?.score === 'low');

  return (
    <div>
      {/* Day story summary */}
      {summary && (
        <div className="px-4 py-3 bg-accent/5 border-b border-border">
          <div className="text-xs font-semibold text-accent mb-1 uppercase tracking-wide">Your day</div>
          <div className="text-sm text-text/90 leading-relaxed">{summary}</div>
        </div>
      )}
      {allLow && (
        <p className="border-b border-border px-4 py-2 text-xs text-text-muted">
          No GPS was recorded on this day, so journey routes are estimated.
        </p>
      )}

      {/* Timeline with visual spine */}
      <div className="relative">
        {events.map((event, i) => {
          const isLast = i === events.length - 1;
          const active = isActiveRow(event.time, event.endTime, activeTime);

          if (event.type === 'visit') {
            const v = event.data;
            const stopNum = v.stop_number || i + 1;
            const fromYesterday = startedBeforeDate(v.start, date);
            const overnight = continuesPastDate(v.end, date);

            return (
              <div key={`v-${i}`} className="relative">
                <button
                  type="button"
                  onClick={() => onVisitClick?.(v)}
                  disabled={!onVisitClick}
                  title={onVisitClick ? 'Show this visit on the map' : 'Visit details'}
                  className={cn(
                    onVisitClick ? rowBtnClass : 'flex w-full text-left',
                    'pb-0',
                    active && 'bg-accent/10 ring-1 ring-accent/30',
                  )}
                >
                  <div className="w-16 shrink-0 flex flex-col items-center">
                    <div className="text-xs text-text-muted font-mono mb-1 w-full text-center">
                      {formatTime(v.start, timezone)}
                    </div>
                    <div className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-on-accent z-10"
                      style={{
                        background: (v.source_id && sourceColors?.[v.source_id]) || 'var(--visit)',
                        border: '2.5px solid color-mix(in srgb, var(--on-accent) 40%, transparent)',
                      }}>
                      {stopNum}
                    </div>
                    {!isLast && (
                      <div className="w-0.5 flex-1 bg-border/60 min-h-2" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 pb-2 pt-5">
                    <div className="text-sm font-semibold text-text leading-tight">
                      {v.place_name || v.cluster}
                    </div>
                    {v.place_short_address && (
                      <div className="text-xs text-text-muted">{v.place_short_address}</div>
                    )}
                    {v.semantic_type !== 'Unknown' && (
                      <div className="text-xs text-accent-strong">{v.semantic_type}</div>
                    )}

                    <div className="flex items-center gap-2 mt-1.5">
                      <div className="h-5 rounded flex items-center px-2 gap-1"
                        style={{
                          backgroundColor: 'color-mix(in srgb, var(--visit) 10%, transparent)',
                          border: '1px solid color-mix(in srgb, var(--visit) 20%, transparent)',
                          flexBasis: Math.min(Math.max(v.duration_minutes / 2, 40), 200),
                        }}>
                        <Clock size={10} className="text-visit shrink-0" />
                        <span className="text-xs font-semibold text-visit-strong whitespace-nowrap">
                          {formatDuration(v.duration_minutes)}
                        </span>
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-xs text-text-muted">
                        {formatTime(v.start, timezone)} - {formatTime(v.end, timezone)}
                      </span>
                    </div>
                    {(fromYesterday || overnight) && (
                      <div className="mt-1 text-xs text-accent-strong">
                        {fromYesterday && <span>Started yesterday</span>}
                        {fromYesterday && overnight ? ' · ' : null}
                        {overnight && (
                          <span>Continues past midnight (left {formatTime(v.end, timezone)})</span>
                        )}
                      </div>
                    )}
                    {v.note && <p className="mt-1 text-xs text-text whitespace-pre-line">{v.note}</p>}
                    {(v.arrived_by || v.departed_by) && (
                      <div className="mt-1 text-xs text-text-muted">
                        {v.arrived_by && (
                          <span>Arrived by {MODE_LABELS[v.arrived_by] || v.arrived_by}</span>
                        )}
                        {v.arrived_by && v.departed_by ? ' · ' : null}
                        {v.departed_by && (
                          <span>Left by {MODE_LABELS[v.departed_by] || v.departed_by}</span>
                        )}
                      </div>
                    )}
                  </div>
                </button>
                {editable && (
                  <TimelineItemEditor
                    kind="visit"
                    start={v.start}
                    end={v.end}
                    note={v.note}
                    nextStart={nextVisitStart.get(v.start) ?? null}
                  />
                )}
              </div>
            );
          }

          if (event.type === 'unknown') {
            const c = event.connector;
            const clickable = Boolean(onUnknownClick);
            return (
              <div key={`u-${i}`} className="relative">
                <button
                  type="button"
                  onClick={() => onUnknownClick?.(c ?? null, event.time)}
                  disabled={!clickable}
                  title={clickable ? 'Show unknown movement on the map' : 'Unknown movement'}
                  className={cn(
                    clickable ? rowBtnClass : 'flex w-full text-left',
                    active && 'bg-accent/10 ring-1 ring-accent/30',
                  )}
                >
                  <div className="w-16 shrink-0 flex flex-col items-center">
                    <div className="text-xs text-text-muted font-mono w-full text-center">
                      {formatTime(event.time, timezone)}
                    </div>
                    <div className="flex-1 flex flex-col items-center py-0.5">
                      <div className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-dashed border-text-muted/50 text-text-muted z-10">
                        <HelpCircle size={10} />
                      </div>
                      {!isLast && (
                        <div className="w-0.5 flex-1 min-h-3 border-l-2 border-dashed border-text-muted/30" />
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0 py-1.5">
                    <div className="rounded-lg border border-dashed border-border px-2.5 py-1.5">
                      <div className="text-xs font-semibold text-text-muted">Unknown movement</div>
                      <div className="mt-0.5 text-xs text-text-muted">
                        {formatDuration(event.gapMinutes)}
                        {c && c.distance_meters > 0 ? ` · ${formatDistance(c.distance_meters, unit)}` : ''}
                      </div>
                      <div className="mt-1 text-xs leading-snug text-text-muted">
                        {UNKNOWN_MOVEMENT_HINT}
                      </div>
                    </div>
                  </div>
                </button>
              </div>
            );
          }

          const a = event.data;
          // Same colour and number as the line on the map.
          const color = journeyColor(a, event.journeyIndex, totalJourneys, coloring, sourceColors);
          const mainRoads = a.steps?.filter((s) => s.name && s.distance_meters > 100).slice(0, 3).map((s) => s.name).filter(Boolean);

          return (
            <div key={`a-${i}`} className="relative">
              {/* The row takes mouse clicks anywhere; the journey name inside is the real button
                  for keyboards and screen readers, because the row holds other buttons too. */}
              {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
              <div
                onClick={() => onActivityClick?.(a)}
                className={cn(
                  onActivityClick ? rowBtnClass : 'flex w-full text-left',
                  active && 'bg-accent/10 ring-1 ring-accent/30',
                )}
              >
                <div className="w-16 shrink-0 flex flex-col items-center">
                  <div className="text-xs font-mono w-full text-center" style={{ color }}>
                    {formatTime(a.start, timezone)}
                  </div>
                  <div className="flex-1 flex flex-col items-center py-0.5">
                    <div className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 z-10"
                      style={{ backgroundColor: tint(color, 15), border: `2px solid ${tint(color, 40)}` }}>
                      <span style={{ color }}>{MODE_ICONS[a.mode] || <CircleDot size={10} />}</span>
                    </div>
                    <div className="w-0.5 flex-1 min-h-3" style={{ backgroundColor: tint(color, 33) }} />
                    <ArrowDown size={10} style={{ color: tint(color, 47) }} className="shrink-0 -mt-1" />
                  </div>
                </div>

                <div className="flex-1 min-w-0 py-1.5">
                  <div className="rounded-lg px-2.5 py-1.5" style={{ backgroundColor: tint(color, 3), borderLeft: `3px solid ${tint(color, 33)}` }}>
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-xs font-bold text-on-accent"
                        style={{ backgroundColor: color }}
                        title={`Journey ${event.journeyIndex + 1}, numbered the same on the map`}
                      >
                        {event.journeyIndex + 1}
                      </span>
                      <button
                        type="button"
                        // The click reaches the row, which shows the journey.
                        disabled={!onActivityClick}
                        title={onActivityClick ? 'Show this journey on the map' : 'Journey details'}
                        className="rounded text-left text-sm font-semibold outline-none ring-accent focus-visible:ring-2"
                        style={{ color }}
                      >
                        {a.from_place && a.to_place
                          ? `${a.from_place} → ${a.to_place}`
                          : MODE_LABELS[a.mode] || a.mode}
                      </button>
                    </div>
                    <div className="flex items-center gap-1 mt-0.5">
                      <span className="text-xs px-1 rounded font-mono"
                        style={{ backgroundColor: tint(color, 13), color }}
                        title={a.mode_corrected ? `You corrected this from ${MODE_LABELS[a.google_mode ?? ''] || a.google_mode}` : undefined}>
                        {MODE_LABELS[a.mode] || a.mode}
                        {a.mode_corrected ? ' (yours)' : ''}
                      </span>
                      <span className="text-xs text-text-muted">
                        {formatDistance(a.distance_meters, unit)} · {formatDuration(a.duration_minutes)}
                      </span>
                      {a.route_source && (
                        <span
                          className="text-xs text-text-muted"
                          title={
                            a.route_source.startsWith('gps')
                              ? `Route drawn from ${a.gps_points ?? 0} recorded GPS points`
                              : 'No GPS points recorded: route is estimated'
                          }
                        >
                          · {a.route_source.startsWith('gps') ? 'GPS' : 'estimated'}
                        </span>
                      )}
                      {a.accuracy && !allLow && (
                        <span
                          className={cn(
                            'ml-auto rounded px-1 text-xs font-medium capitalize',
                            a.accuracy.score === 'high' && 'bg-walk/15 text-walk-strong',
                            a.accuracy.score === 'medium' && 'bg-bus/15 text-bus-strong',
                            a.accuracy.score === 'low' && 'bg-text-muted/15 text-text-muted',
                          )}
                          title={accuracyTitle(a.accuracy, unit)}
                        >
                          {a.accuracy.score}
                        </span>
                      )}
                    </div>
                    {a.via_places && a.via_places.length > 0 && (
                      <div className="mt-0.5 truncate text-xs text-text-muted" title="Towns and areas your GPS trace passed through">
                        through {a.via_places.join(' → ')}
                      </div>
                    )}
                    {mainRoads && mainRoads.length > 0 && (
                      <div className="text-xs text-text-muted mt-0.5 truncate">
                        via {mainRoads.join(' → ')}
                      </div>
                    )}
                    <ModeDetectionChip activity={a} editable={editable} />
                    {a.note && <p className="mt-1 text-xs text-text whitespace-pre-line">{a.note}</p>}
                    <ActivitySteps activity={a} unit={unit} />
                  </div>
                </div>
              </div>
              {editable && (
                <TimelineItemEditor
                  kind="activity"
                  start={a.start}
                  note={a.note}
                  mode={a.mode}
                  googleMode={a.mode_corrected || a.mode_detected ? a.google_mode : null}
                  detected={a.mode_detected}
                />
              )}
            </div>
          );
        })}

        {/* End marker */}
        <div className="flex">
          <div className="w-16 flex justify-center">
            <div className="w-3 h-3 rounded-full bg-text-muted/30 border-2 border-text-muted/20" />
          </div>
          <div className="text-xs text-text-muted pt-0.5">End of day</div>
        </div>
      </div>
    </div>
  );
}
