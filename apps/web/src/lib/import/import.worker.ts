/// <reference lib="webworker" />
/**
 * Off-main-thread Timeline work: unzip, parse and aggregate. Runs the same code the
 * server and CLI use (@locations/db/pure) so results match, without freezing the page
 * on large exports.
 */
import {
  applyModeDetection,
  computeTenantAggregates,
  detectedModeFields,
  journeyPoints,
  loadRailIndex,
  parseGpsFiles,
  liveDayResults,
  parseTimelineRecords,
  readTimelineExport,
  readTimelineExportStream,
  type ActivityRow,
  type DetectableJourney,
  type RailCoverage,
  type RailIndex,
  type RailTile,
  type VisitRow,
} from '@locations/db/pure';
import type { LiveDayRows, ModeUpdate, WorkerRequest, WorkerResponse } from './import-types';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

/** Static OpenStreetMap rail tiles (scripts/rail), served from /assets without the Worker. */
const RAIL_BASE = '/assets/rail/v1';
let coverage: Promise<RailCoverage | null> | null = null;
const tileCache = new Map<string, Promise<RailTile | null>>();

function railCoverage(): Promise<RailCoverage | null> {
  coverage ??= fetch(`${RAIL_BASE}/index.json`)
    .then((r) => (r.ok ? (r.json() as Promise<RailCoverage>) : null))
    .catch(() => null);
  return coverage;
}

function railTile(z: number, key: string): Promise<RailTile | null> {
  let tile = tileCache.get(key);
  if (!tile) {
    tile = fetch(`${RAIL_BASE}/${z}/${key}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<RailTile>) : null))
      .catch(() => null);
    tileCache.set(key, tile);
  }
  return tile;
}

/** Rail lines near these journeys, or null when the rail map is unavailable (speed checks only). */
async function railFor(rows: DetectableJourney[]): Promise<RailIndex | null> {
  const cov = await railCoverage();
  return cov ? loadRailIndex(cov, journeyPoints(rows), (key) => railTile(cov.z, key)) : null;
}

/**
 * Plain JSON exports stream in slices (issue #104): the file is never held
 * whole, so a multi-year Records.json cannot hit the string size limit.
 * Zips keep the capped whole-file path (uncompressed cap in takeout-zip.ts).
 */
async function parseExportFile(file: File) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isZip =
    file.name.toLowerCase().endsWith('.zip') ||
    (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07));
  if (isZip) return readTimelineExport(file.name, await file.arrayBuffer());
  async function* textChunks(): AsyncGenerator<string> {
    if (typeof file.stream === 'function' && typeof TextDecoderStream !== 'undefined') {
      const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) yield value;
      }
      return;
    }
    const decoder = new TextDecoder();
    const SLICE = 4 * 1024 * 1024;
    for (let offset = 0; offset < file.size; offset += SLICE) {
      const bytes = await file.slice(offset, offset + SLICE).arrayBuffer();
      const text = decoder.decode(bytes, { stream: offset + SLICE < file.size });
      if (text) yield text;
    }
  }
  return readTimelineExportStream(textChunks());
}

async function handle(req: WorkerRequest): Promise<WorkerResponse> {
  if (req.type === 'parse-gps') {
    const files = await Promise.all(req.files.map(async (f) => ({ name: f.name, bytes: await f.arrayBuffer() })));
    const { format, fixCount, parsed } = await parseGpsFiles(files);
    const activities = applyModeDetection(parsed.activities, await railFor(parsed.activities));
    return {
      type: 'parsed',
      format,
      parsedCount: fixCount,
      chosenPath: null,
      candidates: req.files.map((f) => f.name),
      visits: parsed.visits,
      activities,
      memories: [],
    };
  }
  if (req.type === 'parse') {
    const { format, parsedCount, chosenPath, candidates, parsed } = await parseExportFile(req.file);
    // Trains Google labelled as driving (and similar): fixed before upload.
    const activities = applyModeDetection(parsed.activities, await railFor(parsed.activities));
    return {
      type: 'parsed',
      format,
      parsedCount,
      chosenPath,
      candidates,
      visits: parsed.visits,
      activities,
      memories: (parsed.memories ?? []).map((m) => ({ start: m.start, end: m.end, distanceKm: m.distanceKm })),
    };
  }
  if (req.type === 'live-days') {
    const results = liveDayResults(req.points, { days: req.days, timeZone: req.timezone, nowSec: req.nowSec });
    // Same path as GPX files: records into stays and journeys, then trains fixed on the rail map.
    const parsed = results.map((r) => ({ r, rows: parseTimelineRecords(r.records) }));
    const journeys = parsed.flatMap((p) => p.rows.activities);
    const rail = journeys.length ? await railFor(journeys) : null;
    const days: LiveDayRows[] = parsed.map(({ r, rows }) => ({
      day: r.day,
      settled: r.settled,
      open: r.open,
      carriedFrom: r.carriedFrom,
      visits: rows.visits.filter((v) => v.date === r.day),
      activities: applyModeDetection(rows.activities, rail).filter((a) => a.date === r.day),
    }));
    return { type: 'live-days', days };
  }
  if (req.type === 'detect') {
    const rows = req.rows.filter((r) => !r.overridden);
    const rail = await railFor(rows);
    const updates: ModeUpdate[] = [];
    for (const r of rows) {
      const next = detectedModeFields(r, rail);
      // Send only rows that change: a new mode, or detail / rail line to set or clear.
      const changed =
        next.mode !== r.mode ||
        next.googleMode !== (r.googleMode ?? null) ||
        next.modeDetail !== null ||
        next.railGeometry !== null ||
        next.measuredDistanceM !== null ||
        r.hasDetail ||
        r.hasRail;
      if (changed) updates.push({ id: r.id, ...next });
    }
    return { type: 'detected', updates, checked: rows.length };
  }
  const result = computeTenantAggregates(
    'self',
    req.visits as VisitRow[],
    req.activities.map((a) => ({ ...a, path: null })) as ActivityRow[],
    req.timezone,
  );
  return { type: 'aggregated', dayStats: result.dayStats, analytics: result.analytics };
}

ctx.onmessage = (event: MessageEvent<WorkerRequest & { id: number }>) => {
  const { id, ...req } = event.data;
  handle(req as WorkerRequest).then(
    (res) => ctx.postMessage({ id, ok: true, res }),
    (err: unknown) => ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) }),
  );
};
