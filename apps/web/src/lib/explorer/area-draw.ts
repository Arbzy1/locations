/**
 * Browser-local area selection on the Hotspots map: points in a circle or
 * polygon, and stats from the heatmap points already loaded. No coordinates are
 * sent to the server for this calculation.
 */

export type LatLon = { lat: number; lon: number };

export type CircleArea = {
  kind: "circle";
  center: LatLon;
  radiusMeters: number;
};

export type PolygonArea = {
  kind: "polygon";
  points: LatLon[];
};

export type DrawnArea = CircleArea | PolygonArea;

export type AreaStatPoint = {
  lat: number;
  lon: number;
  count: number;
  totalDurationMinutes?: number;
  uniqueDays?: number;
  dates?: readonly string[];
};

export type DrawnAreaStats = {
  visits: number;
  days: number;
  minutes: number;
  firstDate: string | null;
  lastDate: string | null;
  dates: string[];
};

export type AreaBounds = { minLat: number; maxLat: number; minLon: number; maxLon: number };

export const MIN_AREA_RADIUS_M = 10;
export const MAX_AREA_RADIUS_M = 100_000;
export const DEFAULT_AREA_RADIUS_M = 500;

const EARTH_RADIUS_M = 6_371_008.8;

export function isValidLatLon(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export function clampAreaRadius(radiusMeters: unknown): number {
  const value = typeof radiusMeters === "number" && Number.isFinite(radiusMeters) ? radiusMeters : DEFAULT_AREA_RADIUS_M;
  return Math.min(MAX_AREA_RADIUS_M, Math.max(MIN_AREA_RADIUS_M, value));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Great-circle distance in metres. */
export function distanceMeters(a: LatLon, b: LatLon): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLat = lat2 - lat1;
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point `distanceMeters` from `center` along a bearing in degrees clockwise from north. */
export function destinationPoint(center: LatLon, distanceMeters: number, bearingDegrees: number): LatLon {
  const lat1 = toRad(center.lat);
  const lon1 = toRad(center.lon);
  const angular = distanceMeters / EARTH_RADIUS_M;
  const bearing = toRad(bearingDegrees);
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) +
      Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: toDeg(lat2), lon: ((toDeg(lon2) + 540) % 360) - 180 };
}

/** Outline for drawing a circle; hit testing uses pointInCircle directly. */
export function circlePolygon(center: LatLon, radiusMeters: number, steps = 64): LatLon[] {
  const count = Math.max(8, Math.floor(steps));
  const radius = clampAreaRadius(radiusMeters);
  const points: LatLon[] = [];
  for (let i = 0; i < count; i++) {
    points.push(destinationPoint(center, radius, (360 * i) / count));
  }
  return points;
}

export function pointInCircle(point: LatLon, center: LatLon, radiusMeters: number): boolean {
  return distanceMeters(point, center) <= Math.max(0, radiusMeters);
}

function pointOnSegment(point: LatLon, a: LatLon, b: LatLon): boolean {
  const cross = (point.lon - a.lon) * (b.lat - a.lat) - (point.lat - a.lat) * (b.lon - a.lon);
  if (Math.abs(cross) > 1e-12) return false;
  const dot = (point.lon - a.lon) * (b.lon - a.lon) + (point.lat - a.lat) * (b.lat - a.lat);
  if (dot < -1e-12) return false;
  const len2 = (b.lon - a.lon) ** 2 + (b.lat - a.lat) ** 2;
  return dot <= len2 + 1e-12;
}

/** Ray casting in lat/lon; boundary points count as inside. */
export function pointInPolygon(point: LatLon, polygon: readonly LatLon[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[j];
    const b = polygon[i];
    if (pointOnSegment(point, a, b)) return true;
    if (a.lat > point.lat !== b.lat > point.lat) {
      const x = ((b.lon - a.lon) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lon;
      if (point.lon < x) inside = !inside;
    }
  }
  return inside;
}

export function areaBounds(area: DrawnArea): AreaBounds | null {
  if (area.kind === "circle") {
    const radius = clampAreaRadius(area.radiusMeters);
    const dLat = toDeg(radius / EARTH_RADIUS_M);
    const cosLat = Math.max(0.01, Math.cos(toRad(area.center.lat)));
    const dLon = dLat / cosLat;
    return {
      minLat: Math.max(-90, area.center.lat - dLat),
      maxLat: Math.min(90, area.center.lat + dLat),
      minLon: Math.max(-180, area.center.lon - dLon),
      maxLon: Math.min(180, area.center.lon + dLon),
    };
  }
  if (!area.points.length) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of area.points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  return { minLat, maxLat, minLon, maxLon };
}

export function areaContains(area: DrawnArea, point: LatLon): boolean {
  const bounds = areaBounds(area);
  if (!bounds) return false;
  if (
    point.lat < bounds.minLat ||
    point.lat > bounds.maxLat ||
    point.lon < bounds.minLon ||
    point.lon > bounds.maxLon
  ) {
    return false;
  }
  if (area.kind === "circle") return pointInCircle(point, area.center, area.radiusMeters);
  return pointInPolygon(point, area.points);
}

/** Stats from the heatmap cells already loaded; dates are unioned so days are distinct. */
export function computeDrawnAreaStats(
  points: readonly AreaStatPoint[],
  area: DrawnArea,
): DrawnAreaStats {
  let visits = 0;
  let minutes = 0;
  let fallbackDays = 0;
  const dates = new Set<string>();
  for (const point of points) {
    if (!areaContains(area, point)) continue;
    visits += Math.max(0, Number(point.count) || 0);
    minutes += Math.max(0, Number(point.totalDurationMinutes) || 0);
    if (point.dates?.length) {
      for (const date of point.dates) if (date) dates.add(date);
    } else if (point.uniqueDays) {
      fallbackDays = Math.max(fallbackDays, point.uniqueDays);
    }
  }
  const sortedDates = [...dates].sort();
  return {
    visits,
    days: sortedDates.length || fallbackDays,
    minutes: Math.round(minutes),
    firstDate: sortedDates[0] ?? null,
    lastDate: sortedDates.length ? sortedDates[sortedDates.length - 1] : null,
    dates: sortedDates,
  };
}

/** Ring of coordinates (lng, lat) for a MapLibre Polygon, closing the ring. */
export function areaPolygonRing(area: DrawnArea): [number, number][] {
  const points = area.kind === "circle" ? circlePolygon(area.center, area.radiusMeters) : area.points;
  if (points.length < 3) return [];
  const ring = points.map((p) => [p.lon, p.lat] as [number, number]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (!first || !last || first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
  return ring;
}
