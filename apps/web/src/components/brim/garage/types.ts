export function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Something went wrong. Try again.";
}

export type Vehicle = {
  id: string;
  nickname?: string;
  propulsion: string;
  kind?: string;
  year?: number;
  euro_status?: string;
  euro_status_source?: "dvla" | "derived";
  make?: string;
  model?: string;
  official_consumption?: number;
  official_unit?: string;
  official_cycle?: string;
  user_entered_consumption?: number;
  user_entered_unit?: string;
  tank_litres?: number;
  battery_kwh_usable?: number;
  has_heat_pump?: boolean;
  is_default?: boolean;
  vrm?: string;
};

export type FillUp = {
  id: string;
  odometerMiles: number;
  quantity: number;
  unit: "litres" | "kwh";
  pricePence: number;
  brim: boolean;
  occurredAt: string;
  note?: string;
  stationId?: string;
  stationName?: string;
};

export type NearbyFillStation = { id: string; name: string };

export type Calibration = {
  sampleCount: number;
  value?: number;
  unit?: string;
  confidence: string;
};

export type Tariff = {
  id: string;
  kind: "home" | "public";
  pence_per_kwh: number;
  is_default: boolean;
  offpeak_pence?: number;
  offpeak_window?: string;
  network?: string;
};

export type ZoneComplianceRow = {
  id: string;
  name: string;
  kind: string;
  verdict: "not_charged" | "charged" | "restricted" | "unknown";
  euroStatusSource: string;
  derived: boolean;
  operatorUrl: string;
  chargePence?: number;
  cazClass?: string;
  caveat?: string;
};

export function vehicleTitle(v: Vehicle): string {
  return v.nickname?.trim() || [v.make, v.model].filter(Boolean).join(" ").trim() || v.propulsion;
}

export type EconomyUnit = "mpg" | "l/100km" | "mi/kWh" | "kWh/100km";
