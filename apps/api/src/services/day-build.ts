import { createDb, type ActivityRow, type TenantId, type TimelineOverrideRow, type VisitRow, haversineM, journeyAccuracy, journeyTrace, landmarkForPlaceId, makeRailArc, snapGeometry, traceDeviation } from "@locations/db";
import { cleanGoogleName } from "../place-name";
import type { LatLon, LiveLookupBudget } from "./core";
import { DAY_ROUTE_CONCURRENCY, MAX_LIVE_PLACE_LOOKUPS, MAX_LIVE_VIA_LOOKUPS, placesAlongTrace, type DayProgressEvent, type DayRows } from "./day";
import { activityToApi, mapLimit, neighbourVisitIndex, resolveCoords, stayPosition, visitToApi } from "./geo";
import { MAX_LIVE_ROUTE_CALLS, SNAP_MAX_M, connectorMode, fetchRoute, fetchRouteThrough, journeyAnchor, predictViaPoints, routeActivity } from "./routing";

type DayEvent =
  | {
      time: string;
      end_time: string;
      type: "visit";
      lat: number;
      lon: number;
      data: VisitRow;
    }
  | {
      time: string;
      end_time: string;
      type: "activity";
      start_lat: number;
      start_lon: number;
      end_lat: number;
      end_lon: number;
      data: ActivityRow;
    };

type ActivityEvent = Extract<DayEvent, { type: "activity" }>;
type VisitEvent = Extract<DayEvent, { type: "visit" }>;

type ConnectorCandidate = {
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  gapM: number;
  from_time: string;
  to_time: string;
  from_label: string;
  to_label: string;
};

type Progress = { done: number; total: number };

type DayBuildContext = {
  db: ReturnType<typeof createDb>;
  tenant: TenantId;
  opts?: { compare?: boolean; signal?: AbortSignal };
  report: (event: DayProgressEvent) => Promise<void>;
  overrides: Map<string, TimelineOverrideRow>;
  originalModes: Map<string, string>;
  userPlaceLabels: Map<string, string>;
  events: DayEvent[];
  routeBudget: LiveLookupBudget;
  viaBudget: LiveLookupBudget;
  snappedStart: Set<ActivityRow>;
  snappedEnd: Set<ActivityRow>;
  drawnEnds: Map<ActivityRow, { start: LatLon; end: LatLon }>;
  journeyEnds: Map<Record<string, unknown>, { from: number | null; to: number | null }>;
};

type PlaceInfo = { name: string; address: string; data: Record<string, unknown>; short?: string };

const adjacentStop = (neighbour: DayEvent | undefined): LatLon | null =>
  neighbour?.type === "visit" ? [neighbour.lat, neighbour.lon] : null;

const snapTo = (stop: LatLon | null, at: LatLon): LatLon | null =>
  stop && haversineM(stop[0], stop[1], at[0], at[1]) <= SNAP_MAX_M ? stop : null;

/** Build the visit and journey events in chronological order. */
function buildDayEvents(dayVisits: VisitRow[], dayActivities: ActivityRow[]): DayEvent[] {
  const events: DayEvent[] = [];
  for (const v of dayVisits) {
    const [lat, lon] = stayPosition(v);
    events.push({ time: v.start, end_time: v.end, type: "visit", lat, lon, data: v });
  }
  for (const a of dayActivities) {
    events.push({
      time: a.start,
      end_time: a.end,
      type: "activity",
      start_lat: a.startLat,
      start_lon: a.startLon,
      end_lat: a.endLat,
      end_lon: a.endLon,
      data: a,
    });
  }
  events.sort((a, b) => a.time.localeCompare(b.time));
  return events;
}

async function reportActivityProgress(ctx: DayBuildContext, progress: Progress, a: ActivityRow): Promise<void> {
  progress.done += 1;
  const pct = progress.total === 0 ? 50 : 8 + Math.round((progress.done / progress.total) * 42);
  await ctx.report({
    stage: "Routing journeys",
    detail: `${a.mode}${a.path?.length ? " via GPS" : ""} (${progress.done}/${progress.total})`,
    percent: pct,
    done: progress.done,
    total: progress.total,
  });
}

/** Note, corrected mode and GPS-detection fields for one journey record. */
function applyJourneyModeFields(
  d: Record<string, unknown>,
  a: ActivityRow,
  overrides: Map<string, TimelineOverrideRow>,
  originalModes: Map<string, string>,
): void {
  d.note = overrides.get(`activity|${a.start}`)?.note ?? null;
  // Google's label: kept on the row once detection or a correction changed its mode.
  const googleMode = a.googleMode ?? originalModes.get(a.start);
  const userMode = overrides.get(`activity|${a.start}`)?.mode;
  d.mode_corrected = Boolean(userMode && googleMode && googleMode !== a.mode);
  if (d.mode_corrected) d.google_mode = googleMode;
  // Changed from Google's label by GPS detection (not by the user): badge plus undo.
  else if (!userMode && a.googleMode && a.googleMode !== a.mode) {
    d.mode_detected = true;
    d.google_mode = a.googleMode;
  }
  if (a.modeDetail) d.mode_by = a.modeDetail.by;
  // "Might be a train": a medium-confidence detection the user can accept.
  if (a.modeDetail?.confidence === "medium" && a.modeDetail.mode !== a.mode && !d.mode_corrected) {
    d.mode_hint = a.modeDetail.mode;
  }
}

function applyRouteFields(
  d: Record<string, unknown>,
  a: ActivityRow,
  route: Awaited<ReturnType<typeof routeActivity>>,
  snapStartLat: number,
  snapStartLon: number,
  snapEndLat: number,
  snapEndLon: number,
): void {
  d.route_geometry =
    route.source === "rail-arc"
      ? makeRailArc(snapStartLat, snapStartLon, snapEndLat, snapEndLon)
      : snapGeometry(route.geometry, snapStartLat, snapStartLon, snapEndLat, snapEndLon);
  d.steps = route.steps;
  d.has_osrm_route = route.steps.length > 0;
  d.is_rail = a.mode === "train" || a.mode === "subway";
  d.route_source = route.source;
  d.gps_points = route.gpsPoints;
  // Raw fixes as recorded ([lat, lon, unixSeconds]) for the Points view: no joining,
  // snapping or endpoints, so sparse journeys look sparse.
  d.gps_fixes = (a.path ?? []).map(([lat, lon, s]) => [lat, lon, s]);
}

async function applyCompareFields(
  ctx: DayBuildContext,
  d: Record<string, unknown>,
  a: ActivityRow,
  snapStartLat: number,
  snapStartLon: number,
  snapEndLat: number,
  snapEndLon: number,
  recorded: ReturnType<typeof journeyTrace>,
): Promise<void> {
  const rail = a.mode === "train" || a.mode === "subway";
  const snapStart: LatLon = [snapStartLat, snapStartLon];
  const snapEnd: LatLon = [snapEndLat, snapEndLon];
  let predicted: [number, number][];
  if (rail && a.railGeometry && a.railGeometry.length >= 2) {
    predicted = snapGeometry(a.railGeometry, snapStartLat, snapStartLon, snapEndLat, snapEndLon);
  } else if (rail) {
    predicted = [];
  } else {
    const via = predictViaPoints(recorded, snapStart, snapEnd);
    predicted = snapGeometry(
      await fetchRouteThrough(ctx.db, via, a.mode, ctx.routeBudget),
      snapStartLat,
      snapStartLon,
      snapEndLat,
      snapEndLon,
    );
  }
  d.predicted_geometry = predicted;
  d.prediction_gap = predicted.length >= 2 && a.path?.length ? traceDeviation(a.path, predicted) : null;
}

/** Route and enrich one journey event, recording its drawn ends and placeholders. */
async function enrichDayActivity(ctx: DayBuildContext, idx: number, progress: Progress): Promise<Record<string, unknown>> {
  const ev = ctx.events[idx] as ActivityEvent;
  const a = ev.data;
  await reportActivityProgress(ctx, progress, a);

  const prevStop = adjacentStop(ctx.events[idx - 1]);
  const nextStop = adjacentStop(ctx.events[idx + 1]);
  const anchors = {
    start: journeyAnchor([a.startLat, a.startLon], prevStop, a.path?.[0]),
    end: journeyAnchor([a.endLat, a.endLon], nextStop, a.path?.at(-1)),
  };
  const route = await routeActivity(ctx.db, a, anchors, ctx.routeBudget);
  const d = activityToApi(a) as Record<string, unknown>;
  applyJourneyModeFields(d, a, ctx.overrides, ctx.originalModes);

  const snapStart = snapTo(prevStop, anchors.start);
  const snapEnd = snapTo(nextStop, anchors.end);
  if (snapStart) ctx.snappedStart.add(a);
  if (snapEnd) ctx.snappedEnd.add(a);
  const [snapStartLat, snapStartLon] = snapStart ?? anchors.start;
  const [snapEndLat, snapEndLon] = snapEnd ?? anchors.end;
  ctx.drawnEnds.set(a, { start: [snapStartLat, snapStartLon], end: [snapEndLat, snapEndLon] });

  applyRouteFields(d, a, route, snapStartLat, snapStartLon, snapEndLat, snapEndLon);

  // What the phone recorded, joined to the same stops as the drawn line.
  const recorded = journeyTrace({
    ...a,
    startLat: anchors.start[0],
    startLon: anchors.start[1],
    endLat: anchors.end[0],
    endLon: anchors.end[1],
  });
  d.recorded_geometry = recorded
    ? snapGeometry(
        recorded.map((p) => [p[0], p[1]] as [number, number]),
        snapStartLat,
        snapStartLon,
        snapEndLat,
        snapEndLon,
      )
    : null;
  d.accuracy = journeyAccuracy({
    path: a.path,
    startS: Date.parse(a.start) / 1000,
    endS: Date.parse(a.end) / 1000,
    drawnLine: d.route_geometry as [number, number][],
  });

  if (ctx.opts?.compare) {
    await applyCompareFields(ctx, d, a, snapStartLat, snapStartLon, snapEndLat, snapEndLon, recorded);
  }

  d.via_places = recorded ? await placesAlongTrace(ctx.db, recorded, ctx.viaBudget) : [];

  const fromIdx = neighbourVisitIndex(ctx.events, idx, -1);
  const toIdx = neighbourVisitIndex(ctx.events, idx, 1);
  ctx.journeyEnds.set(d, { from: fromIdx, to: toIdx });
  // Placeholders until the visits are named below.
  d.from_place = fromIdx === null ? null : (ctx.events[fromIdx].data as VisitRow).cluster;
  d.to_place = toIdx === null ? null : (ctx.events[toIdx].data as VisitRow).cluster;
  return d;
}

/** Gaps between adjacent events that are not already joined by a journey line. */
function buildConnectorCandidates(
  events: DayEvent[],
  snappedStart: Set<ActivityRow>,
  snappedEnd: Set<ActivityRow>,
  drawnEnds: Map<ActivityRow, { start: LatLon; end: LatLon }>,
): ConnectorCandidate[] {
  const connectorCandidates: ConnectorCandidate[] = [];
  for (let i = 0; i < events.length - 1; i++) {
    const prevEv = events[i];
    const nextEv = events[i + 1];
    // Already joined by the journey line itself.
    if (prevEv.type === "activity" && nextEv.type === "visit" && snappedEnd.has(prevEv.data)) continue;
    if (prevEv.type === "visit" && nextEv.type === "activity" && snappedStart.has(nextEv.data)) continue;
    // Overlapping events (Timeline nests stays inside longer ones): nothing moved in between.
    if (Date.parse(nextEv.time) < Date.parse(prevEv.end_time) - 60_000) continue;
    const [fromLat, fromLon] =
      prevEv.type === "visit"
        ? [prevEv.lat, prevEv.lon]
        : (drawnEnds.get(prevEv.data)?.end ?? [prevEv.end_lat, prevEv.end_lon]);
    const [toLat, toLon] =
      nextEv.type === "visit"
        ? [nextEv.lat, nextEv.lon]
        : (drawnEnds.get(nextEv.data)?.start ?? [nextEv.start_lat, nextEv.start_lon]);
    const gapM = haversineM(fromLat, fromLon, toLat, toLon);
    if (gapM < 15) continue;
    connectorCandidates.push({
      fromLat,
      fromLon,
      toLat,
      toLon,
      gapM,
      from_time: prevEv.end_time,
      to_time: nextEv.time,
      from_label: prevEv.type === "visit" ? prevEv.data.cluster : `${prevEv.data.mode} journey`,
      to_label: nextEv.type === "visit" ? nextEv.data.cluster : `${nextEv.data.mode} journey`,
    });
  }
  return connectorCandidates;
}

async function resolveConnector(
  ctx: DayBuildContext,
  c: ConnectorCandidate,
  progress: Progress,
): Promise<Record<string, unknown>> {
  progress.done += 1;
  const pct = progress.total === 0 ? 75 : 50 + Math.round((progress.done / progress.total) * 25);
  await ctx.report({
    stage: "Connecting places",
    detail: `${Math.round(c.gapM)}m gap (${progress.done}/${progress.total})`,
    percent: pct,
    done: progress.done,
    total: progress.total,
  });

  if (c.gapM < 300) {
    return {
      from_time: c.from_time,
      to_time: c.to_time,
      from_lat: c.fromLat,
      from_lon: c.fromLon,
      to_lat: c.toLat,
      to_lon: c.toLon,
      route_geometry: [
        [c.fromLat, c.fromLon],
        [c.toLat, c.toLon],
      ],
      steps: [],
      distance_meters: Math.round(c.gapM * 10) / 10,
      is_routed: false,
      from_label: c.from_label,
      to_label: c.to_label,
    };
  }
  const connectorData = await fetchRoute(
    ctx.db,
    c.fromLat,
    c.fromLon,
    c.toLat,
    c.toLon,
    connectorMode(c.gapM, c.from_time, c.to_time),
    ctx.routeBudget,
  );
  return {
    from_time: c.from_time,
    to_time: c.to_time,
    from_lat: c.fromLat,
    from_lon: c.fromLon,
    to_lat: c.toLat,
    to_lon: c.toLon,
    route_geometry: connectorData.geometry,
    steps: connectorData.steps,
    distance_meters: connectorData.steps.length
      ? connectorData.steps.reduce((s, st) => s + st.distance_meters, 0)
      : Math.round(c.gapM * 10) / 10,
    is_routed: true,
    from_label: c.from_label,
    to_label: c.to_label,
  };
}

function collectUniqueCoords(visitEvents: VisitEvent[]): Map<string, VisitRow> {
  // First visit at each rounded coordinate (its place id picks the demo landmark).
  const uniqueCoords = new Map<string, VisitRow>();
  for (const ev of visitEvents) {
    const key = `${Math.round(ev.data.lat * 1e5) / 1e5},${Math.round(ev.data.lon * 1e5) / 1e5}`;
    if (!uniqueCoords.has(key)) uniqueCoords.set(key, ev.data);
  }
  return uniqueCoords;
}

async function resolveDayPlaceName(
  ctx: DayBuildContext,
  key: string,
  visit: VisitRow,
  placeNames: Map<string, PlaceInfo>,
  progress: Progress,
  placeBudget: LiveLookupBudget,
): Promise<void> {
  progress.done += 1;
  await ctx.report({
    stage: "Resolving place names",
    detail: `Lookup ${progress.done}/${progress.total}`,
    percent: progress.total === 0 ? 95 : 76 + Math.round((progress.done / progress.total) * 19),
    done: progress.done,
    total: progress.total,
  });

  const landmark = ctx.tenant === "demo" ? landmarkForPlaceId(visit.placeId) : null;
  if (landmark) {
    placeNames.set(key, {
      name: landmark.name,
      address: landmark.address,
      short: landmark.short_address,
      data: {
        address: {
          road: landmark.short_address,
          city: landmark.address.split(",").at(-1)?.trim() || "",
        },
      },
    });
  } else {
    placeNames.set(key, await resolveCoords(ctx.db, visit.lat, visit.lon, placeBudget));
  }
}

function shortPlaceAddress(placeInfo: PlaceInfo): string {
  if (placeInfo.short) return placeInfo.short;
  const addr = (placeInfo.data.address as Record<string, string>) ?? {};
  const parts: string[] = [];
  if (addr.road && addr.road !== placeInfo.name) parts.push(addr.road);
  const suburb = addr.suburb || addr.neighbourhood || addr.quarter || "";
  if (suburb) parts.push(suburb);
  const city = addr.city || addr.town || addr.village || "";
  if (city) parts.push(city);
  return parts.join(", ");
}

/** Build the visit API records, with notes, arrival/departure modes and place names. */
function assembleVisits(
  ctx: DayBuildContext,
  visitEvents: VisitEvent[],
  placeNames: Map<string, PlaceInfo>,
): { enrichedVisits: Record<string, unknown>[]; visitNameByEvent: Map<number, string> } {
  const enrichedVisits: Record<string, unknown>[] = [];
  const visitNameByEvent = new Map<number, string>();
  let stopNumber = 0;
  for (let idx = 0; idx < ctx.events.length; idx++) {
    const ev = ctx.events[idx];
    if (ev.type !== "visit") continue;
    const v = ev.data;
    const vd = visitToApi(v) as Record<string, unknown>;
    vd.note = ctx.overrides.get(`visit|${v.start}`)?.note ?? null;

    let prevMode: string | null = null;
    for (let j = idx - 1; j >= 0; j--) {
      const prev = ctx.events[j];
      if (prev.type === "activity") {
        prevMode = prev.data.mode;
        break;
      }
    }
    vd.arrived_by = prevMode;

    let nextMode: string | null = null;
    for (let j = idx + 1; j < ctx.events.length; j++) {
      const next = ctx.events[j];
      if (next.type === "activity") {
        nextMode = next.data.mode;
        break;
      }
    }
    vd.departed_by = nextMode;

    stopNumber += 1;
    vd.stop_number = stopNumber;
    vd.total_stops = visitEvents.length;

    const coordKey = `${Math.round(v.lat * 1e5) / 1e5},${Math.round(v.lon * 1e5) / 1e5}`;
    const placeInfo = placeNames.get(coordKey) ?? { name: "", address: "", data: {} };
    const userLabel = v.placeKey ? ctx.userPlaceLabels.get(v.placeKey) : undefined;
    // The user's name first, then Google's own name from the export, then geocoding.
    vd.place_name = userLabel || cleanGoogleName(v.googleName) || placeInfo.name;
    vd.place_address = placeInfo.address;
    vd.place_short_address = shortPlaceAddress(placeInfo);
    if (typeof vd.place_name === "string" && vd.place_name) visitNameByEvent.set(idx, vd.place_name);
    enrichedVisits.push(vd);
  }
  return { enrichedVisits, visitNameByEvent };
}

/** Name journeys and connectors from the stays either side of them. */
function applyResolvedPlaceNames(
  ctx: DayBuildContext,
  enrichedActivities: Record<string, unknown>[],
  connectors: Record<string, unknown>[],
  placeNames: Map<string, PlaceInfo>,
  visitNameByEvent: Map<number, string>,
): void {
  const resolveName = (cluster: string | null | undefined, lat: number, lon: number) => {
    const key = `${Math.round(lat * 1e5) / 1e5},${Math.round(lon * 1e5) / 1e5}`;
    const info = placeNames.get(key);
    if (info?.name && info.name !== "Unknown") return info.name;
    return cluster ?? "";
  };

  // Name each journey after the stays either side of it, exactly as the visit cards
  // show them. Matching on cluster picked the first visit of the day in the same
  // area, so walks around town all read "first place -> first place".
  const endName = (eventIdx: number | null) => {
    if (eventIdx === null) return null;
    const visit = ctx.events[eventIdx].data as VisitRow;
    return visitNameByEvent.get(eventIdx) || resolveName(visit.cluster, visit.lat, visit.lon) || visit.cluster;
  };
  for (const a of enrichedActivities) {
    const ends = ctx.journeyEnds.get(a);
    if (!ends) continue;
    a.from_place = endName(ends.from);
    a.to_place = endName(ends.to);
  }

  for (const c of connectors) {
    const fromLabel = String(c.from_label ?? "");
    const toLabel = String(c.to_label ?? "");
    c.from_label = resolveName(fromLabel, c.from_lat as number, c.from_lon as number) || fromLabel;
    c.to_label = resolveName(toLabel, c.to_lat as number, c.to_lon as number) || toLabel;
  }
}

/** Resolve names for every unique stay coordinate, using landmarks, cache and Nominatim. */
async function resolveDayPlaceNames(
  ctx: DayBuildContext,
  uniqueCoords: Map<string, VisitRow>,
): Promise<Map<string, PlaceInfo>> {
  await ctx.report({
    stage: "Resolving place names",
    detail: `${uniqueCoords.size} locations`,
    percent: 76,
    done: 0,
    total: uniqueCoords.size,
  });

  const placeNames = new Map<string, PlaceInfo>();
  const placeProgress: Progress = { done: 0, total: uniqueCoords.size };
  const placeBudget: LiveLookupBudget = { live: MAX_LIVE_PLACE_LOOKUPS };
  // Concurrent like the journeys: cache hits overlap, and live lookups stay one per
  // NOMINATIM_SPACING_MS through the budget's reserved slots.
  await mapLimit([...uniqueCoords], DAY_ROUTE_CONCURRENCY, async ([key, visit]) =>
    resolveDayPlaceName(ctx, key, visit, placeNames, placeProgress, placeBudget),
  );
  return placeNames;
}

/**
 * Day View for already-loaded rows. The tenant transaction has already ended when
 * \`loadDayRows\` returned (it runs inside \`withTenant\`); everything here only touches the
 * shared route and place caches on the same pool.
 */
export async function buildDay(
  cacheDb: ReturnType<typeof createDb>,
  tenant: TenantId,
  date: string,
  rows: DayRows,
  onProgress?: (event: DayProgressEvent) => void | Promise<void>,
  opts?: { compare?: boolean; signal?: AbortSignal },
) {
  const db = cacheDb;
  const report = async (event: DayProgressEvent) => {
    // Stop routing and geocoding once the client has gone away.
    opts?.signal?.throwIfAborted();
    await onProgress?.(event);
  };
  const { day, visits: dayVisits, activities: dayActivities } = rows;
  const userPlaceLabels = rows.placeLabels ?? new Map<string, string>();
  const overrides = rows.overrides ?? new Map<string, TimelineOverrideRow>();
  const originalModes = rows.originalModes ?? new Map<string, string>();

  await report({
    stage: "Building timeline",
    detail: `${dayVisits.length} visits ? ${dayActivities.length} journeys`,
    percent: 8,
  });

  const events = buildDayEvents(dayVisits, dayActivities);
  const ctx: DayBuildContext = {
    db,
    tenant,
    opts,
    report,
    overrides,
    originalModes,
    userPlaceLabels,
    events,
    routeBudget: { live: MAX_LIVE_ROUTE_CALLS },
    viaBudget: { live: MAX_LIVE_VIA_LOOKUPS },
    snappedStart: new Set<ActivityRow>(),
    snappedEnd: new Set<ActivityRow>(),
    drawnEnds: new Map<ActivityRow, { start: LatLon; end: LatLon }>(),
    journeyEnds: new Map<Record<string, unknown>, { from: number | null; to: number | null }>(),
  };

  // Journeys route concurrently (bounded): each is cache reads plus maybe OSRM and
  // Nominatim, and done one by one a busy day paid every round trip in sequence.
  // Budgets reserve synchronously, so the live-call caps still hold.
  const activityIdxs = events.flatMap((ev, idx) => (ev.type === "activity" ? [idx] : []));
  const activityProgress: Progress = { done: 0, total: dayActivities.length };
  const enrichedActivities = await mapLimit(activityIdxs, DAY_ROUTE_CONCURRENCY, async (idx) =>
    enrichDayActivity(ctx, idx, activityProgress),
  );

  const connectorCandidates = buildConnectorCandidates(
    events,
    ctx.snappedStart,
    ctx.snappedEnd,
    ctx.drawnEnds,
  );
  const connectorProgress: Progress = { done: 0, total: connectorCandidates.length };
  const connectors = await mapLimit(connectorCandidates, DAY_ROUTE_CONCURRENCY, async (c) =>
    resolveConnector(ctx, c, connectorProgress),
  );

  const visitEvents = events.filter((e): e is VisitEvent => e.type === "visit");
  const placeNames = await resolveDayPlaceNames(ctx, collectUniqueCoords(visitEvents));

  await report({ stage: "Assembling day view", percent: 97 });

  const { enrichedVisits, visitNameByEvent } = assembleVisits(ctx, visitEvents, placeNames);
  applyResolvedPlaceNames(ctx, enrichedActivities, connectors, placeNames, visitNameByEvent);

  await report({ stage: "Ready", percent: 100 });

  return {
    date,
    visits: enrichedVisits,
    activities: enrichedActivities,
    connectors,
    total_distance_miles: day.totalDistanceMiles,
    modes: day.modes,
    clusters: day.clusters,
  };
}
