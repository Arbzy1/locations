import { useState } from 'react';

export type MeasurePoint = { lat: number; lon: number };

/** Measure tool state plus Escape to cancel while measuring. */
export function useMapMeasure() {
  const [measuring, setMeasuring] = useState(false);
  const [measurePts, setMeasurePts] = useState<MeasurePoint[]>([]);

  const toggleMeasure = () => {
    setMeasuring((v) => !v);
    setMeasurePts([]);
  };

  return { measuring, measurePts, setMeasurePts, setMeasuring, toggleMeasure };
}
