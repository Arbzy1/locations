import { useEffect, useMemo, useState } from 'react';
import { loadMapPreferences, saveMapPreferences } from '../../../lib/map/mapPreferences';
import type { BasemapId } from '../../../lib/map/mapStyle';

/** Map display preferences, loaded once and persisted whenever any control changes. */
export function useMapPreferences() {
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

  return {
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
  };
}
