import { useRef } from 'react';
import type { Marker } from 'maplibre-gl';
import type { DrawnArea } from '../../../lib/explorer/area-draw';
import type { AreaMode } from './mapTypes';
import { useLatest } from './mapShared';

/** Latest-value refs and handle markers for the drawn-area overlay. */
export function useMapAreaState({
  areaSelection,
  areaMode,
  onAreaSelectionChange,
  onAreaModeChange,
}: {
  areaSelection: DrawnArea | null;
  areaMode: AreaMode;
  onAreaSelectionChange?: (area: DrawnArea | null) => void;
  onAreaModeChange?: (mode: AreaMode) => void;
}) {
  const areaModeRef = useLatest(areaMode);
  const areaSelectionRef = useLatest(areaSelection);
  const onAreaSelectionChangeRef = useLatest(onAreaSelectionChange);
  const onAreaModeChangeRef = useLatest(onAreaModeChange);
  const areaHandleMarkersRef = useRef<Marker[]>([]);
  return {
    areaModeRef,
    areaSelectionRef,
    onAreaSelectionChangeRef,
    onAreaModeChangeRef,
    areaHandleMarkersRef,
  };
}
