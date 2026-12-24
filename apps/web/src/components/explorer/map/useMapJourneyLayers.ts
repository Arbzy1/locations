import { useCallback } from 'react';
import type { Marker, Map as MLMap, PositionAnchor } from 'maplibre-gl';
import type { Activity, HotspotLabel, LineVariant, RouteLine, Visit } from '../../../types';
import { MODE_COLORS, MODE_LABELS } from '../../../types';
import { dashClass, getArrowPoints, lineCoords, pointAlong, toLngLat } from '../../../lib/map/mapGeometry';
import { journeyColor } from '../../../lib/map/journeyColors';
import { journeyPieces } from '../../../lib/map/journeyPieces';
import {
  arrowHtml,
  gpsFixPopupHtml,
  homeWorkPinHtml,
  homeWorkPopupHtml,
  hotspotLabelHtml,
  journeyBadgeHtml,
  journeyLabelHtml,
  photoMarkerHtml,
  photoPopupHtml,
  stopLabelHtml,
  stopNumberHtml,
  type PhotoPin,
} from '../../../lib/map/mapMarkers';
import { activityPopupHtml, routeLinePopupHtml } from '../../../lib/map/mapPopups';
import { clearMarkers, cssToken, drawnPositions, ensureLayer, literalColor, upsertSource, zoomBand } from './mapShared';
import { formatDuration, formatTime } from '../../../utils/format';

type JourneyLayerArgs = {
  pointsMode: boolean;
  lineVariant: LineVariant;
  sortedActivities: Activity[];
  totalJourneys: number;
  coloring: 'mode' | 'journey';
  sourceColors?: Record<string, string>;
  focusedStart: string | null;
  hiddenDayModes: string[];
  routeLines: RouteLine[];
  hiddenModes: string[];
  unit: 'mi' | 'km';
  timezone: string | null | undefined;
  theme: string;
  mood: string;
  homeWorkPins: { kind: 'home' | 'work'; lat: number; lon: number; label: string }[];
  photoPins: PhotoPin[];
  hotspotLabels: HotspotLabel[];
  visits: Visit[];
  compact: boolean;
  htmlMarker: (html: string, anchor?: PositionAnchor) => Marker;
  showPopup: (lngLat: [number, number], html: string) => void;
  focusJourneyRef: { current: (start: string | null) => void };
  markersRef: { current: Marker[] };
  markerZoomBandRef: { current: number };
};

/** Journey lines, period route lines and HTML map markers. */
export function useMapJourneyLayers({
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
}: JourneyLayerArgs) {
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

      markerZoomBandRef.current = zoomBand(z);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [homeWorkPins, photoPins, hotspotLabels, visits, pointsMode, lineVariant, compact, sortedActivities, sourceColors, totalJourneys, coloring, focusedStart, hiddenDayModes, unit, timezone, showPopup, focusJourneyRef, theme, mood],
  );

  return { syncActivities, syncPeriod, syncMarkers };
}
