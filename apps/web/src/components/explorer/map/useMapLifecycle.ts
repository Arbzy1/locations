import { useEffect, useImperativeHandle, useRef, type ForwardedRef } from 'react';
import { maplibregl } from '../../../lib/map/maplibre';
import type { Map as MLMap, Marker, PositionAnchor, Popup, StyleSpecification } from 'maplibre-gl';
import type { Activity, MapFocusTarget, Visit } from '../../../types';
import { extendBounds, toLngLat } from '../../../lib/map/mapGeometry';
import type { AreaMode, MapHandle } from './mapTypes';
import { clampAreaRadius, destinationPoint, distanceMeters, type DrawnArea } from '../../../lib/explorer/area-draw';
import { heatIntensity, reducedMotion, useLatest, useOverlayGroup } from './mapShared';
import type { MeasurePoint } from './useMapMeasure';

type LifecycleArgs = {
  mapRef: { current: MLMap | null };
  miniRef: { current: HTMLDivElement | null };
  hostRef: { current: HTMLDivElement | null };
  overlayReadyRef: { current: boolean };
  playheadMarkerRef: { current: Marker | null };
  markersRef: { current: Marker[] };
  spiderMarkersRef: { current: Marker[] };
  popupRef: { current: Popup | null };
  styleSpec: string | StyleSpecification;
  styleKey: string;
  compact: boolean;
  center: [number, number];
  zoom: number;
  followPlayhead: boolean;
  dataBounds: ReturnType<typeof extendBounds>;
  boundsKey: string;
  buildings3d: boolean;
  hasVectorStyle: boolean;
  apply3d: (map: MLMap, on: boolean) => void;
  bindClicks: (map: MLMap) => void;
  syncOverlays: (map: MLMap) => void;
  syncVisited: (map: MLMap) => void;
  syncHeat: (map: MLMap) => void;
  syncAreas: (map: MLMap) => void;
  syncActivities: (map: MLMap) => void;
  syncPeriod: (map: MLMap) => void;
  syncHotspotHit: (map: MLMap) => void;
  syncVisits: (map: MLMap) => void;
  syncMeasure: (map: MLMap) => void;
  syncArea: (map: MLMap) => void;
  syncMarkers: (map: MLMap) => void;
  areaSelection: DrawnArea | null;
  areaMode: AreaMode;
  areaSelectionRef: { current: DrawnArea | null };
  onAreaSelectionChangeRef: { current: ((area: DrawnArea | null) => void) | undefined };
  areaHandleMarkersRef: { current: Marker[] };
  intensityPct: number;
  opacityPct: number;
  sizeSignal: number;
  sheetOpen: boolean;
  focusTarget: MapFocusTarget | null;
  playhead: { lat: number; lon: number } | null;
  measuring: boolean;
  setMeasuring: (value: boolean) => void;
  setMeasurePts: (value: MeasurePoint[] | ((prev: MeasurePoint[]) => MeasurePoint[])) => void;
  hideMiniMap: boolean;
  isDesktop: boolean;
  ref: ForwardedRef<MapHandle>;
  focusJourney: (start: string | null) => void;
  htmlMarker: (html: string, anchor?: PositionAnchor) => Marker;
};

/** All map effects in their original order: creation, styles, overlay groups, camera and minimap. */
export function useMapLifecycle({
  mapRef,
  miniRef,
  hostRef,
  overlayReadyRef,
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
  areaSelectionRef,
  onAreaSelectionChangeRef,
  areaHandleMarkersRef,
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
}: LifecycleArgs) {
  const miniMapRef = useRef<MLMap | null>(null);
  const syncOverlaysRef = useLatest(syncOverlays);
  const apply3dRef = useLatest(apply3d);
  const dataBoundsRef = useLatest(dataBounds);
  const buildings3dRef = useLatest(buildings3d);
  const hasVectorRef = useLatest(hasVectorStyle);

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
      overlayReadyRef.current = false;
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
      overlayReadyRef.current = false;
      syncOverlaysRef.current(map);
      if (hasVectorRef.current) apply3dRef.current(map, buildings3dRef.current);
    });
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      popupRef.current?.remove();
      markersList.forEach((m) => m.remove());
      markersList.length = 0;
      spiderList.forEach((m) => m.remove());
      spiderList.length = 0;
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
    overlayReadyRef.current = false;
    map.setStyle(styleSpec);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleKey, styleSpec]);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaMode, styleKey]);

  // One effect per overlay group, so a slider, a selection or new day data re-runs
  // only the group it feeds instead of rebuilding every source and marker.
  useOverlayGroup(mapRef, overlayReadyRef, syncVisited);
  useOverlayGroup(mapRef, overlayReadyRef, syncHeat);
  useOverlayGroup(mapRef, overlayReadyRef, syncAreas);
  useOverlayGroup(mapRef, overlayReadyRef, syncActivities);
  useOverlayGroup(mapRef, overlayReadyRef, syncPeriod);
  useOverlayGroup(mapRef, overlayReadyRef, syncHotspotHit);
  useOverlayGroup(mapRef, overlayReadyRef, syncVisits);
  useOverlayGroup(mapRef, overlayReadyRef, syncMeasure);
  useOverlayGroup(mapRef, overlayReadyRef, syncArea);
  useOverlayGroup(mapRef, overlayReadyRef, syncMarkers);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !overlayReadyRef.current) return;
    for (const layer of map.getStyle().layers ?? []) {
      if (layer.type !== 'heatmap' || !layer.id.startsWith('loc-heat')) continue;
      map.setPaintProperty(layer.id, 'heatmap-intensity', heatIntensity(intensityPct));
      map.setPaintProperty(layer.id, 'heatmap-opacity', opacityPct / 100);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intensityPct, opacityPct]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !hasVectorStyle || !map.isStyleLoaded()) return;
    apply3d(map, buildings3d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply3d, buildings3d, hasVectorStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const id = window.setTimeout(() => map.resize(), 50);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizeSignal, sheetOpen]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onResize = () => map.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const followRef = useLatest(followPlayhead);
  // Refit when the data's extent (or amount) changes.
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      playheadMarkerRef.current = htmlMarker('<div class="mm-playback"></div>').setLngLat(lngLat);
      playheadMarkerRef.current.addTo(map);
    } else {
      playheadMarkerRef.current.setLngLat(lngLat);
    }
    if (followPlayhead) {
      const reduce = reducedMotion();
      if (reduce) map.jumpTo({ center: lngLat });
      else map.easeTo({ center: lngLat, duration: 200 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
}
