import type { Place } from "../../../lib/brim/estimate/types";

export type Tariff = {
  id: string;
  kind?: "home" | "public";
  pence_per_kwh: number;
  is_default: boolean;
  offpeak_pence?: number;
  offpeak_window?: string;
  network?: string;
};

export type ChargeLine = {
  id: string;
  kind: "toll" | "zone_charge" | "restriction";
  name: string;
  pence: number;
  operatorUrl?: string;
  note?: string;
};

export type EnergyShape = {
  litres?: { point: number; low?: number; high?: number };
  kwh?: { battery: number; grid: number; low?: number; high?: number };
  arrivalStateOfCharge?: {
    percent: number;
    verdict: "comfortable" | "tight" | "insufficient";
    shortfallKwh?: number;
  };
};

export type EstimateAlternative = {
  id: string;
  label: string;
  distanceMeters: number;
  durationSeconds: number;
  durationTrafficSeconds?: number;
  encodedPolyline: string;
  costPence: number;
  totalPence?: { point: number; low: number; high: number };
  energyPence?: { point: number; low?: number; high?: number };
  chargesPence?: number;
  charges?: ChargeLine[];
  co2Kg?: number;
  energy?: EnergyShape;
};

export type Estimate = {
  cost: {
    totalPence: { point: number; low: number; high: number };
    energyPence: { point: number; low?: number; high?: number };
    chargesPence: number;
  };
  consumption: { label: string; display: string; value?: number; unit?: string };
  reasons: string[];
  warnings: Array<{ code?: string; message: string; severity?: "info" | "warning" | "blocking" }>;
  energy: EnergyShape;
  co2Kg?: number;
  hmrc?: {
    approvedPence: number;
    deltaPence?: number;
    ytdMiles: number;
    passengerPence?: number;
    crossedThreshold: boolean;
  };
  distanceMeters: number;
  durationSeconds: number;
  charges: ChargeLine[];
  encodedPolyline?: string;
  origin?: Place;
  destination?: Place;
  waypoints?: Place[];
  roundTrip?: boolean;
  routeLabel?: string;
  durationTrafficSeconds?: number;
  price?: {
    pence: number;
    unit: "ppl" | "p/kWh";
    source: string;
    stationId?: string;
    observedAt: string;
  };
  cheapestFill?: {
    litresToFill: number;
    baseline: { source: string; label: string };
    stations: Array<{
      stationId: string;
      name: string;
      lat: number;
      lng: number;
      pence: number;
      observedAt: string;
      detourKm: number;
      savingPence: number;
      brand?: string;
      openingHours?: string;
    }>;
  };
  alternatives?: EstimateAlternative[];
};

export type ZoneOverlayRow = {
  id: string;
  name: string;
  kind?: string;
  geojson: unknown;
};

export type NearbyStation = {
  id: string;
  lat: number;
  lng: number;
  name: string;
  brand?: string;
  pence?: number;
};

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export const toLocalDatetimeInput = (date: Date): string => {
  const copy = new Date(date.getTime());
  copy.setMinutes(copy.getMinutes() - copy.getTimezoneOffset());
  return copy.toISOString().slice(0, 16);
};

export const nowLocal = () => toLocalDatetimeInput(new Date());

export function formatRouteLabel(raw: string | undefined): string | null {
  if (!raw) return null;
  if (raw === "DEFAULT_ROUTE") return "Fastest route";
  if (raw === "DEFAULT_ROUTE_ALTERNATE") return "Alternative route";
  if (raw === "FUEL_EFFICIENT") return "Fuel-efficient route";
  return raw;
}

export function priceSourceLabel(source: string): string {
  if (source === "national-median") return "National median";
  if (source === "home-area-median") return "Near your start";
  if (source === "cheapest-on-route") return "Cheapest fill on this route";
  if (source === "user-picked-station") return "Selected forecourt";
  if (source === "hardcoded-fallback") return "Price data unavailable";
  if (source === "user-tariff") return "Your tariff";
  if (source === "network-table") return "Public network table";
  return source;
}

export function formatObservedAt(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "updated just now";
  const min = Math.round(ms / 60_000);
  if (min < 1) return "updated just now";
  if (min < 60) return `updated ${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 36) return `updated ${hr} h ago`;
  return `updated ${Math.round(hr / 24)} d ago`;
}
