import {
  forwardRef,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';
import { maplibregl } from '../../lib/map/maplibre';
import type { Marker, Map as MLMap, PositionAnchor, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { HeatmapPoint } from '../../types';
import { withLineVariant } from '../../lib/map/lineVariant';
import { formatDistance } from '../../utils/format';
import { useTheme } from '../../lib/theme';
import { useQueryClient } from '@tanstack/react-query';
import { usePublicConfig } from '../../hooks/useApi';
import { useUnits } from '../../lib/units';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useAreaStats } from '../../hooks/useAreaStats';
import { useSession } from '../../lib/auth';
import { CARTO_DARK, CARTO_LIGHT, expandRasterTiles, rasterStyle, resolveRasterTemplate } from '../../lib/map/mapStyle';
import { busiestBounds, extendBounds } from '../../lib/map/mapGeometry';
import { useJourneyColoring } from '../../lib/map/journeyColors';
import { paintMapColors } from '../../lib/map/mapMarkers';
import { pathLengthMeters } from '../../lib/map/mapMeasure';
import MapChrome from './MapChrome';
import DayModeLegend from './DayModeLegend';
import type { FC, MapHandle, MapProps } from './map/mapTypes';
import {
  NO_ACTIVITIES,
  NO_AREA_MARKERS,
  NO_CONNECTORS,
  NO_CORRIDORS,
  NO_HOTSPOT_LABELS,
  NO_MODES,
  NO_PHOTOS,
  NO_PINS,
  NO_ROUTE_LINES,
  NO_VISITS,
  routeLineCornersFor,
  useLatest,
} from './map/mapShared';
import { useMapPreferences } from './map/useMapPreferences';
import { useMapMeasure } from './map/useMapMeasure';
import { useMapBookmarks } from './map/useMapBookmarks';
import { useMapBaseLayers } from './map/useMapBaseLayers';
import { useMapJourneyLayers } from './map/useMapJourneyLayers';
import { useMapBindClicks } from './map/useMapBindClicks';
import { useMapLifecycle } from './map/useMapLifecycle';
import { useMapAreaState } from './map/useMapAreaState';
import MapBookmarkDialog from './map/MapBookmarkDialog';
import MapDayLegend from './map/MapDayLegend';

export type { HeatmapLayerSpec, MapHandle } from './map/mapTypes';

function htmlMarker(html: string, anchor: PositionAnchor = 'center'): Marker {
  const el = document.createElement('div');
  el.innerHTML = html;
  paintMapColors(el);
  el.style.pointerEvents = 'none';
  return new maplibregl.Marker({ element: el, anchor, pitchAlignment: 'map', rotationAlignment: 'map' });
}
const MapView = forwardRef<MapHandle, MapProps>(function MapView(
  {
    visits = NO_VISITS,
    activities: rawActivities = NO_ACTIVITIES,
    connectors = NO_CONNECTORS,
    heatmapPoints,
    heatmapLayers,
    sourceColors,
    hotspotLabels = NO_HOTSPOT_LABELS,
    areaMarkers = NO_AREA_MARKERS,
    corridorLines = NO_CORRIDORS,
    homeWorkPins = NO_PINS,
    photoPins = NO_PHOTOS,
    compact = false,
    hideMiniMap = false,
    visitedLayer = false,
    center = [20, 0],
    zoom = 2,
    focusTarget = null,
    sizeSignal = 0,
    playhead = null,
    followPlayhead = false,
    dayDate,
    lineVariant = 'best',
    routeLines = NO_ROUTE_LINES,
    hiddenModes = NO_MODES,
    onHotspotSelect,
    selectedHotspot = null,
    focusedJourney = null,
    onFocusJourney,
    areaSelection = null,
    areaMode = null,
    onAreaSelectionChange,
    onAreaModeChange,
  },
  ref,
) {
  const pointsMode = lineVariant === 'points';
  const activities = useMemo(
    () => (lineVariant === 'best' ? rawActivities : rawActivities.map((a) => withLineVariant(a, lineVariant))),
    [rawActivities, lineVariant],
  );
  const onHotspotSelectRef = useLatest(onHotspotSelect);
  const hitPointsRef = useLatest<HeatmapPoint[]>(heatmapPoints ?? heatmapLayers?.flatMap((l) => l.points) ?? []);
  // Fit to the busiest region (1-degree cell with most points and its neighbours):
  // trips abroad and flights stay drawn without shrinking everyday journeys to a dot.
  const routeLineCorners = useMemo((): [number, number][] => routeLineCornersFor(routeLines), [routeLines]);
  const hostRef = useRef<HTMLDivElement>(null);
  const miniRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const playheadMarkerRef = useRef<Marker | null>(null);
  const spiderMarkersRef = useRef<Marker[]>([]);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const visitPopupById = useRef(new Map<string, string>());
  const overlayReady = useRef(false);
  const { theme, mood } = useTheme();
  const { unit, timezone, mapBookmarks, mapTileDarkUrl, mapTileLightUrl } = useUnits();
  const queryClient = useQueryClient();
  const { isDesktop } = useBreakpoint();
  const { data: session } = useSession();
  const isDemo = (session?.user as { role?: string } | undefined)?.role === 'demo';
  const { data: mapConfig } = usePublicConfig();
  const {
    basemap,
    setBasemap,
    buildings3d,
    setBuildings3d,
    heatmapOn,
    setHeatmapOn,
    visitedOn,
    setVisitedOn,
    opacityPct,
    setOpacityPct,
    intensityPct,
    setIntensityPct,
  } = useMapPreferences();
  const { measuring, measurePts, setMeasurePts, setMeasuring, toggleMeasure } = useMapMeasure();
  const {
    bookmarkOpen,
    setBookmarkOpen,
    bookmarkName,
    setBookmarkName,
    openSaveView,
    saveView,
    deleteBookmark,
    goBookmark,
  } = useMapBookmarks({ mapRef, mapBookmarks, isDemo, queryClient });
  const showVisited = visitedLayer && visitedOn;
  const { stats: areaStats, regions: areaRegions } = useAreaStats(showVisited);
  /** Visited UK councils, and visited countries other than the UK (its councils show it in detail). */
  const visitedShapes = useMemo((): FC => {
    if (!showVisited || !areaStats || !areaRegions) return { type: 'FeatureCollection', features: [] };
    // 1 = been there, 0 = only passed through (drawn lighter).
    const level = new Map<string, number>();
    for (const c of areaStats.passed.countries) level.set(c.code, 0);
    for (const c of areaStats.passed.councils) level.set(c.code, 0);
    for (const c of areaStats.countries) level.set(c.code, 1);
    for (const c of areaStats.councils) level.set(c.code, 1);
    const shapes = [
      ...areaRegions.countries.filter((r) => r.code !== 'GBR' && level.has(r.code)),
      ...areaRegions.councils.filter((r) => level.has(r.code)),
    ];
    return {
      type: 'FeatureCollection',
      features: shapes.map((r) => ({
        type: 'Feature' as const,
        properties: { name: r.name, been: level.get(r.code) ?? 0 },
        geometry: { type: 'MultiPolygon' as const, coordinates: r.polygons },
      })),
    };
  }, [showVisited, areaStats, areaRegions]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(zoom);
  const measureRef = useLatest(measuring);
  const areaRefs = useMapAreaState({ areaSelection, areaMode, onAreaSelectionChange, onAreaModeChange });
  const [coloring, setColoring] = useJourneyColoring();
  // Hidden modes belong to one day: keyed by date so a new day starts clean.
  const [hiddenDay, setHiddenDay] = useState<{ day?: string; modes: string[] }>({ modes: [] });
  const hiddenDayModes = useMemo(() => (hiddenDay.day === dayDate ? hiddenDay.modes : []), [hiddenDay, dayDate]);
  const focusedStart = focusedJourney ?? null;
  const focusJourney = useCallback((start: string | null) => onFocusJourney?.(start), [onFocusJourney]);
  const focusJourneyRef = useLatest(focusJourney);
  const isNarrow = !isDesktop;
  const darkUrl = mapTileDarkUrl || mapConfig?.mapTileDark || CARTO_DARK;
  const lightUrl = mapTileLightUrl || mapConfig?.mapTileLight || CARTO_LIGHT;
  const mapAttr = mapConfig?.mapAttr || '&copy; OSM &copy; CARTO';
  const styleDark = mapConfig?.mapStyleDark || null;
  const styleLight = mapConfig?.mapStyleLight || null;
  // Raster tiles a user saved in Settings beat the (default) vector style.
  const userTiles = theme === 'dark' ? mapTileDarkUrl : mapTileLightUrl;
  const vectorUrl =
    basemap === 'auto' && !userTiles ? (theme === 'dark' ? styleDark : styleLight) : null;
  const hasVectorStyle = Boolean(vectorUrl);
  const styleSpec = useMemo((): string | StyleSpecification => {
    if (vectorUrl) return vectorUrl;
    const raster = resolveRasterTemplate(basemap, theme, darkUrl, lightUrl);
    const attr = raster.attr || mapAttr;
    return rasterStyle(expandRasterTiles(raster.tiles), attr);
  }, [vectorUrl, basemap, theme, darkUrl, lightUrl, mapAttr]);
  const styleKey = useMemo(
    () => (typeof styleSpec === 'string' ? styleSpec : JSON.stringify(styleSpec)),
    [styleSpec],
  );
  const sortedActivities = useMemo(
    () => [...activities].sort((a, b) => a.start.localeCompare(b.start)),
    [activities],
  );
  const totalJourneys = sortedActivities.length;
  const hasHeatmap = Boolean(
    (heatmapLayers && heatmapLayers.some((l) => l.points.length)) ||
      (heatmapPoints && heatmapPoints.length > 0),
  );
  // Every drawn coordinate, rebuilt only when the data changes (not on each render).
  const allCoords = useMemo((): [number, number][] => {
    const coords: [number, number][] = [];
    visits.forEach((v) => coords.push([v.lat, v.lon]));
    activities.forEach((a) => {
      if (a.route_geometry) a.route_geometry.forEach((c) => coords.push([c[0], c[1]]));
      else {
        coords.push([a.start_lat, a.start_lon]);
        coords.push([a.end_lat, a.end_lon]);
      }
    });
    connectors.forEach((c) => {
      if (c.route_geometry) c.route_geometry.forEach((p) => coords.push([p[0], p[1]]));
    });
    heatmapPoints?.forEach((p) => coords.push([p.lat, p.lon]));
    heatmapLayers?.forEach((layer) => layer.points.forEach((p) => coords.push([p.lat, p.lon])));
    areaMarkers.forEach((p) => coords.push([p.lat, p.lon]));
    corridorLines.forEach((c) => {
      coords.push(c.from);
      coords.push(c.to);
    });
    homeWorkPins.forEach((p) => coords.push([p.lat, p.lon]));
    routeLineCorners.forEach((c) => coords.push(c));
    return coords;
  }, [visits, activities, connectors, heatmapPoints, heatmapLayers, areaMarkers, corridorLines, homeWorkPins, routeLineCorners]);
  const showPopup = useCallback((lngLat: [number, number], html: string) => {
    const map = mapRef.current;
    if (!map) return;
    popupRef.current?.remove();
    popupRef.current = new maplibregl.Popup({ closeButton: true, maxWidth: '320px', className: 'loc-popup' })
      .setLngLat(lngLat)
      .setHTML(html)
      .addTo(map);
    paintMapColors(popupRef.current.getElement());
  }, []);
  const apply3d = useCallback((map: MLMap, on: boolean) => {
    const style = map.getStyle();
    for (const layer of style.layers ?? []) {
      if (layer.type === 'fill-extrusion') {
        map.setLayoutProperty(layer.id, 'visibility', on ? 'visible' : 'none');
      }
    }
    const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.easeTo({ pitch: on ? 45 : 0, duration: reduce ? 0 : 400 });
  }, []);
  // Slider values are read at layer creation; later changes only set paint properties.
  const intensityRef = useLatest(intensityPct);
  const opacityRef = useLatest(opacityPct);
  /** Which zoom-gated marker sets apply; markers rebuild only when this changes. */
  const markerZoomBandRef = useRef(-1);
  const { syncVisited, syncHeat, syncAreas, syncHotspotHit, syncVisits, syncMeasure, syncArea } = useMapBaseLayers({
    visitedShapes,
    theme,
    mood,
    heatmapOn,
    heatmapLayers,
    heatmapPoints,
    intensityRef,
    opacityRef,
    areaMarkers,
    corridorLines,
    connectors,
    unit,
    timezone,
    selectedHotspot,
    onHotspotSelectRef,
    hitPointsRef,
    measurePts,
    visits,
    dayDate,
    visitPopupById,
    areaSelection,
  });
  const { syncActivities, syncPeriod, syncMarkers } = useMapJourneyLayers({
    pointsMode,
    lineVariant,
    sortedActivities,
    totalJourneys,
    coloring,
    sourceColors,
    focusedStart,
    hiddenDayModes,
    routeLines,
    hiddenModes,
    unit,
    timezone,
    theme,
    mood,
    homeWorkPins,
    photoPins,
    hotspotLabels,
    visits,
    compact,
    htmlMarker,
    showPopup,
    focusJourneyRef,
    markersRef,
    markerZoomBandRef,
  });
  // Every group at once, in layer order: on load and after a style change, when the
  // layers have to be (re)created. Later data changes re-run only their own group.
  const syncOverlays = useCallback(
    (map: MLMap) => {
      syncVisited(map);
      syncHeat(map);
      syncAreas(map);
      syncActivities(map);
      syncPeriod(map);
      syncHotspotHit(map);
      syncVisits(map);
      syncMeasure(map);
      syncArea(map);
      syncMarkers(map);
      overlayReady.current = true;
    },
    [syncVisited, syncHeat, syncAreas, syncActivities, syncPeriod, syncHotspotHit, syncVisits, syncMeasure, syncArea, syncMarkers],
  );
  // A heatmap opens on its busiest area; everything else fits every point.
  const dataBounds = useMemo(
    () => (hasHeatmap ? busiestBounds(allCoords) : extendBounds(allCoords)),
    [allCoords, hasHeatmap],
  );
  const boundsKey = dataBounds
    ? `${allCoords.length}|${dataBounds.west},${dataBounds.south},${dataBounds.east},${dataBounds.north}`
    : '';
  const syncMarkersRef = useLatest(syncMarkers);
  const bindClicks = useMapBindClicks({
    showPopup,
    hitPointsRef,
    measureRef,
    onHotspotSelectRef,
    syncMarkersRef,
    focusJourneyRef,
    overlayReady,
    markerZoomBandRef,
    spiderMarkersRef,
    visitPopupById,
    setMeasurePts,
    setZoomLevel,
    ...areaRefs,
  });
  useMapLifecycle({
    mapRef,
    miniRef,
    hostRef,
    overlayReadyRef: overlayReady,
    playheadMarkerRef,
    markersRef,
    spiderMarkersRef,
    popupRef,
    styleSpec,
    styleKey,
    compact,
    center,
    zoom,
    followPlayhead,
    dataBounds,
    boundsKey,
    buildings3d,
    hasVectorStyle,
    apply3d,
    bindClicks,
    syncOverlays,
    syncVisited,
    syncHeat,
    syncAreas,
    syncActivities,
    syncPeriod,
    syncHotspotHit,
    syncVisits,
    syncMeasure,
    syncArea,
    syncMarkers,
    areaSelection,
    areaMode,
    ...areaRefs,
    intensityPct,
    opacityPct,
    sizeSignal,
    sheetOpen,
    focusTarget,
    playhead,
    measuring,
    setMeasuring,
    setMeasurePts,
    hideMiniMap,
    isDesktop,
    ref,
    focusJourney,
    htmlMarker,
  });
  const measureLabel =
    measurePts.length >= 2 ? formatDistance(pathLengthMeters(measurePts), unit) : '';

  const showLegend = totalJourneys > 0 && zoomLevel >= 13 && !compact;
  const dayModes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of sortedActivities) counts.set(a.mode, (counts.get(a.mode) ?? 0) + 1);
    return [...counts.entries()].sort((x, y) => y[1] - x[1]);
  }, [sortedActivities]);
  const focusedIndex = focusedStart ? sortedActivities.findIndex((a) => a.start === focusedStart) : -1;
  const toggleDayMode = (mode: string) =>
    setHiddenDay({
      day: dayDate,
      modes: hiddenDayModes.includes(mode) ? hiddenDayModes.filter((m) => m !== mode) : [...hiddenDayModes, mode],
    });

  return (
    <div className="relative h-full w-full">
      <div ref={hostRef} className="h-full w-full" />
      {!compact && (
        <MapChrome
          isNarrow={isNarrow}
          sheetOpen={sheetOpen}
          onSheetOpenChange={setSheetOpen}
          basemap={basemap}
          onBasemap={setBasemap}
          hasVectorStyle={hasVectorStyle}
          buildings3d={buildings3d}
          onBuildings3d={setBuildings3d}
          hasHeatmap={hasHeatmap}
          heatmapOn={heatmapOn}
          onHeatmapOn={setHeatmapOn}
          hasVisitedLayer={visitedLayer}
          visitedOn={visitedOn}
          onVisitedOn={setVisitedOn}
          opacityPct={opacityPct}
          onOpacityPct={setOpacityPct}
          intensityPct={intensityPct}
          onIntensityPct={setIntensityPct}
          measuring={measuring}
          measureLabel={measureLabel}
          onToggleMeasure={toggleMeasure}
          bookmarks={mapBookmarks}
          canEditBookmarks={!isDemo}
          onSaveView={openSaveView}
          onGoBookmark={goBookmark}
          onDeleteBookmark={(id) => void deleteBookmark(id)}
          showJourneyColoring={totalJourneys > 0}
          journeyColoring={coloring}
          onJourneyColoring={setColoring}
        />
      )}
      {!compact && totalJourneys > 0 && (
        <DayModeLegend
          modes={dayModes}
          hidden={hiddenDayModes}
          onToggle={toggleDayMode}
          coloring={coloring}
          focused={focusedIndex >= 0 ? { n: focusedIndex + 1, mode: sortedActivities[focusedIndex].mode } : null}
          onClearFocus={() => focusJourney(null)}
        />
      )}
      {!compact && !hideMiniMap && isDesktop && (
        <div
          ref={miniRef}
          className="pointer-events-none absolute bottom-10 left-3 z-[400] h-32 w-32 overflow-hidden rounded-lg border border-border shadow-md"
          title="Overview map"
        />
      )}
      <MapBookmarkDialog
        open={bookmarkOpen}
        onOpenChange={setBookmarkOpen}
        name={bookmarkName}
        onNameChange={setBookmarkName}
        onSave={() => void saveView()}
      />
      {showLegend && (
        <MapDayLegend
          visits={visits}
          sortedActivities={sortedActivities}
          sourceColors={sourceColors}
          unit={unit}
          coloring={coloring}
          totalJourneys={totalJourneys}
          isNarrow={isNarrow}
        />
      )}
    </div>
  );
});

export default MapView;
