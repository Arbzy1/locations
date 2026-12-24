import { useEffect, useMemo, useRef } from "react";
import { api, asList } from "../../../lib/brim/api";
import { readLastEstimate } from "../../../lib/brim/estimate/last-estimate";
import type { EvNetworkRow, Health, Place, Propulsion, SavedPlace, Vehicle } from "../../../lib/brim/estimate/types";
import type { Estimate, Tariff, ZoneOverlayRow } from "./estimate-types";
import { toLocalDatetimeInput } from "./estimate-types";
import type { EstimateResultState, TripFormState, VehicleFormState } from "./useEstimateState";

type EffectsArgs = {
  userId: string | undefined;
  trip: TripFormState;
  vehicle: VehicleFormState;
  result: EstimateResultState;
  effectivePropulsion: Propulsion;
  selectedVehicle: Vehicle | undefined;
  savedBev: boolean;
  savedElectric: boolean;
  electricTrip: boolean;
  runMapsRef: { current: (url: string) => Promise<void> };
};

/** Data loading, restore and synchronisation effects for the estimate view. */
export function useEstimateEffects({
  userId,
  trip,
  vehicle,
  result,
  effectivePropulsion,
  selectedVehicle,
  savedBev,
  savedElectric,
  electricTrip,
  runMapsRef,
}: EffectsArgs) {
  const {
    originPin,
    setOrigin,
    setDestination,
    setOriginPin,
    setDestPin,
    setViaDrafts,
    setRoundTrip,
    setDepartsAt,
    setSelectedRouteId,
    setComposerOpen,
    setMaps,
  } = trip;
  const {
    fuelGrade,
    vehicleId,
    setFuelGrade,
    setVehicleId,
    setPropulsion,
    setVehicles,
    setPlaces,
    setHomePence,
    setPublicPence,
    setOffpeakPence,
    setOffpeakWindow,
    setHasHeatPump,
    setEvNetworks,
    setNationalMedians,
    setZoneOverlays,
  } = vehicle;
  const {
    estimate,
    fillOpen,
    setFillUnit,
    setFillStationId,
    setNearbyStations,
    setPlay,
    setPlayEngaged,
    setHealth,
    setEstimate,
    setStale,
    stationId,
  } = result;
  const restoredForUser = useRef<string | null>(null);

  // Keep fuelGrade compatible whenever effectivePropulsion changes between diesel and petrol/hybrid/phev
  useEffect(() => {
    if (effectivePropulsion === "diesel") {
      setFuelGrade((cur) => (cur === "B7" || cur === "SDV" ? cur : "B7"));
    } else if (effectivePropulsion !== "bev") {
      setFuelGrade((cur) => (cur === "E10" || cur === "E5" || cur === "LPG" ? cur : "E10"));
    }
  }, [effectivePropulsion, setFuelGrade]);

  useEffect(() => {
    if (!electricTrip) return;
    setPlay(null);
    setPlayEngaged(false);
  }, [electricTrip, setPlay, setPlayEngaged]);

  const fillStations = useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    for (const s of result.nearbyStations ?? []) {
      byId.set(s.id, { id: s.id, name: s.brand ? `${s.brand} ? ${s.name}` : s.name });
    }
    for (const s of estimate?.cheapestFill?.stations ?? []) {
      byId.set(s.stationId, {
        id: s.stationId,
        name: s.brand ? `${s.brand} ? ${s.name}` : s.name,
      });
    }
    return [...byId.values()];
  }, [result.nearbyStations, estimate?.cheapestFill]);

  useEffect(() => {
    if (!fillOpen) return;
    setFillUnit(savedBev ? "kwh" : "litres");
    setFillStationId(stationId && fillStations.some((s) => s.id === stationId) ? stationId : "none");
  }, [fillOpen, savedBev, stationId, fillStations, setFillUnit, setFillStationId]);

  useEffect(() => {
    if (!savedElectric || vehicleId === "inline") return;
    void api<{ tariffs: Tariff[] }>(`/api/brim/vehicles/${vehicleId}/tariffs`)
      .then((r) => {
        const tariffs = asList(r.tariffs);
        const home =
          tariffs.find((t) => t.kind !== "public" && t.is_default) ??
          tariffs.find((t) => t.kind !== "public");
        if (home) {
          setHomePence(String(home.pence_per_kwh));
          setOffpeakPence(home.offpeak_pence !== undefined ? String(home.offpeak_pence) : "");
          setOffpeakWindow(home.offpeak_window ?? "");
        }
        const pub = tariffs.find((t) => t.kind === "public");
        if (pub) {
          setPublicPence(String(pub.pence_per_kwh));
        }
      })
      .catch(() => undefined);
    setHasHeatPump(selectedVehicle?.has_heat_pump === true);
  }, [savedElectric, vehicleId, selectedVehicle?.has_heat_pump, setHomePence, setPublicPence, setOffpeakPence, setOffpeakWindow, setHasHeatPump]);

  useEffect(() => {
    void api<{ networks: EvNetworkRow[] }>("/api/brim/meta/ev-tariffs")
      .then((r) => setEvNetworks(asList(r.networks)))
      .catch(() => setEvNetworks([]));

    void api<{
      medians?: Record<string, { pence?: number }>;
      prices?: Record<string, { pence?: number }>;
    }>("/api/brim/meta/prices")
      .then((r) => {
        const src = r.medians ?? r.prices ?? {};
        const next: Record<string, number> = {};
        for (const [g, val] of Object.entries(src)) {
          if (val && typeof val.pence === "number" && Number.isFinite(val.pence)) {
            next[g] = val.pence;
          }
        }
        setNationalMedians(next);
      })
      .catch(() => undefined);

    void api<{
      zones?: Array<{ id: string; name: string; kind?: string; geometry?: unknown }>;
      tolls?: Array<{ id: string; name: string; kind?: string; geometry?: unknown }>;
    }>("/api/brim/zones?geometry=1")
      .then((r) => {
        const overlays: ZoneOverlayRow[] = [];
        for (const z of asList(r.zones)) {
          if (z.geometry) overlays.push({ id: z.id, name: z.name, kind: z.kind, geojson: z.geometry });
        }
        for (const t of asList(r.tolls)) {
          if (t.geometry) overlays.push({ id: t.id, name: t.name, kind: "toll", geojson: t.geometry });
        }
        setZoneOverlays(overlays);
      })
      .catch(() => undefined);
  }, [setEvNetworks, setNationalMedians, setZoneOverlays]);

  useEffect(() => {
    if (!originPin || effectivePropulsion === "bev") {
      setNearbyStations([]);
      return;
    }
    void api<{
      stations: Array<{
        id: string;
        lat: number;
        lng: number;
        name: string;
        brand?: string;
        pence?: number;
      }>;
    }>(`/api/brim/stations/near?lat=${originPin.lat}&lng=${originPin.lng}&grade=${fuelGrade}`)
      .then((r) => setNearbyStations(asList(r.stations)))
      .catch(() => setNearbyStations([]));
  }, [originPin, effectivePropulsion, fuelGrade, setNearbyStations]);

  // Restore last estimate once userId resolves, unless URL already specifies ?journey= or ?url=
  useEffect(() => {
    if (!userId || restoredForUser.current === userId) return;
    restoredForUser.current = userId;
    const params = new URLSearchParams(window.location.search);
    if (params.get("journey") || params.get("url") || params.get("text")) return;
    const parsed = readLastEstimate<Estimate>(userId);
    if (!parsed) return;
    setEstimate(parsed);
    setStale(true);
    if (parsed.origin) {
      setOrigin(parsed.origin.label);
      setOriginPin(parsed.origin);
    }
    if (parsed.destination) {
      setDestination(parsed.destination.label);
      setDestPin(parsed.destination);
    }
    if (parsed.waypoints) {
      setViaDrafts(
        parsed.waypoints.map((w) => ({ id: `${w.lat},${w.lng}`, text: w.label, pin: w })),
      );
    }
    if (parsed.roundTrip) setRoundTrip(true);
    setSelectedRouteId(parsed.alternatives?.[0]?.id);
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      setComposerOpen(false);
    }
  }, [userId, setEstimate, setStale, setOrigin, setOriginPin, setDestination, setDestPin, setViaDrafts, setRoundTrip, setSelectedRouteId, setComposerOpen]);

  useEffect(() => {
    void api<Health>("/api/brim/status")
      .then(setHealth)
      .catch(() => setHealth(null));
    void api<{ vehicles: Vehicle[] }>("/api/brim/vehicles")
      .then((r) => {
        const cars = asList(r.vehicles);
        setVehicles(cars);
        if (new URLSearchParams(window.location.search).get("journey")) return;
        const def = cars.find((v) => v.is_default) ?? cars[0];
        if (def) {
          setVehicleId(def.id);
          if (def.propulsion) setPropulsion(def.propulsion as Propulsion);
        }
      })
      .catch(() => undefined);
    void api<{ places: SavedPlace[] }>("/api/brim/saved-places")
      .then((r) => setPlaces(asList(r.places)))
      .catch(() => undefined);

    const params = new URLSearchParams(window.location.search);
    const shared = params.get("url") ?? params.get("text");
    if (shared) {
      setMaps(shared);
      void runMapsRef.current(shared);
    }
    const journeyId = params.get("journey");
    if (journeyId) {
      void api<{
        origin: string;
        destination: string;
        vehicleId?: string;
        originPin?: Place;
        destinationPin?: Place;
        waypoints?: Place[];
        departsAt?: string;
        roundTrip?: boolean;
        estimate?: Estimate;
      }>(`/api/brim/journeys/${journeyId}`)
        .then((j) => {
          setOrigin(j.originPin?.label ?? j.origin);
          setDestination(j.destinationPin?.label ?? j.destination);
          if (j.originPin) setOriginPin(j.originPin);
          if (j.destinationPin) setDestPin(j.destinationPin);
          if (j.waypoints && j.waypoints.length > 0) {
            setViaDrafts(
              j.waypoints.map((w) => ({ id: `${w.lat},${w.lng}`, text: w.label, pin: w })),
            );
          }
          if (j.departsAt) {
            const ms = Date.parse(j.departsAt);
            if (Number.isFinite(ms)) setDepartsAt(toLocalDatetimeInput(new Date(ms)));
          }
          setRoundTrip(Boolean(j.roundTrip));
          if (j.vehicleId) setVehicleId(j.vehicleId);
          if (j.estimate) {
            setEstimate(j.estimate);
            setStale(true);
            setSelectedRouteId(j.estimate.alternatives?.[0]?.id);
          }
        })
        .catch(() => undefined);
    }
  }, [setHealth, setVehicles, setPlaces, setMaps, setOrigin, setDestination, setOriginPin, setDestPin, setViaDrafts, setDepartsAt, setRoundTrip, setVehicleId, setPropulsion, setEstimate, setStale, setSelectedRouteId, runMapsRef]);

  return { fillStations };
}
