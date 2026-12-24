import type { Activity, Connector, HeatmapPoint, HotspotLabel, LineVariant, MapFocusTarget, RouteLine, Visit } from '../../../types';
import type { PhotoPin } from '../../../lib/map/mapMarkers';
import type { DrawnArea } from '../../../lib/explorer/area-draw';

export type FC = {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id?: number | string;
    properties: Record<string, unknown>;
    geometry:
      | { type: 'Point'; coordinates: [number, number] }
      | { type: 'LineString'; coordinates: [number, number][] }
      | { type: 'Polygon'; coordinates: [number, number][][] }
      | { type: 'MultiPolygon'; coordinates: number[][][][] };
  }>;
};

export type AreaMode = 'circle' | 'polygon' | null;

export type HeatmapLayerSpec = {
  id: string;
  points: HeatmapPoint[];
  colorToken?: string | null;
};

export interface MapHandle {
  flyToVisit: (visit: Visit) => void;
  flyToActivity: (activity: Activity) => void;
  invalidateSize: () => void;
}

export interface MapProps {
  visits?: Visit[];
  activities?: Activity[];
  connectors?: Connector[];
  heatmapPoints?: HeatmapPoint[];
  heatmapLayers?: HeatmapLayerSpec[];
  sourceColors?: Record<string, string>;
  hotspotLabels?: HotspotLabel[];
  areaMarkers?: { lat: number; lon: number; label: string; visits: number }[];
  corridorLines?: { from: [number, number]; to: [number, number]; count: number }[];
  homeWorkPins?: { kind: 'home' | 'work'; lat: number; lon: number; label: string }[];
  /** Day View: photos from the device, placed by their GPS or the timeline (never uploaded). */
  photoPins?: PhotoPin[];
  compact?: boolean;
  /** Hide the overview minimap when the page puts its own control in the bottom-left corner. */
  hideMiniMap?: boolean;
  /** Offer the "Where you've been" layer (visited countries and UK councils) in Layers. */
  visitedLayer?: boolean;
  center?: [number, number];
  zoom?: number;
  focusTarget?: MapFocusTarget | null;
  sizeSignal?: number;
  playhead?: { lat: number; lon: number } | null;
  followPlayhead?: boolean;
  dayDate?: string;
  /** Which line to draw per journey: best (GPS road route), recorded GPS, or OSRM predicted. */
  lineVariant?: LineVariant;
  /** Period view: many journeys as recorded, coloured by mode. */
  routeLines?: RouteLine[];
  hiddenModes?: string[];
  /** Hotspots: called when a hotspot cell is tapped (zoomed in). */
  onHotspotSelect?: (point: HeatmapPoint) => void;
  selectedHotspot?: { lat: number; lon: number } | null;
  /** Day View: the journey in focus (its start time); the others fade back. */
  focusedJourney?: string | null;
  onFocusJourney?: (start: string | null) => void;
  /** Browser-local drawn area for Hotspots stats. */
  areaSelection?: DrawnArea | null;
  areaMode?: AreaMode;
  onAreaSelectionChange?: (area: DrawnArea | null) => void;
  onAreaModeChange?: (mode: AreaMode) => void;
}
