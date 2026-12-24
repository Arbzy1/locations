import { useCallback } from 'react';
import { maplibregl } from '../../../lib/map/maplibre';
import type { GeoJSONSource, Map as MLMap, Marker } from 'maplibre-gl';
import type { Dispatch, SetStateAction } from 'react';
import type { HeatmapPoint } from '../../../types';
import { spiderfyOffsets } from '../../../lib/map/mapSpiderfy';
import { clearMarkers, reducedMotion, zoomBand } from './mapShared';
import type { MeasurePoint } from './useMapMeasure';
import type { DrawnArea } from '../../../lib/explorer/area-draw';
import type { AreaMode } from './mapTypes';

type BindClicksArgs = {
  showPopup: (lngLat: [number, number], html: string) => void;
  hitPointsRef: { current: HeatmapPoint[] };
  measureRef: { current: boolean };
  onHotspotSelectRef: { current: ((point: HeatmapPoint) => void) | undefined };
  syncMarkersRef: { current: (map: MLMap) => void };
  focusJourneyRef: { current: (start: string | null) => void };
  overlayReady: { current: boolean };
  markerZoomBandRef: { current: number };
  spiderMarkersRef: { current: Marker[] };
  visitPopupById: { current: Map<string, string> };
  setMeasurePts: Dispatch<SetStateAction<MeasurePoint[]>>;
  setZoomLevel: Dispatch<SetStateAction<number>>;
  areaModeRef: { current: AreaMode };
  areaSelectionRef: { current: DrawnArea | null };
  onAreaSelectionChangeRef: { current: ((area: DrawnArea | null) => void) | undefined };
  onAreaModeChangeRef: { current: ((mode: AreaMode) => void) | undefined };
};

/** Wire map clicks, hover cursors, cluster expansion and zoom-marker thresholds. */
export function useMapBindClicks({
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
  areaModeRef,
  areaSelectionRef,
  onAreaSelectionChangeRef,
  onAreaModeChangeRef,
}: BindClicksArgs) {
  return useCallback(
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
        if (overlayReady.current && zoomBand(map.getZoom()) !== markerZoomBandRef.current) {
          syncMarkersRef.current(map);
        }
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showPopup, hitPointsRef, measureRef, onHotspotSelectRef, syncMarkersRef, focusJourneyRef, areaModeRef, areaSelectionRef, onAreaSelectionChangeRef, onAreaModeChangeRef],
  );
}
