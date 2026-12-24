import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { maplibregl } from '../../lib/map/maplibre';
import type { GeoJSONSource, Map as MLMap, Marker, PositionAnchor, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Visit, Activity, HeatmapPoint, Connector, MapFocusTarget, HotspotLabel, LineVariant, RouteLine } from '../../types';
import { MODE_COLORS, MODE_LABELS } from '../../types';
import { withLineVariant } from '../../lib/map/lineVariant';
import { formatTime, formatDistance, formatDuration } from '../../utils/format';
import { useTheme } from '../../lib/theme';
import { useQueryClient } from '@tanstack/react-query';
import { usePublicConfig } from '../../hooks/useApi';
import { useUnits } from '../../lib/units';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useAreaStats } from '../../hooks/useAreaStats';
import { useSession } from '../../lib/auth';
import { Dialog, DialogContent } from '../ui/dialog';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { EjectField } from '../ui/eject-field';
import {
  CARTO_DARK,
  CARTO_LIGHT,
  expandRasterTiles,
  rasterStyle,
  resolveRasterTemplate,
  type BasemapId,
} from '../../lib/map/mapStyle';
import { busiestBounds, dashClass, extendBounds, getArrowPoints, lineCoords, pointAlong, toLngLat } from '../../lib/map/mapGeometry';
import { journeyColor, resolveCssColor, useJourneyColoring } from '../../lib/map/journeyColors';
import { journeyPieces } from '../../lib/map/journeyPieces';
import {
  areaPopupHtml, arrowHtml, gpsFixPopupHtml, homeWorkPinHtml, homeWorkPopupHtml, hotspotLabelHtml, journeyBadgeHtml, journeyLabelHtml,
  paintMapColors, photoMarkerHtml, photoPopupHtml, stopLabelHtml, stopNumberHtml, type PhotoPin,
} from '../../lib/map/mapMarkers';
import { activityPopupHtml, connectorPopupHtml, routeLinePopupHtml, visitPopupHtml } from '../../lib/map/mapPopups';
import { pathLengthMeters } from '../../lib/map/mapMeasure';
import {
  areaPolygonRing,
  clampAreaRadius,
  destinationPoint,
  distanceMeters,
  type DrawnArea,
} from '../../lib/explorer/area-draw';
import { spiderfyOffsets } from '../../lib/map/mapSpiderfy';
import type { MapBookmark } from '../../lib/map/mapBookmarks';
import { MAX_MAP_BOOKMARKS } from '../../lib/map/mapBookmarks';
import { loadMapPreferences, saveMapPreferences } from '../../lib/map/mapPreferences';
import MapChrome from './MapChrome';
import DayModeLegend from './DayModeLegend';

type FC = {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id?: number | string;
    properties: Record<string, unknown>;
    geometry:
      | { type: 'Point'; coordinates: [number, number] }
      | { type: 'LineString'; coordinates: [number, number][] }
      | { type: 'Polygon'; coordinates: [number, number][][] }
      | { type: 'MultiPolygon'; coordinates: number[][][][] };
  }>;
};

/** Heatmap intensity paint value for the intensity slider (percent). */
const heatIntensity = (pct: number) => Math.max(0.35, Math.min(2, pct / 100));

/** Zoom thresholds where marker sets appear (labels 10, arrows 13, stops 14, names 16). */
const zoomBand = (z: number) => [10, 13, 14, 16].filter((t) => z >= t).length;

/** A ref holding the latest `value`, written after render (refs are not render state). */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/**
 * Draw one overlay group, and keep trying until the map can actually take it.
 * A heatmap often arrives while tiles are still loading, or while a style reload
 * has cleared the previous layer. One attempt in that gap used to be dropped, so
 * the map stayed on whatever it had drawn first until a refresh.
 */
function useOverlayGroup(
  mapRef: { current: MLMap | null },
  ready: { current: boolean },
  sync: (map: MLMap) => void,
) {
  const syncRef = useLatest(sync);
  useEffect(() => {
    let alive = true;
    const attempt = () => {
      const map = mapRef.current;
      if (!alive || !map || !ready.current || !map.isStyleLoaded()) return false;
      syncRef.current(map);
      map.triggerRepaint();
      return true;
    };
    if (attempt()) return;

    const map = mapRef.current;
    if (!map) return;
    const retry = () => {
      if (attempt()) stop();
    };
    const stop = () => {
      map.off('idle', retry);
      map.off('style.load', retry);
    };
    map.on('idle', retry);
    map.on('style.load', retry);
    return () => {
      alive = false;
      stop();
    };
  }, [mapRef, ready, sync, syncRef]);
}

// Stable defaults: a fresh `[]` per render would rebuild syncOverlays every
// render and redraw every source and marker (every frame during playback).
const NO_VISITS: Visit[] = [];
const NO_ACTIVITIES: Activity[] = [];
const NO_CONNECTORS: Connector[] = [];
const NO_HOTSPOT_LABELS: HotspotLabel[] = [];
const NO_AREA_MARKERS: { lat: number; lon: number; label: string; visits: number }[] = [];
const NO_CORRIDORS: { from: [number, number]; to: [number, number]; count: number }[] = [];
const NO_PINS: { kind: 'home' | 'work'; lat: number; lon: number; label: string }[] = [];
const NO_PHOTOS: PhotoPin[] = [];
const NO_ROUTE_LINES: RouteLine[] = [];
const NO_MODES: string[] = [];



export type HeatmapLayerSpec = {
  id: string;
  points: HeatmapPoint[];
  colorToken?: string | null;
};

const HEAT_COLORS: [number, string][] = [
  [0, 'rgba(0,0,0,0)'],
  [0.1, 'rgb(45, 74, 124)'],
  [0.28, 'rgb(76, 154, 255)'],
  [0.48, 'rgb(63, 185, 80)'],
  [0.68, 'rgb(210, 153, 34)'],
  [0.88, 'rgb(244, 112, 103)'],
  [1, 'rgb(255, 161, 152)'],
];


function cssToken(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** MapLibre paint (and `${hex}22` suffixes) need a literal colour, not `var(--token)`. */
function literalColor(value: string): string {
  return resolveCssColor(value, cssToken('--accent', 'rgb(76, 154, 255)'));
}

function heatColorStops(token?: string | null): (number | string)[] {
  if (!token) return HEAT_COLORS.flat();
  const color = cssToken(`--${token}`, cssToken('--accent', 'rgb(76, 154, 255)'));
  return [0, 'rgba(0,0,0,0)', 0.2, color, 0.55, color, 1, color];
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function htmlMarker(html: string, anchor: PositionAnchor = 'center'): Marker {
  const el = document.createElement('div');
  el.innerHTML = html;
  paintMapColors(el);
  el.style.pointerEvents = 'none';
  return new maplibregl.Marker({ element: el, anchor, pitchAlignment: 'map', rotationAlignment: 'map' });
}

export interface MapHandle {
  flyToVisit: (visit: Visit) => void;
  flyToActivity: (activity: Activity) => void;
  invalidateSize: () => void;
}

interface MapProps {
  visits?: Visit[];
  activities?: Activity[];
  connectors?: Connector[];
  heatmapPoints?: HeatmapPoint[];
  heatmapLayers?: HeatmapLayerSpec[];
  sourceColors?: Record<string, string>;
  hotspotLabels?: HotspotLabel[];
  areaMarkers?: { lat: number; lon: number; label: string; visits: number }[];
  corridorLines?: { from: [number, number]; to: [number, number]; count: number }[];
  homeWorkPins?: { kind: 'home' | 'work'; lat: number; lon: number; label: string }[];
  /** Day View: photos from the device, placed by their GPS or the timeline (never uploaded). */
  photoPins?: PhotoPin[];
  compact?: boolean;
  /** Hide the overview minimap when the page puts its own control in the bottom-left corner. */
  hideMiniMap?: boolean;
  /** Offer the "Where you've been" layer (visited countries and UK councils) in Layers. */
  visitedLayer?: boolean;
  center?: [number, number];
  zoom?: number;
  focusTarget?: MapFocusTarget | null;
  sizeSignal?: number;
  playhead?: { lat: number; lon: number } | null;
  followPlayhead?: boolean;
  dayDate?: string;
  /** Which line to draw per journey: best (GPS road route), recorded GPS, or OSRM predicted. */
  lineVariant?: LineVariant;
  /** Period view: many journeys as recorded, coloured by mode. */
  routeLines?: RouteLine[];
  hiddenModes?: string[];
  /** Hotspots: called when a hotspot cell is tapped (zoomed in). */
  onHotspotSelect?: (point: HeatmapPoint) => void;
  selectedHotspot?: { lat: number; lon: number } | null;
  /** Day View: the journey in focus (its start time); the others fade back. */
  focusedJourney?: string | null;
  onFocusJourney?: (start: string | null) => void;
  /** Browser-local drawn area for Hotspots stats. */
  areaSelection?: DrawnArea | null;
  areaMode?: 'circle' | 'polygon' | null;
  onAreaSelectionChange?: (area: DrawnArea | null) => void;
  onAreaModeChange?: (mode: 'circle' | 'polygon' | null) => void;
}

/** Null when Predicted has no line, so the map does not invent a straight one. */
function drawnPositions(a: Activity, variant: LineVariant): [number, number][] | null {
  if (a.route_geometry && a.route_geometry.length >= 2) {
    return a.route_geometry.map((c) => [c[0], c[1]]);
  }
  if (variant === 'predicted') return null;
  return [
    [a.start_lat, a.start_lon],
    [a.end_lat, a.end_lon],
  ];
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
  const routeLineCorners = useMemo((): [number, number][] => {
    const grounded = routeLines.filter((l) => l.mode !== 'flying');
    const fitLines = grounded.length ? grounded : routeLines;
    const counts = new Map<string, number>();
    const cellOf = (lat: number, lon: number) => `${Math.floor(lat)},${Math.floor(lon)}`;
    for (const l of fitLines) for (const [lat, lon] of l.coords) counts.set(cellOf(lat, lon), (counts.get(cellOf(lat, lon)) ?? 0) + 1);
    let best = '';
    let bestN = 0;
    for (const [cell, n] of counts) if (n > bestN) [best, bestN] = [cell, n];
    if (!best) return [];
    const [bl, bo] = best.split(',').map(Number);
    let s = 90;
    let w = 180;
    let n = -90;
    let e = -180;
    for (const l of fitLines) {
      for (const [lat, lon] of l.coords) {
        if (Math.abs(Math.floor(lat) - bl) > 1 || Math.abs(Math.floor(lon) - bo) > 1) continue;
        if (lat < s) s = lat;
        if (lat > n) n = lat;
        if (lon < w) w = lon;
        if (lon > e) e = lon;
      }
    }
    return [
      [s, w],
      [n, e],
    ];
  }, [routeLines]);
  const hostRef = useRef<HTMLDivElement>(null);
  const miniRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const miniMapRef = useRef<MLMap | null>(null);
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

  const initialPrefs = useMemo(() => loadMapPreferences(), []);
  const [basemap, setBasemap] = useState<BasemapId>(initialPrefs.basemap);
  const [buildings3d, setBuildings3d] = useState(initialPrefs.buildings3d);
  const [heatmapOn, setHeatmapOn] = useState(initialPrefs.heatmapOn);
  const [visitedOn, setVisitedOn] = useState(initialPrefs.visitedOn);
  const [opacityPct, setOpacityPct] = useState(initialPrefs.opacityPct);
  const [intensityPct, setIntensityPct] = useState(initialPrefs.intensityPct);

  useEffect(() => {
    saveMapPreferences({ basemap, buildings3d, heatmapOn, visitedOn, opacityPct, intensityPct });
  }, [basemap, buildings3d, heatmapOn, visitedOn, opacityPct, intensityPct]);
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
  const [measuring, setMeasuring] = useState(false);
  const [measurePts, setMeasurePts] = useState<{ lat: number; lon: number }[]>([]);
  const [bookmarkOpen, setBookmarkOpen] = useState(false);
  const [bookmarkName, setBookmarkName] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(zoom);

  const measureRef = useLatest(measuring);
  const areaModeRef = useLatest(areaMode);
  const areaSelectionRef = useLatest(areaSelection);
  const onAreaSelectionChangeRef = useLatest(onAreaSelectionChange);
  const onAreaModeChangeRef = useLatest(onAreaModeChange);
  const areaHandleMarkersRef = useRef<Marker[]>([]);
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

  const clearMarkers = (list: Marker[]) => {
    list.forEach((m) => m.remove());
    list.length = 0;
  };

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
    const reduce = reducedMotion();
    map.easeTo({ pitch: on ? 45 : 0, duration: reduce ? 0 : 400 });
  }, []);

  const upsertSource = (map: MLMap, id: string, data: FC, extra: Record<string, unknown> = {}) => {
    const existing = map.getSource(id) as GeoJSONSource | undefined;
    if (existing) {
      existing.setData(data);
      return;
    }
    map.addSource(id, { type: 'geojson', data, ...extra });
  };

  const ensureLayer = (map: MLMap, layer: { id: string } & Record<string, unknown>) => {
    if (!map.getLayer(layer.id)) map.addLayer(layer as never);
  };

  // Slider values are read at layer creation; later changes only set paint properties.
  const intensityRef = useLatest(intensityPct);
  const opacityRef = useLatest(opacityPct);
  /** Which zoom-gated marker sets apply; markers rebuild only when this changes. */
  const markerZoomBand = useRef(-1);

  /** Shaded areas you have been to, drawn under the heatmap and every line. */
  const syncVisited = useCallback(
    (map: MLMap) => {
      const accent = cssToken('--accent', 'rgb(76, 154, 255)');
      upsertSource(map, 'loc-visited', visitedShapes);
      const below = (map.getStyle().layers ?? []).find((l) => l.id.startsWith('loc-'))?.id;
      if (!map.getLayer('loc-visited-fill')) {
        map.addLayer(
          { id: 'loc-visited-fill', type: 'fill', source: 'loc-visited', paint: { 'fill-color': accent, 'fill-opacity': ['case', ['==', ['get', 'been'], 1], 0.18, 0.06] } },
          below && below !== 'loc-visited-fill' ? below : undefined,
        );
      }
      if (!map.getLayer('loc-visited-line')) {
        map.addLayer(
          {
            id: 'loc-visited-line',
            type: 'line',
            source: 'loc-visited',
            paint: { 'line-color': accent, 'line-width': 1, 'line-opacity': 0.5 },
          },
          below && !below.startsWith('loc-visited') ? below : undefined,
        );
      }
      map.setPaintProperty('loc-visited-fill', 'fill-color', accent);
      map.setPaintProperty('loc-visited-line', 'line-color', accent);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visitedShapes, theme, mood],
  );

  /** Heatmap layers (one per source when several are shown). */
  const syncHeat = useCallback(
    (map: MLMap) => {
      const heatSpecs: Array<{ id: string; points: HeatmapPoint[]; token?: string | null }> =
        heatmapOn && heatmapLayers && heatmapLayers.length > 1
          ? heatmapLayers.map((layer) => ({
              id: `loc-heat-${layer.id}`,
              points: layer.points,
              token: layer.colorToken,
            }))
          : heatmapOn && heatmapPoints
            ? [{ id: 'loc-heat', points: heatmapPoints }]
            : [];

      const nextHeatIds = new Set(heatSpecs.map((s) => s.id));
      for (const oldId of [...(map.getStyle().layers ?? [])].map((l) => l.id)) {
        // The tappable cells and the selected ring share the loc-heat prefix.
        if (oldId === 'loc-heat-hit' || oldId === 'loc-heat-selected') continue;
        if (!oldId.startsWith('loc-heat') || nextHeatIds.has(oldId)) continue;
        if (map.getLayer(oldId)) map.removeLayer(oldId);
        if (map.getSource(oldId)) map.removeSource(oldId);
      }

      for (const spec of heatSpecs) {
        // A straight scale uses the busiest cell as full heat, so a home with
        // thousands of visits hides every other place. Log leaves those places
        // visible and lets the busiest ones saturate.
        const raws = spec.points.map((p) => Math.max(0, Number(p.weight ?? p.count) || 0));
        const maxW = Math.max(Math.log1p(raws.reduce((max, value) => Math.max(max, value), 0)), 1e-6);
        const features = spec.points.map((p, i) => ({
          type: 'Feature' as const,
          properties: { weight: Math.log1p(raws[i]) },
          geometry: { type: 'Point' as const, coordinates: toLngLat(p.lat, p.lon) },
        }));
        // Rebuild the source. setData keeps the first tile upload, which is
        // often just the heaviest cells, and a later full set never appears.
        if (map.getLayer(spec.id)) map.removeLayer(spec.id);
        if (map.getSource(spec.id)) map.removeSource(spec.id);
        map.addSource(spec.id, {
          type: 'geojson',
          data: { type: 'FeatureCollection', features },
        });
        map.addLayer({
          id: spec.id,
          type: 'heatmap',
          source: spec.id,
          paint: {
            'heatmap-weight': ['interpolate', ['linear'], ['get', 'weight'], 0, 0, maxW, 1],
            'heatmap-intensity': heatIntensity(intensityRef.current),
            'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 16, 9, 36],
            'heatmap-opacity': opacityRef.current / 100,
            'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], ...heatColorStops(spec.token)],
          },
        });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [heatmapOn, heatmapLayers, heatmapPoints, theme, mood],
  );

  /** Area pins, corridors and gap connectors. */
  const syncAreas = useCallback(
    (map: MLMap) => {
      const accent = cssToken('--accent', 'rgb(76, 154, 255)');
      const onAccent = cssToken('--on-accent', 'rgb(255, 255, 255)');
      const muted = cssToken('--text-muted', 'rgb(139, 148, 158)');
      upsertSource(map, 'loc-areas', {
        type: 'FeatureCollection',
        features: areaMarkers.map((m, i) => ({
          type: 'Feature' as const,
          id: i,
          properties: { html: areaPopupHtml(m) },
          geometry: { type: 'Point' as const, coordinates: toLngLat(m.lat, m.lon) },
        })),
      });
      ensureLayer(map, {
        id: 'loc-areas',
        type: 'circle',
        source: 'loc-areas',
        paint: {
          'circle-radius': 7,
          'circle-color': accent,
          'circle-stroke-width': 2,
          'circle-stroke-color': onAccent,
        },
      });

      upsertSource(map, 'loc-corridors', {
        type: 'FeatureCollection',
        features: corridorLines.map((c, i) => ({
          type: 'Feature' as const,
          id: i,
          properties: { html: `${c.count} trips` },
          geometry: {
            type: 'LineString' as const,
            coordinates: [toLngLat(c.from[0], c.from[1]), toLngLat(c.to[0], c.to[1])],
          },
        })),
      });
      ensureLayer(map, {
        id: 'loc-corridors',
        type: 'line',
        source: 'loc-corridors',
        paint: { 'line-color': accent, 'line-width': 3, 'line-opacity': 0.7 },
      });

      upsertSource(map, 'loc-connectors', {
        type: 'FeatureCollection',
        features: connectors.map((c, i) => {
          const positions: [number, number][] = c.route_geometry?.length
            ? c.route_geometry.map((p) => [p[0], p[1]])
            : [
                [c.from_lat, c.from_lon],
                [c.to_lat, c.to_lon],
              ];
          return {
            type: 'Feature' as const,
            id: i,
            properties: { html: connectorPopupHtml(c, unit, timezone) },
            geometry: { type: 'LineString' as const, coordinates: lineCoords(positions) },
          };
        }),
      });
      ensureLayer(map, {
        id: 'loc-connectors',
        type: 'line',
        source: 'loc-connectors',
        paint: {
          'line-color': muted,
          'line-width': 2,
          'line-opacity': 0.5,
          'line-dasharray': [1, 1.5],
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [areaMarkers, corridorLines, connectors, unit, timezone, theme, mood],
  );

  /** Journey lines, or raw GPS fixes in Points mode. */
  const syncActivities = useCallback(
    (map: MLMap) => {
      const surface = cssToken('--surface', 'rgb(22, 27, 34)');
      const colorForActivity = (a: Activity, i: number) =>
        literalColor(journeyColor(a, i, totalJourneys, coloring, sourceColors));
      // One journey in focus: it stays bright and a little thicker, the rest fade back.
      const lineOpacity = (a: Activity) => {
        if (focusedStart) return a.start === focusedStart ? 0.95 : 0.12;
        return a.route_source && !a.route_source.startsWith('gps') ? 0.5 : 0.85;
      };
      // Numbering follows the whole day, so hiding a mode does not renumber the rest.
      const shownActivities = sortedActivities
        .map((a, i) => ({ a, i }))
        .filter(({ a }) => !hiddenDayModes.includes(a.mode));
      const walkColor = literalColor(journeyColor({ mode: 'walking' }, 0, 1, coloring));
      const actFeatures = (pointsMode ? [] : shownActivities).flatMap(({ a, i }) => {
        const positions = drawnPositions(a, lineVariant);
        if (!positions) return [];
        const color = colorForActivity(a, i);
        const html = activityPopupHtml(a, i, totalJourneys, color, unit, timezone);
        const focusWidth = focusedStart === a.start ? 2 : 0;
        // Walks to and from the platform draw as walking; long gaps in the GPS as a faint dash.
        return journeyPieces(positions, a.gps_fixes, a.mode).map((piece) => {
          const dash = piece.kind === 'gap' ? 'gap' : piece.kind === 'walk' ? 'walk' : dashClass(a.mode);
          return {
            type: 'Feature' as const,
            properties: {
              dash,
              color: piece.kind === 'walk' && coloring === 'mode' ? walkColor : color,
              start: a.start,
              // Lines not backed by recorded GPS points are guesses: drawn fainter.
              op: lineOpacity(a) * (piece.kind === 'gap' ? 0.6 : 1),
              w: (dash === 'solid' ? 4 : 3) + focusWidth,
              html,
            },
            geometry: { type: 'LineString' as const, coordinates: lineCoords(piece.coords) },
          };
        });
      });
      upsertSource(map, 'loc-activities', { type: 'FeatureCollection', features: actFeatures });
      const dashLayers: { id: string; dash: string; dasharray?: number[] }[] = [
        { id: 'loc-act-solid', dash: 'solid' },
        { id: 'loc-act-walk', dash: 'walk', dasharray: [1, 1.5] },
        { id: 'loc-act-cycle', dash: 'cycle', dasharray: [2, 1] },
        { id: 'loc-act-bus', dash: 'bus', dasharray: [3, 1.5] },
        { id: 'loc-act-rail', dash: 'rail', dasharray: [4, 2, 1, 2] },
        { id: 'loc-act-fly', dash: 'fly', dasharray: [1.5, 2.5] },
        { id: 'loc-act-unknown', dash: 'unknown', dasharray: [1, 1] },
        { id: 'loc-act-gap', dash: 'gap', dasharray: [0.6, 2.4] },
      ];
      for (const spec of dashLayers) {
        ensureLayer(map, {
          id: spec.id,
          type: 'line',
          source: 'loc-activities',
          filter: ['==', ['get', 'dash'], spec.dash],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': ['get', 'w'],
            'line-opacity': ['get', 'op'],
            // Each line sits slightly to the right of its direction of travel, like lanes,
            // so a trip out and back along the same road shows as two lines.
            'line-offset': ['interpolate', ['linear'], ['zoom'], 11, 0, 13, 2, 16, 4],
            ...(spec.dasharray ? { 'line-dasharray': spec.dasharray } : {}),
          },
        });
      }

      const fixFeatures = pointsMode
        ? sortedActivities.flatMap((a, i) => {
            const color = colorForActivity(a, i);
            const fixes = a.gps_fixes ?? [];
            return fixes.map(([lat, lon, s], k) => {
              const gapMin = k > 0 ? Math.round((s - fixes[k - 1][2]) / 60) : null;
              const time = formatTime(new Date(s * 1000).toISOString(), timezone);
              return {
                type: 'Feature' as const,
                properties: {
                  color,
                  html: gpsFixPopupHtml({ time, mode: MODE_LABELS[a.mode] || a.mode, index: k + 1, total: fixes.length, gapMin }),
                },
                geometry: { type: 'Point' as const, coordinates: toLngLat(lat, lon) },
              };
            });
          })
        : [];
      upsertSource(map, 'loc-fixes', { type: 'FeatureCollection', features: fixFeatures });
      ensureLayer(map, {
        id: 'loc-fixes',
        type: 'circle',
        source: 'loc-fixes',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 14, 4.5, 18, 7],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': surface,
          'circle-stroke-width': 1,
          'circle-opacity': 0.95,
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pointsMode, lineVariant, sortedActivities, sourceColors, totalJourneys, coloring, focusedStart, hiddenDayModes, unit, timezone, theme, mood],
  );

  /** Period route lines, filtered by the hidden modes. */
  const syncPeriod = useCallback(
    (map: MLMap) => {
      const muted = cssToken('--text-muted', 'rgb(139, 148, 158)');
      const modeColor: unknown[] = ['match', ['get', 'mode']];
      for (const [mode, hex] of Object.entries(MODE_COLORS)) modeColor.push(mode, literalColor(hex));
      modeColor.push(literalColor(MODE_COLORS.unknown ?? muted));
      upsertSource(map, 'loc-period', {
        type: 'FeatureCollection',
        features: routeLines.map((l, i) => ({
          type: 'Feature' as const,
          id: i,
          properties: { mode: l.mode, recorded: l.recorded, html: routeLinePopupHtml(l, unit, timezone) },
          geometry: { type: 'LineString' as const, coordinates: lineCoords(l.coords) },
        })),
      });
      const visibleModes = ['!', ['in', ['get', 'mode'], ['literal', hiddenModes]]];
      for (const spec of [
        { id: 'loc-period', recorded: true },
        { id: 'loc-period-guess', recorded: false },
      ]) {
        ensureLayer(map, {
          id: spec.id,
          type: 'line',
          source: 'loc-period',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': modeColor,
            'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1, 10, 2, 15, 3.5],
            'line-opacity': spec.recorded ? 0.6 : 0.4,
            ...(spec.recorded ? {} : { 'line-dasharray': [2, 2] }),
          },
        });
        map.setFilter(spec.id, ['all', ['==', ['get', 'recorded'], spec.recorded], visibleModes] as never);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routeLines, hiddenModes, unit, timezone, theme, mood],
  );

  /** Tappable hotspot cells and the selected-hotspot ring. */
  const syncHotspotHit = useCallback(
    (map: MLMap) => {
      const accent = cssToken('--accent', 'rgb(76, 154, 255)');
      const onAccent = cssToken('--on-accent', 'rgb(255, 255, 255)');
      // Tappable hotspot cells once zoomed in (the heatmap itself is not clickable).
      upsertSource(map, 'loc-heat-hit', {
        type: 'FeatureCollection',
        features: onHotspotSelectRef.current
          ? hitPointsRef.current.map((p, i) => ({
              type: 'Feature' as const,
              id: i,
              properties: { i, count: p.count },
              geometry: { type: 'Point' as const, coordinates: toLngLat(p.lat, p.lon) },
            }))
          : [],
      });
      ensureLayer(map, {
        id: 'loc-heat-hit',
        type: 'circle',
        source: 'loc-heat-hit',
        minzoom: 11,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 5, 16, 12],
          'circle-color': accent,
          'circle-opacity': 0.25,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': accent,
          'circle-stroke-opacity': 0.8,
        },
      });
      upsertSource(map, 'loc-heat-selected', {
        type: 'FeatureCollection',
        features: selectedHotspot
          ? [
              {
                type: 'Feature' as const,
                properties: {},
                geometry: { type: 'Point' as const, coordinates: toLngLat(selectedHotspot.lat, selectedHotspot.lon) },
              },
            ]
          : [],
      });
      ensureLayer(map, {
        id: 'loc-heat-selected',
        type: 'circle',
        source: 'loc-heat-selected',
        paint: {
          'circle-radius': 14,
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-width': 3,
          'circle-stroke-color': onAccent,
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedHotspot, heatmapPoints, heatmapLayers, theme, mood],
  );

  /** Visit stops (clustered). */
  const syncVisits = useCallback(
    (map: MLMap) => {
      const visitColor = cssToken('--visit', 'rgb(188, 140, 255)');
      const onAccent = cssToken('--on-accent', 'rgb(255, 255, 255)');
      visitPopupById.current.clear();
      const visitFeatures = visits.map((v, i) => {
        const id = `v-${i}`;
        visitPopupById.current.set(id, visitPopupHtml(v, i, visits.length, dayDate, timezone, unit));
        return {
          type: 'Feature' as const,
          properties: { id, stop: v.stop_number || i + 1 },
          geometry: { type: 'Point' as const, coordinates: toLngLat(v.lat, v.lon) },
        };
      });
      upsertSource(map, 'loc-visits', { type: 'FeatureCollection', features: visitFeatures }, {
        cluster: visits.length > 1,
        clusterMaxZoom: 13,
        clusterRadius: 42,
      });
      ensureLayer(map, {
        id: 'loc-visits-clusters',
        type: 'circle',
        source: 'loc-visits',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': visitColor,
          'circle-radius': ['step', ['get', 'point_count'], 16, 8, 20, 20, 26],
          'circle-stroke-width': 2,
          'circle-stroke-color': onAccent,
        },
      });
      ensureLayer(map, {
        id: 'loc-visits-count',
        type: 'symbol',
        source: 'loc-visits',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': ['get', 'point_count_abbreviated'],
          // MapLibre's default Open Sans / Arial Unicode stack 404s on OpenFreeMap
          // (and most OpenMapTiles glyph servers); Noto Sans ships with them.
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
        },
        paint: { 'text-color': onAccent },
      });
      ensureLayer(map, {
        id: 'loc-visits-unclustered',
        type: 'circle',
        source: 'loc-visits',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': 7,
          'circle-color': visitColor,
          'circle-stroke-width': 2,
          'circle-stroke-color': onAccent,
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visits, dayDate, timezone, unit, theme, mood],
  );

  /** Measure tool line and points. */
  const syncMeasure = useCallback(
    (map: MLMap) => {
      const accent = cssToken('--accent', 'rgb(76, 154, 255)');
      const onAccent = cssToken('--on-accent', 'rgb(255, 255, 255)');
      const measureFc: FC = {
        type: 'FeatureCollection',
        features:
          measurePts.length >= 2
            ? [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: {
                    type: 'LineString',
                    coordinates: measurePts.map((p) => toLngLat(p.lat, p.lon)),
                  },
                },
              ]
            : measurePts.map((p) => ({
                type: 'Feature' as const,
                properties: {},
                geometry: { type: 'Point' as const, coordinates: toLngLat(p.lat, p.lon) },
              })),
      };
      upsertSource(map, 'loc-measure', measureFc);
      ensureLayer(map, {
        id: 'loc-measure-line',
        type: 'line',
        source: 'loc-measure',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': accent, 'line-width': 3, 'line-dasharray': [1, 1] },
      });
      ensureLayer(map, {
        id: 'loc-measure-pts',
        type: 'circle',
        source: 'loc-measure',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 5,
          'circle-color': accent,
          'circle-stroke-width': 2,
          'circle-stroke-color': onAccent,
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [measurePts, theme, mood],
  );

  /** Browser-local drawn area outline and fill. */
  const syncArea = useCallback(
    (map: MLMap) => {
      const accent = cssToken('--accent', 'rgb(76, 154, 255)');
      const ring = areaSelection ? areaPolygonRing(areaSelection) : [];
      const features: FC['features'] = [];
      if (ring.length >= 4) {
        features.push({
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [ring] },
        });
      } else if (areaSelection?.kind === 'polygon' && areaSelection.points.length >= 2) {
        features.push({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: areaSelection.points.map((p) => toLngLat(p.lat, p.lon)),
          },
        });
      }
      upsertSource(map, 'loc-draw-area', { type: 'FeatureCollection', features });
      ensureLayer(map, {
        id: 'loc-draw-area-fill',
        type: 'fill',
        source: 'loc-draw-area',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': accent, 'fill-opacity': 0.15 },
      });
      ensureLayer(map, {
        id: 'loc-draw-area-line',
        type: 'line',
        source: 'loc-draw-area',
        paint: { 'line-color': accent, 'line-width': 2.5, 'line-dasharray': [2, 1] },
      });
      map.setPaintProperty('loc-draw-area-fill', 'fill-color', accent);
      map.setPaintProperty('loc-draw-area-line', 'line-color', accent);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [areaSelection, theme, mood],
  );

  /** HTML markers: home/work pins, plus zoom-gated labels, stops and arrows. */
  const syncMarkers = useCallback(
    (map: MLMap) => {
      const visitColor = cssToken('--visit', 'rgb(188, 140, 255)');
      const drive = cssToken('--drive', 'rgb(247, 120, 186)');
      const colorForActivity = (a: Activity, i: number) =>
        literalColor(journeyColor(a, i, totalJourneys, coloring, sourceColors));
      const colorForVisit = (v: Visit) =>
        literalColor((v.source_id && sourceColors?.[v.source_id]) || visitColor);
      const shownActivities = sortedActivities
        .map((a, i) => ({ a, i }))
        .filter(({ a }) => !hiddenDayModes.includes(a.mode));
      clearMarkers(markersRef.current);
      const z = map.getZoom();

      homeWorkPins.forEach((p) => {
        const color = p.kind === 'home' ? visitColor : drive;
        const pinLabel = p.kind === 'home' ? 'Home guess' : 'Work guess';
        const marker = htmlMarker(homeWorkPinHtml({ label: pinLabel, color }));
        marker.setLngLat(toLngLat(p.lat, p.lon));
        marker.getElement().style.pointerEvents = 'auto';
        marker.getElement().title = pinLabel;
        marker.getElement().addEventListener('click', (ev) => {
          ev.stopPropagation();
          showPopup(toLngLat(p.lat, p.lon), homeWorkPopupHtml(pinLabel, p));
        });
        marker.addTo(map);
        markersRef.current.push(marker);
      });

      photoPins.forEach((p) => {
        const marker = htmlMarker(photoMarkerHtml(p));
        marker.setLngLat(toLngLat(p.lat, p.lon));
        marker.getElement().style.pointerEvents = 'auto';
        marker.getElement().addEventListener('click', (ev) => {
          ev.stopPropagation();
          showPopup(toLngLat(p.lat, p.lon), photoPopupHtml(p));
        });
        marker.addTo(map);
        markersRef.current.push(marker);
      });

      if (z >= 10) {
        hotspotLabels.forEach((h) => {
          const marker = htmlMarker(hotspotLabelHtml({ ...h, badge: h.badge ?? String(h.count) }), 'bottom');
          marker.setLngLat(toLngLat(h.lat, h.lon));
          marker.addTo(map);
          markersRef.current.push(marker);
        });
      }

      if (z >= 14) {
        visits.forEach((v, i) => {
          const stopNum = v.stop_number || i + 1;
          const marker = htmlMarker(stopNumberHtml({ number: stopNum, color: colorForVisit(v) }));
          marker.setLngLat(toLngLat(v.lat, v.lon));
          marker.addTo(map);
          markersRef.current.push(marker);
        });
      }

      if (z >= 13 && !pointsMode) {
        shownActivities.forEach(({ a, i }) => {
          const positions = drawnPositions(a, lineVariant);
          if (!positions) return;
          const color = colorForActivity(a, i);
          const arrowCount = positions.length > 10 ? 3 : positions.length > 4 ? 2 : 1;
          const dim = Boolean(focusedStart && focusedStart !== a.start);
          getArrowPoints(positions, arrowCount).forEach((pt) => {
            const marker = htmlMarker(arrowHtml({ angle: pt.angle, color, dim }));
            marker.setLngLat(toLngLat(pt.lat, pt.lon));
            marker.addTo(map);
            markersRef.current.push(marker);
          });
        });
      }

      if (!pointsMode && !compact) {
        shownActivities.forEach(({ a, i }) => {
          const positions = drawnPositions(a, lineVariant);
          if (!positions) return;
          // 40% along: a trip back over the same road puts its badge elsewhere.
          const at = pointAlong(positions, 0.4);
          if (!at) return;
          const color = colorForActivity(a, i);
          const dim = focusedStart && focusedStart !== a.start;
          const label = `Journey ${i + 1}: ${MODE_LABELS[a.mode] || a.mode} at ${formatTime(a.start, timezone)}`;
          const marker = htmlMarker(journeyBadgeHtml({ label, number: i + 1, color, dim: Boolean(dim) }));
          marker.setLngLat(toLngLat(at[0], at[1]));
          const el = marker.getElement();
          el.style.pointerEvents = 'auto';
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            focusJourneyRef.current(focusedStart === a.start ? null : a.start);
            showPopup(toLngLat(at[0], at[1]), activityPopupHtml(a, i, totalJourneys, color, unit, timezone));
          });
          marker.addTo(map);
          markersRef.current.push(marker);
        });
      }

      if (z >= 16) {
        visits.forEach((v, i) => {
          const stopNum = v.stop_number || i + 1;
          const place = v.place_name || v.cluster;
          const marker = htmlMarker(stopLabelHtml({ number: stopNum, place, stay: formatDuration(v.duration_minutes) }), 'left');
          marker.setLngLat(toLngLat(v.lat, v.lon));
          marker.addTo(map);
          markersRef.current.push(marker);
        });
        shownActivities.forEach(({ a, i }) => {
          if (a.duration_minutes < 3) return;
          const positions = drawnPositions(a, lineVariant);
          if (!positions) return;
          const pts = getArrowPoints(positions, 3);
          if (!pts[0]) return;
          const color = colorForActivity(a, i);
          const mode = MODE_LABELS[a.mode] || a.mode;
          const marker = htmlMarker(journeyLabelHtml({ time: formatTime(a.start, timezone), mode, color }), 'bottom');
          marker.setLngLat(toLngLat(pts[0].lat, pts[0].lon));
          marker.addTo(map);
          markersRef.current.push(marker);
        });
      }

      markerZoomBand.current = zoomBand(z);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [homeWorkPins, photoPins, hotspotLabels, visits, pointsMode, lineVariant, compact, sortedActivities, sourceColors, totalJourneys, coloring, focusedStart, hiddenDayModes, unit, timezone, showPopup, focusJourneyRef, theme, mood],
  );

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
  const syncOverlaysRef = useLatest(syncOverlays);
  const syncMarkersRef = useLatest(syncMarkers);
  const apply3dRef = useLatest(apply3d);
  // A heatmap opens on its busiest area; everything else fits every point.
  const dataBounds = useMemo(
    () => (hasHeatmap ? busiestBounds(allCoords) : extendBounds(allCoords)),
    [allCoords, hasHeatmap],
  );
  const dataBoundsRef = useLatest(dataBounds);
  const buildings3dRef = useLatest(buildings3d);
  const hasVectorRef = useLatest(hasVectorStyle);

  const bindClicks = useCallback(
    (map: MLMap) => {
      const openFrom = (e: maplibregl.MapLayerMouseEvent) => {
        if (measureRef.current || areaModeRef.current) return;
        const f = e.features?.[0];
        const html = f?.properties?.html as string | undefined;
        if (html) showPopup([e.lngLat.lng, e.lngLat.lat], html);
        const start = f?.properties?.start as string | undefined;
        if (start) focusJourneyRef.current(start);
      };
      const journeyLayers = ['loc-act-solid', 'loc-act-walk', 'loc-act-cycle', 'loc-act-bus', 'loc-act-rail', 'loc-act-fly', 'loc-act-unknown', 'loc-act-gap'];
      map.on('click', (e) => {
        if (measureRef.current || areaModeRef.current) return;
        const present = journeyLayers.filter((id) => map.getLayer(id));
        if (present.length && !map.queryRenderedFeatures(e.point, { layers: present }).length) {
          focusJourneyRef.current(null);
        }
      });
      const layers = [
        'loc-areas',
        'loc-corridors',
        'loc-connectors',
        'loc-act-solid',
        'loc-act-walk',
        'loc-act-cycle',
        'loc-act-bus',
        'loc-act-rail',
        'loc-act-fly',
        'loc-act-unknown',
        'loc-act-gap',
        'loc-period',
        'loc-period-guess',
        'loc-fixes',
      ];
      for (const id of layers) {
        map.on('click', id, openFrom);
        map.on('mouseenter', id, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', id, () => {
          map.getCanvas().style.cursor = '';
        });
      }
      map.on('click', 'loc-heat-hit', (e) => {
        if (measureRef.current || areaModeRef.current) return;
        const i = e.features?.[0]?.properties?.i as number | undefined;
        const pts = hitPointsRef.current;
        if (i != null && pts[i]) onHotspotSelectRef.current?.(pts[i]);
      });
      map.on('mouseenter', 'loc-heat-hit', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'loc-heat-hit', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('click', 'loc-visits-unclustered', (e) => {
        if (measureRef.current || areaModeRef.current) return;
        const id = e.features?.[0]?.properties?.id as string | undefined;
        const html = id ? visitPopupById.current.get(id) : undefined;
        if (html) showPopup([e.lngLat.lng, e.lngLat.lat], html);
      });
      map.on('click', 'loc-visits-clusters', (e) => {
        if (measureRef.current || areaModeRef.current) return;
        const f = e.features?.[0];
        if (!f || f.geometry.type !== 'Point') return;
        const clusterId = f.properties?.cluster_id as number;
        const coords = f.geometry.coordinates as [number, number];
        const src = map.getSource('loc-visits') as GeoJSONSource;
        src.getClusterExpansionZoom(clusterId).then((nextZoom) => {
          if (nextZoom > map.getZoom() + 0.4) {
            map.easeTo({ center: coords, zoom: nextZoom, duration: reducedMotion() ? 0 : 500 });
            return;
          }
          return src.getClusterLeaves(clusterId, 40, 0).then((leaves) => {
            clearMarkers(spiderMarkersRef.current);
            const centerPx = map.project(coords);
            const offsets = spiderfyOffsets(leaves.length);
            leaves.forEach((leaf, i) => {
              const off = offsets[i];
              const ll = map.unproject([centerPx.x + off.x, centerPx.y + off.y]);
              const id = leaf.properties?.id as string | undefined;
              const html = id ? visitPopupById.current.get(id) : undefined;
              const el = document.createElement('div');
              el.appendChild(document.createElement('div')).className = 'mm-cluster-visit';
              el.title = 'Visit in cluster';
              el.style.pointerEvents = 'auto';
              const marker = new maplibregl.Marker({ element: el }).setLngLat(ll);
              el.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (html) showPopup([ll.lng, ll.lat], html);
              });
              marker.addTo(map);
              spiderMarkersRef.current.push(marker);
            });
          });
        });
      });
      map.on('click', (e) => {
        const mode = areaModeRef.current;
        if (mode && onAreaSelectionChangeRef.current) {
          const point = { lat: e.lngLat.lat, lon: e.lngLat.lng };
          if (mode === 'circle') {
            const current = areaSelectionRef.current;
            const radiusMeters =
              current?.kind === 'circle' ? current.radiusMeters : 500;
            onAreaSelectionChangeRef.current({ kind: 'circle', center: point, radiusMeters });
            onAreaModeChangeRef.current?.(null);
          } else {
            const current = areaSelectionRef.current;
            const points =
              current?.kind === 'polygon' ? [...current.points, point] : [point];
            onAreaSelectionChangeRef.current({ kind: 'polygon', points });
          }
          return;
        }
        if (!measureRef.current) return;
        setMeasurePts((prev) => [...prev, { lat: e.lngLat.lat, lon: e.lngLat.lng }]);
      });
      map.on('zoomend', () => {
        setZoomLevel(map.getZoom());
        // Only the HTML markers depend on zoom, and only when a threshold is crossed.
        if (overlayReady.current && zoomBand(map.getZoom()) !== markerZoomBand.current) {
          syncMarkersRef.current(map);
        }
      });
    },
    [
      showPopup,
      hitPointsRef,
      measureRef,
      onHotspotSelectRef,
      syncMarkersRef,
      focusJourneyRef,
      areaModeRef,
      areaSelectionRef,
      onAreaSelectionChangeRef,
      onAreaModeChangeRef,
    ],
  );

  // Draggable handles for editing the drawn area (mouse and touch).
  useEffect(() => {
    const map = mapRef.current;
    const clear = () => {
      for (const marker of areaHandleMarkersRef.current) marker.remove();
      areaHandleMarkersRef.current = [];
    };
    clear();
    if (!map || !areaSelection || areaMode) return clear;
    const addHandle = (lat: number, lon: number, title: string, onDragEnd: (next: { lat: number; lon: number }) => void) => {
      const el = document.createElement('div');
      el.className = 'mm-area-handle';
      el.title = title;
      el.setAttribute('aria-label', title);
      el.style.pointerEvents = 'auto';
      const marker = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat(toLngLat(lat, lon))
        .addTo(map);
      marker.on('dragend', () => {
        const ll = marker.getLngLat();
        onDragEnd({ lat: ll.lat, lon: ll.lng });
      });
      areaHandleMarkersRef.current.push(marker);
    };
    if (areaSelection.kind === 'polygon') {
      areaSelection.points.forEach((point, index) => {
        addHandle(
          point.lat,
          point.lon,
          `Drag corner ${index + 1} of the area`,
          (next) => {
            const current = areaSelectionRef.current;
            if (!current || current.kind !== 'polygon') return;
            onAreaSelectionChangeRef.current?.({
              kind: 'polygon',
              points: current.points.map((p, i) => (i === index ? next : p)),
            });
          },
        );
      });
    } else {
      addHandle(
        areaSelection.center.lat,
        areaSelection.center.lon,
        'Drag to move the circle centre',
        (next) => {
          const current = areaSelectionRef.current;
          if (!current || current.kind !== 'circle') return;
          onAreaSelectionChangeRef.current?.({
            kind: 'circle',
            center: next,
            radiusMeters: current.radiusMeters,
          });
        },
      );
      const east = destinationPoint(areaSelection.center, areaSelection.radiusMeters, 90);
      addHandle(east.lat, east.lon, 'Drag to change the circle radius', (next) => {
        const current = areaSelectionRef.current;
        if (!current || current.kind !== 'circle') return;
        onAreaSelectionChangeRef.current?.({
          kind: 'circle',
          center: current.center,
          radiusMeters: clampAreaRadius(distanceMeters(current.center, next)),
        });
      });
    }
    return clear;
  }, [areaSelection, areaMode, areaSelectionRef, onAreaSelectionChangeRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const canvas = map.getCanvas();
    if (!areaMode) return;
    const previous = canvas.style.cursor;
    canvas.style.cursor = 'crosshair';
    return () => {
      canvas.style.cursor = previous;
    };
  }, [areaMode, styleKey]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || mapRef.current) return;
    const map = new maplibregl.Map({
      container: el,
      style: styleSpec,
      center: [center[1], center[0]],
      zoom,
      attributionControl: { compact: true },
      scrollZoom: !compact,
      dragRotate: !compact,
      touchPitch: !compact,
    });
    mapRef.current = map;
    // Debug aid for browser tests: localStorage.debugMap = '1' exposes the map instance.
    try {
      if (window.localStorage.getItem('debugMap') === '1') {
        (window as unknown as { __locMap?: MLMap }).__locMap = map;
      }
    } catch {
      /* storage blocked */
    }
    if (!compact) {
      // Corners: Layers top-right, zoom bottom-right on desktop (bottom sheets cover it on
      // phones, so it stays top-left there), playback and page actions bottom-left.
      map.addControl(
        new maplibregl.NavigationControl({ visualizePitch: true }),
        window.matchMedia('(min-width: 1024px)').matches ? 'bottom-right' : 'top-left',
      );
    }
    const onReady = () => {
      overlayReady.current = false;
      syncOverlaysRef.current(map);
      bindClicks(map);
      if (hasVectorRef.current) apply3dRef.current(map, buildings3dRef.current);
      const b = dataBoundsRef.current;
      if (b && !followPlayhead) {
        map.fitBounds(
          [
            [b.west, b.south],
            [b.east, b.north],
          ],
          { padding: 30, maxZoom: 15, duration: 0 },
        );
      }
    };
    const markersList = markersRef.current;
    const spiderList = spiderMarkersRef.current;
    map.once('load', onReady);
    map.on('style.load', () => {
      overlayReady.current = false;
      syncOverlaysRef.current(map);
      if (hasVectorRef.current) apply3dRef.current(map, buildings3dRef.current);
    });
    return () => {
      popupRef.current?.remove();
      clearMarkers(markersList);
      clearMarkers(spiderList);
      playheadMarkerRef.current?.remove();
      for (const marker of areaHandleMarkersRef.current) marker.remove();
      areaHandleMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // Create once; style updates go through setStyle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    overlayReady.current = false;
    map.setStyle(styleSpec);
  }, [styleKey, styleSpec]);

  // One effect per overlay group, so a slider, a selection or new day data re-runs
  // only the group it feeds instead of rebuilding every source and marker.
  useOverlayGroup(mapRef, overlayReady, syncVisited);
  useOverlayGroup(mapRef, overlayReady, syncHeat);
  useOverlayGroup(mapRef, overlayReady, syncAreas);
  useOverlayGroup(mapRef, overlayReady, syncActivities);
  useOverlayGroup(mapRef, overlayReady, syncPeriod);
  useOverlayGroup(mapRef, overlayReady, syncHotspotHit);
  useOverlayGroup(mapRef, overlayReady, syncVisits);
  useOverlayGroup(mapRef, overlayReady, syncMeasure);
  useOverlayGroup(mapRef, overlayReady, syncArea);
  useOverlayGroup(mapRef, overlayReady, syncMarkers);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !overlayReady.current) return;
    for (const layer of map.getStyle().layers ?? []) {
      if (layer.type !== 'heatmap' || !layer.id.startsWith('loc-heat')) continue;
      map.setPaintProperty(layer.id, 'heatmap-intensity', heatIntensity(intensityPct));
      map.setPaintProperty(layer.id, 'heatmap-opacity', opacityPct / 100);
    }
  }, [intensityPct, opacityPct]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !hasVectorStyle || !map.isStyleLoaded()) return;
    apply3d(map, buildings3d);
  }, [apply3d, buildings3d, hasVectorStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const id = window.setTimeout(() => map.resize(), 50);
    return () => window.clearTimeout(id);
  }, [sizeSignal, sheetOpen]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onResize = () => map.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const followRef = useLatest(followPlayhead);
  // Refit when the data's extent (or amount) changes.
  const boundsKey = dataBounds
    ? `${allCoords.length}|${dataBounds.west},${dataBounds.south},${dataBounds.east},${dataBounds.north}`
    : '';

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !boundsKey) return;
    let alive = true;
    let fitting = false;
    let fittedW = 0;
    let fittedH = 0;
    // Fit as soon as the map has a real size. Fitting earlier sticks at a wide
    // zoom, and the heaviest places are then the only kernels large enough to see.
    // A later grow (the panel finishing its layout) fits again. A shrink does not.
    const fit = () => {
      const current = mapRef.current;
      const b = dataBoundsRef.current;
      if (!alive || fitting || !current || followRef.current || !b) return;
      const el = current.getContainer();
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w < 80 || h < 80) return;
      if (fittedW !== 0 && w <= fittedW + 8 && h <= fittedH + 8) return;
      fitting = true;
      try {
        const canvas = current.getCanvas();
        if (canvas.clientWidth !== w || canvas.clientHeight !== h) current.resize();
        current.fitBounds(
          [
            [b.west, b.south],
            [b.east, b.north],
          ],
          { padding: 30, maxZoom: 15, duration: 0 },
        );
        fittedW = w;
        fittedH = h;
      } finally {
        fitting = false;
      }
    };
    fit();
    map.on('resize', fit);
    let observer: ResizeObserver | null = null;
    const el = hostRef.current;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(fit);
      observer.observe(el);
    }
    return () => {
      alive = false;
      map.off('resize', fit);
      observer?.disconnect();
    };
  }, [boundsKey, dataBoundsRef, followRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    const reduce = reducedMotion();
    if ('bounds' in focusTarget) {
      const b = extendBounds(focusTarget.bounds);
      if (!b) return;
      map.fitBounds(
        [
          [b.west, b.south],
          [b.east, b.north],
        ],
        { padding: 50, maxZoom: 16, duration: reduce ? 0 : 750 },
      );
    } else {
      map.easeTo({
        center: toLngLat(focusTarget.lat, focusTarget.lon),
        zoom: focusTarget.zoom ?? 16,
        duration: reduce ? 0 : 750,
      });
    }
  }, [focusTarget]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!playhead) {
      playheadMarkerRef.current?.remove();
      playheadMarkerRef.current = null;
      return;
    }
    const lngLat = toLngLat(playhead.lat, playhead.lon);
    if (!playheadMarkerRef.current) {
      // MapLibre reads the marker position inside addTo(), so set it first.
      playheadMarkerRef.current = htmlMarker(
        '<div class="mm-playback"></div>',
      ).setLngLat(lngLat);
      playheadMarkerRef.current.addTo(map);
    } else {
      playheadMarkerRef.current.setLngLat(lngLat);
    }
    if (followPlayhead) {
      const reduce = reducedMotion();
      if (reduce) map.jumpTo({ center: lngLat });
      else map.easeTo({ center: lngLat, duration: 200 });
    }
  }, [playhead, followPlayhead]);

  useEffect(() => {
    if (!measuring) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMeasuring(false);
        setMeasurePts([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [measuring]);

  useEffect(() => {
    if (compact || hideMiniMap || !isDesktop || !miniRef.current || !mapRef.current) return;
    const mini = new maplibregl.Map({
      container: miniRef.current,
      style: styleSpec,
      interactive: false,
      attributionControl: false,
      center: mapRef.current.getCenter(),
      zoom: Math.max(0, mapRef.current.getZoom() - 4),
    });
    miniMapRef.current = mini;
    const sync = () => {
      const main = mapRef.current;
      if (!main) return;
      mini.jumpTo({ center: main.getCenter(), zoom: Math.max(0, main.getZoom() - 4) });
    };
    mapRef.current.on('move', sync);
    return () => {
      mapRef.current?.off('move', sync);
      mini.remove();
      miniMapRef.current = null;
    };
  }, [compact, hideMiniMap, isDesktop, styleKey, styleSpec]);

  useImperativeHandle(ref, () => ({
    flyToVisit: (v: Visit) => {
      mapRef.current?.easeTo({
        center: toLngLat(v.lat, v.lon),
        zoom: 16,
        duration: reducedMotion() ? 0 : 800,
      });
    },
    flyToActivity: (a: Activity) => {
      const map = mapRef.current;
      if (!map) return;
      focusJourney(a.start);
      if (a.route_geometry && a.route_geometry.length > 1) {
        const b = extendBounds(a.route_geometry.map((c) => [c[0], c[1]]));
        if (b) {
          map.fitBounds(
            [
              [b.west, b.south],
              [b.east, b.north],
            ],
            { padding: 60, maxZoom: 15, duration: reducedMotion() ? 0 : 800 },
          );
        }
      } else {
        map.easeTo({
          center: toLngLat((a.start_lat + a.end_lat) / 2, (a.start_lon + a.end_lon) / 2),
          zoom: 14,
          duration: reducedMotion() ? 0 : 800,
        });
      }
    },
    invalidateSize: () => {
      mapRef.current?.resize();
    },
  }));

  const measureLabel =
    measurePts.length >= 2 ? formatDistance(pathLengthMeters(measurePts), unit) : '';

  const saveView = async () => {
    const map = mapRef.current;
    if (!map || isDemo) return;
    const name = bookmarkName.trim();
    if (!name) return;
    const cam = map.getCenter();
    const next: MapBookmark[] = [
      ...mapBookmarks,
      {
        id: crypto.randomUUID(),
        name: name.slice(0, 40),
        lng: cam.lng,
        lat: cam.lat,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      },
    ].slice(0, MAX_MAP_BOOKMARKS);
    const res = await fetch('/api/account/settings', {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mapBookmarks: next }),
    });
    if (!res.ok) return;
    setBookmarkOpen(false);
    setBookmarkName('');
    void queryClient.invalidateQueries({ queryKey: ['me'] });
  };

  const deleteBookmark = async (id: string) => {
    if (isDemo) return;
    const next = mapBookmarks.filter((b) => b.id !== id);
    await fetch('/api/account/settings', {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mapBookmarks: next }),
    });
    void queryClient.invalidateQueries({ queryKey: ['me'] });
  };

  const goBookmark = (b: MapBookmark) => {
    mapRef.current?.easeTo({
      center: [b.lng, b.lat],
      zoom: b.zoom,
      pitch: b.pitch,
      bearing: b.bearing,
      duration: reducedMotion() ? 0 : 700,
    });
  };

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
          onToggleMeasure={() => {
            setMeasuring((v) => !v);
            setMeasurePts([]);
          }}
          bookmarks={mapBookmarks}
          canEditBookmarks={!isDemo}
          onSaveView={() => {
            setBookmarkName('');
            setBookmarkOpen(true);
          }}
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
      <Dialog open={bookmarkOpen} onOpenChange={setBookmarkOpen}>
        <DialogContent title="Save this map view">
          <h2 className="mb-3 text-sm font-semibold">Save this map view</h2>
          <EjectField label="Name" htmlFor="bookmark-name" className="mb-3">
            <Input
              id="bookmark-name"
              title="Name for this saved view"
              value={bookmarkName}
              onChange={(e) => setBookmarkName(e.target.value)}
              maxLength={40}
            />
          </EjectField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" title="Cancel saving view" onClick={() => setBookmarkOpen(false)}>
              Cancel
            </Button>
            <Button type="button" title="Save map view" onClick={() => void saveView()}>
              Save
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {showLegend && (
        // Desktop already lists the day in the side panel, so the card only covered the route there.
        // Focusable so the arrow keys can scroll it.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        <div role="region" aria-label="Your day" tabIndex={0} className="pointer-events-auto absolute right-3 bottom-10 z-[400] lg:hidden max-h-[min(140px,28vh)] min-w-0 max-w-[min(12rem,42vw)] overflow-y-auto rounded-lg border border-border bg-surface p-2 text-xs text-text lg:max-h-[260px] lg:min-w-[160px] lg:max-w-none lg:p-2.5">
          <div className="mb-1.5 text-xs font-semibold text-text-muted">YOUR DAY</div>
          {[
            ...visits.map((v) => ({
              time: v.start,
              type: 'visit' as const,
              label: v.place_name || v.cluster,
              color: v.source_id && sourceColors?.[v.source_id] ? sourceColors[v.source_id] : 'var(--visit)',
              sub: formatDuration(v.duration_minutes),
            })),
            ...sortedActivities.map((a, i) => ({
              time: a.start,
              type: 'journey' as const,
              label: `${i + 1}. ${MODE_LABELS[a.mode] || a.mode} - ${formatDistance(a.distance_meters, unit)}`,
              color: journeyColor(a, i, totalJourneys, coloring, sourceColors),
              sub: formatTime(a.start),
            })),
          ]
            .sort((a, b) => a.time.localeCompare(b.time))
            .map((item, i) => (
              <div key={`${item.type}-${i}`} className="flex items-center gap-1.5 py-0.5">
                {item.type === 'visit' ? (
                  <span className="h-2 w-2 shrink-0 rounded-full border border-white" style={{ background: item.color }} />
                ) : (
                  <svg width="16" height="6" className="shrink-0">
                    <line x1="0" y1="3" x2="16" y2="3" stroke={item.color} strokeWidth="2" />
                  </svg>
                )}
                <span className="min-w-0 flex-1 truncate" style={item.type === 'journey' ? { color: item.color } : undefined}>
                  {item.label}
                </span>
                <span className="shrink-0 text-text-muted">{item.sub}</span>
              </div>
            ))}
          <p className="mt-1 text-xs text-text-muted opacity-70">
            {isNarrow ? 'Tap the timeline to focus the map.' : 'Zoom in further for on-map labels. Click the timeline to focus the map.'}
          </p>
        </div>
      )}
    </div>
  );
});

export default MapView;
