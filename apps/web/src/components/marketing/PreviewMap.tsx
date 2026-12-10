import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../../lib/map/maplibreWorker';
import { useThemedMapStyle } from '../../hooks/useThemedMapStyle';
import { resolveCssColor } from '../../lib/map/journeyColors';

/** Where you spent time, as a heatmap that turns into dots up close. */
export default function PreviewMap({ spots }: { spots: [number, number, number][] }) {
  const box = useRef<HTMLDivElement>(null);
  const style = useThemedMapStyle();

  useEffect(() => {
    if (!box.current || !spots.length) return;
    const map = new maplibregl.Map({ container: box.current, style, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const accent = resolveCssColor('var(--accent)', 'rgb(76, 154, 255)');
    map.on('load', () => {
      map.addSource('spots', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: spots.map(([lon, lat, n]) => ({
            type: 'Feature',
            properties: { n },
            geometry: { type: 'Point', coordinates: [lon, lat] },
          })),
        },
      });
      map.addLayer({
        id: 'heat',
        type: 'heatmap',
        source: 'spots',
        maxzoom: 14,
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['get', 'n'], 1, 0.3, 50, 1],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 2, 6, 12, 22],
          'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0.85, 14, 0],
        },
      });
      map.addLayer({
        id: 'dots',
        type: 'circle',
        source: 'spots',
        minzoom: 11,
        paint: {
          'circle-color': accent,
          'circle-radius': ['interpolate', ['linear'], ['get', 'n'], 1, 3, 50, 9],
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 0, 13, 0.8],
          'circle-stroke-width': 1,
          'circle-stroke-color': '#fff',
        },
      });
    });
    // Fit the busiest places so one trip abroad does not zoom the map out to the world.
    const core = spots.slice(0, Math.max(50, Math.ceil(spots.length * 0.8)));
    const bounds = new maplibregl.LngLatBounds();
    for (const [lon, lat] of core) bounds.extend([lon, lat]);
    map.fitBounds(bounds, { padding: 40, maxZoom: 13, duration: 0 });
    return () => map.remove();
  }, [spots, style]);

  return <div ref={box} className="h-[420px] w-full overflow-hidden rounded-xl border border-border" role="img" aria-label="Map of where you spent time" />;
}
