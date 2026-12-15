import type { Activity, Connector, Visit } from '../../types';

type CoreEvent =
  | { type: 'visit'; data: Visit; time: string; endTime: string }
  | { type: 'activity'; data: Activity; time: string; endTime: string; journeyIndex: number };

export type TimelineEvent =
  | CoreEvent
  | {
      type: 'unknown';
      time: string;
      endTime: string;
      gapMinutes: number;
      connector?: Connector;
    };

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

/** The day in order: stays, journeys, and the gaps between them. The timeline and the table share it. */
export function buildTimelineEvents(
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
