import type { ActivityDraft, DayStatsRow, JourneyModeFields, LivePoint, PathPoint, VisitDraft } from '@locations/db/pure';

/** A stored journey as /api/journeys/detect-input pages it out. */
export type DetectInputRow = {
  id: number;
  start: string;
  end: string;
  startLat: number;
  startLon: number;
  endLat: number;
  endLon: number;
  mode: string;
  googleMode: string | null;
  distanceMeters: number;
  path: PathPoint[] | null;
  hasDetail: boolean;
  hasRail: boolean;
  overridden: boolean;
};

export type ModeUpdate = { id: number } & JourneyModeFields;

/** Google's own trips, as sent to the finish step. */
export type MemoryInput = { start: string; end: string; distanceKm: number | null };

export type WorkerRequest =
  | { type: 'parse'; file: File }
  /** GPX, KML or KMZ files from other apps, imported together. */
  | { type: 'parse-gps'; files: File[] }
  | {
      type: 'aggregate';
      visits: Record<string, unknown>[];
      activities: Record<string, unknown>[];
      timezone: string | null;
    }
  | { type: 'detect'; rows: DetectInputRow[] }
  /** Phone points into each day's stays and journeys, ready to write. */
  | { type: 'live-days'; points: LivePoint[]; days: string[]; timezone: string; nowSec: number };

/** One day of phone points, worked out in the browser. */
export type LiveDayRows = {
  day: string;
  settled: boolean;
  open: boolean;
  carriedFrom: string | null;
  visits: VisitDraft[];
  activities: ActivityDraft[];
};

export type ParsedExport = {
  type: 'parsed';
  format: string;
  parsedCount: number;
  chosenPath: string | null;
  candidates: string[];
  visits: VisitDraft[];
  activities: ActivityDraft[];
  memories: MemoryInput[];
};

export type WorkerResponse =
  | ParsedExport
  | { type: 'aggregated'; dayStats: DayStatsRow[]; analytics: Record<string, unknown> }
  | { type: 'detected'; updates: ModeUpdate[]; checked: number }
  | { type: 'live-days'; days: LiveDayRows[] };
