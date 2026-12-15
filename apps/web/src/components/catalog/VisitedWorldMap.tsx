import { useEffect, useMemo, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../../lib/map/maplibreWorker';
import { useThemedMapStyle } from '../../hooks/useThemedMapStyle';
import { resolveCssColor } from '../../lib/map/journeyColors';
import type { Region } from '../../lib/explorer/area-stats';
import type { Square } from '../../lib/explorer/explored';

type Props = {
  countries: Region[];
  been: ReadonlySet<string>;
  passed: ReadonlySet<string>;
  squares: Square[];
};

/**
 * Countries you have been to (filled) and passed through (faint), and up close the
 * explored squares of about 1 km.
 */
export default function VisitedWorldMap({ countries, been, passed, squares }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const style = useThemedMapStyle();

  const shapes = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: countries
        .filter((c) => been.has(c.code) || passed.has(c.code))
        .map((c) => ({
          type: 'Feature' as const,
          properties: { name: c.name, been: been.has(c.code) ? 1 : 0 },
          geometry: { type: 'MultiPolygon' as const, coordinates: c.polygons },
        })),
    }),
    [countries, been, passed],
  );

  const squareShapes = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: squares.map(([s, w, n, e]) => ({
        type: 'Feature' as const,
        properties: {},
        geometry: { type: 'Polygon' as const, coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
      })),
    }),
    [squares],
  );

  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({
      container: box.current,
      style,
      center: [0, 30],
      zoom: 0.8,
      attributionControl: { compact: true },
      renderWorldCopies: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const accent = resolveCssColor('var(--accent)', 'rgb(76, 154, 255)');
    map.on('load', () => {
      map.addSource('countries', { type: 'geojson', data: shapes });
      map.addLayer({
        id: 'countries-fill',
        type: 'fill',
        source: 'countries',
        paint: {
          'fill-color': accent,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4, ['case', ['==', ['get', 'been'], 1], 0.45, 0.15], 7, 0.06],
        },
      });
      map.addLayer({
        id: 'countries-line',
        type: 'line',
        source: 'countries',
        paint: { 'line-color': accent, 'line-width': 1, 'line-opacity': 0.8 },
      });
      map.addSource('squares', { type: 'geojson', data: squareShapes });
      map.addLayer({
        id: 'squares-fill',
        type: 'fill',
        source: 'squares',
        minzoom: 5,
        paint: { 'fill-color': accent, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0, 7, 0.55] },
      });
    });
    // Frame the countries you have stayed in, or the world when there are none.
    const framed = countries.filter((c) => been.has(c.code));
    if (framed.length) {
      const b = new maplibregl.LngLatBounds();
      for (const c of framed) {
        b.extend([c.bbox[0], c.bbox[1]]);
        b.extend([c.bbox[2], c.bbox[3]]);
      }
      map.fitBounds(b, { padding: 30, maxZoom: 5, duration: 0 });
    }
    return () => map.remove();
  }, [shapes, squareShapes, countries, been, style]);

  return (
    <div
      ref={box}
      className="h-[360px] w-full overflow-hidden rounded-xl border border-border md:h-[440px]"
      role="region"
      aria-label={`World map: ${been.size} countries visited, ${passed.size} passed through`}
    />
  );
}
