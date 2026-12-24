import { useEffect, useLayoutEffect, useRef } from 'react';
import type { GeoJSONSource, Marker, Map as MLMap } from 'maplibre-gl';
import type { Activity, Connector, HotspotLabel, LineVariant, RouteLine, Visit } from '../../../types';
import type { PhotoPin } from '../../../lib/map/mapMarkers';
import type { FC } from './mapTypes';
import { resolveCssColor } from '../../../lib/map/journeyColors';

/** Heatmap intensity paint value for the intensity slider (percent). */
export const heatIntensity = (pct: number) => Math.max(0.35, Math.min(2, pct / 100));

/** Zoom thresholds where marker sets appear (labels 10, arrows 13, stops 14, names 16). */
export const zoomBand = (z: number) => [10, 13, 14, 16].filter((t) => z >= t).length;

/** A ref holding the latest `value`, written after render (refs are not render state). */
export function useLatest<T>(value: T) {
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
export function useOverlayGroup(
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
export const NO_VISITS: Visit[] = [];
export const NO_ACTIVITIES: Activity[] = [];
export const NO_CONNECTORS: Connector[] = [];
export const NO_HOTSPOT_LABELS: HotspotLabel[] = [];
export const NO_AREA_MARKERS: { lat: number; lon: number; label: string; visits: number }[] = [];
export const NO_CORRIDORS: { from: [number, number]; to: [number, number]; count: number }[] = [];
export const NO_PINS: { kind: 'home' | 'work'; lat: number; lon: number; label: string }[] = [];
export const NO_PHOTOS: PhotoPin[] = [];
export const NO_ROUTE_LINES: RouteLine[] = [];
export const NO_MODES: string[] = [];

const HEAT_COLORS: [number, string][] = [
  [0, 'rgba(0,0,0,0)'],
  [0.1, 'rgb(45, 74, 124)'],
  [0.28, 'rgb(76, 154, 255)'],
  [0.48, 'rgb(63, 185, 80)'],
  [0.68, 'rgb(210, 153, 34)'],
  [0.88, 'rgb(244, 112, 103)'],
  [1, 'rgb(255, 161, 152)'],
];

export function cssToken(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** MapLibre paint (and `${hex}22` suffixes) need a literal colour, not `var(--token)`. */
export function literalColor(value: string): string {
  return resolveCssColor(value, cssToken('--accent', 'rgb(76, 154, 255)'));
}

export function heatColorStops(token?: string | null): (number | string)[] {
  if (!token) return HEAT_COLORS.flat();
  const color = cssToken(`--${token}`, cssToken('--accent', 'rgb(76, 154, 255)'));
  return [0, 'rgba(0,0,0,0)', 0.2, color, 0.55, color, 1, color];
}

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Null when Predicted has no line, so the map does not invent a straight one. */
export function drawnPositions(a: Activity, variant: LineVariant): [number, number][] | null {
  if (a.route_geometry && a.route_geometry.length >= 2) {
    return a.route_geometry.map((c) => [c[0], c[1]]);
  }
  if (variant === 'predicted') return null;
  return [
    [a.start_lat, a.start_lon],
    [a.end_lat, a.end_lon],
  ];
}

/** Corners of the busiest 1-degree region across the drawn route lines. */
export function routeLineCornersFor(routeLines: RouteLine[]): [number, number][] {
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
}

export function clearMarkers(list: Marker[]) {
  list.forEach((m) => m.remove());
  list.length = 0;
}

export function upsertSource(map: MLMap, id: string, data: FC, extra: Record<string, unknown> = {}) {
  const existing = map.getSource(id) as GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
    return;
  }
  map.addSource(id, { type: 'geojson', data, ...extra });
}

export function ensureLayer(map: MLMap, layer: { id: string } & Record<string, unknown>) {
  if (!map.getLayer(layer.id)) map.addLayer(layer as never);
}
