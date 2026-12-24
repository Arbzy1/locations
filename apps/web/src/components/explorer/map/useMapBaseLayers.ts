import { useCallback } from 'react';
import type { Map as MLMap } from 'maplibre-gl';
import type { Connector, HeatmapPoint, Visit } from '../../../types';
import { lineCoords, toLngLat } from '../../../lib/map/mapGeometry';
import { connectorPopupHtml, visitPopupHtml } from '../../../lib/map/mapPopups';
import { areaPopupHtml } from '../../../lib/map/mapMarkers';
import type { FC } from './mapTypes';
import { cssToken, ensureLayer, heatColorStops, heatIntensity, upsertSource } from './mapShared';
import type { MeasurePoint } from './useMapMeasure';
import { areaPolygonRing, type DrawnArea } from '../../../lib/explorer/area-draw';

type BaseLayerArgs = {
  visitedShapes: FC;
  theme: string;
  mood: string;
  heatmapOn: boolean;
  heatmapLayers?: { id: string; points: HeatmapPoint[]; colorToken?: string | null }[];
  heatmapPoints?: HeatmapPoint[];
  intensityRef: { current: number };
  opacityRef: { current: number };
  areaMarkers: { lat: number; lon: number; label: string; visits: number }[];
  corridorLines: { from: [number, number]; to: [number, number]; count: number }[];
  connectors: Connector[];
  unit: 'mi' | 'km';
  timezone: string | null | undefined;
  selectedHotspot: { lat: number; lon: number } | null;
  onHotspotSelectRef: { current: ((point: HeatmapPoint) => void) | undefined };
  hitPointsRef: { current: HeatmapPoint[] };
  measurePts: MeasurePoint[];
  visits: Visit[];
  dayDate?: string;
  visitPopupById: { current: Map<string, string> };
  areaSelection: DrawnArea | null;
};

/** Base overlays: visited shading, heatmap, areas/connectors, measure, hotspots and visits. */
export function useMapBaseLayers({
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
}: BaseLayerArgs) {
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

  return { syncVisited, syncHeat, syncAreas, syncHotspotHit, syncVisits, syncMeasure, syncArea };
}
