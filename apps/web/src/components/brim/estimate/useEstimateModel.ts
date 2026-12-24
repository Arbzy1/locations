import { useMemo } from "react";
import { seedFuelPlay } from "@locations/brim/engine/what-if";
import { formatEstimateMoney } from "../../../lib/brim/estimate/readout";
import { vehicleChipLabel } from "../../../lib/brim/estimate/vehicle-label";
import type { Place, Propulsion } from "../../../lib/brim/estimate/types";
import type { EstimateResultState, TripFormState, VehicleFormState } from "./useEstimateState";
import type { useEstimateActions } from "./useEstimateActions";

type Args = {
  trip: TripFormState;
  vehicle: VehicleFormState;
  result: EstimateResultState;
  effectivePropulsion: Propulsion;
  electricTrip: boolean;
  wide: boolean;
  reduce: boolean;
  selectedVehicle: VehicleFormState["vehicles"][number] | undefined;
  actions: ReturnType<typeof useEstimateActions>;
};

/** Derived display values, map props and fuel-play seed for one estimate render. */
export function useEstimateModel({
  trip,
  vehicle,
  result,
  effectivePropulsion,
  electricTrip,
  wide,
  reduce,
  selectedVehicle,
  actions,
}: Args) {
  const {
    originPin,
    destPin,
    viaDrafts,
    selectedRouteId,
    pinArmed,
    mapBias,
  } = trip;
  const {
    vehicleId,
    vehicleKind,
    catalogue,
    mpg,
    nationalMedians,
    zoneOverlays,
    fuelGrade,
  } = vehicle;
  const {
    estimate,
    nearbyStations,
    stationId,
    play,
    playEngaged,
    geoError,
    error,
    errorSource,
  } = result;

  const money = estimate ? formatEstimateMoney(estimate.cost.totalPence) : { pounds: 0, band: "" };
  const fuelName = effectivePropulsion === "diesel" ? "diesel" : "petrol";
  const playOk = !electricTrip && play ? play : null;
  const pounds = playOk ? playOk.totalPence / 100 : money.pounds;
  const band = playOk
    ? playEngaged
      ? playOk.chargesPence > 0
        ? `?${(playOk.fuelPence / 100).toFixed(2)} ${fuelName} + ?${(playOk.chargesPence / 100).toFixed(2)} charges`
        : `?${(playOk.fuelPence / 100).toFixed(2)} of ${fuelName}`
      : money.band
    : money.band;

  const hmrc = useMemo(() => {
    if (!estimate?.hmrc) return null;
    const allow = `HMRC would allow ?${(estimate.hmrc.approvedPence / 100).toFixed(2)} (${estimate.hmrc.ytdMiles.toFixed(0)} miles this tax year).`;
    if (estimate.hmrc.deltaPence === undefined) return allow;
    const abs = (Math.abs(estimate.hmrc.deltaPence) / 100).toFixed(2);
    const delta =
      estimate.hmrc.deltaPence > 0
        ? `This trip is ?${abs} over the allowance.`
        : estimate.hmrc.deltaPence < 0
          ? `This trip is ?${abs} under the allowance.`
          : "This trip is in line with the allowance.";
    return `${allow} ${delta}`;
  }, [estimate]);

  const viaPins = viaDrafts.map((v) => v.pin).filter((p): p is Place => Boolean(p));
  const mapOverlays = useMemo(() => {
    const byId = new Map<string, { id: string; lat: number; lng: number; name: string; brand?: string; pence?: number }>();
    for (const s of nearbyStations ?? []) byId.set(s.id, s);
    for (const s of estimate?.cheapestFill?.stations ?? []) {
      byId.set(s.stationId, {
        id: s.stationId,
        lat: s.lat,
        lng: s.lng,
        name: s.name,
        pence: s.pence,
        ...(s.brand ? { brand: s.brand } : {}),
      });
    }
    const stations = [...byId.values()];
    if (stations.length === 0 && zoneOverlays.length === 0) return undefined;
    return {
      ...(stations.length > 0
        ? {
            stations: stations.map((s) => ({
              id: s.id,
              lat: s.lat,
              lng: s.lng,
              label: s.brand ? `${s.brand} ? ${s.name}` : s.name,
            })),
          }
        : {}),
      ...(stationId ? { selectedStationId: stationId } : {}),
      ...(zoneOverlays.length > 0 ? { zones: zoneOverlays } : {}),
    };
  }, [nearbyStations, estimate?.cheapestFill, stationId, zoneOverlays]);

  const mapProps = {
    onMapClick: actions.onMapClick,
    onOriginDrag: actions.onOriginDrag,
    onDestinationDrag: actions.onDestinationDrag,
    onWaypointDrag: actions.onWaypointDrag,
    onSelectAlternative: actions.applyAlternative,
    reduceMotion: Boolean(reduce),
    ...(originPin ? { origin: originPin } : {}),
    ...(destPin ? { destination: destPin } : {}),
    ...(viaPins.length > 0 ? { waypoints: viaPins } : {}),
    ...(estimate?.encodedPolyline ? { encodedPolyline: estimate.encodedPolyline } : {}),
    ...(estimate?.alternatives
      ? {
          alternatives: estimate.alternatives.map((a) => ({
            id: a.id,
            encodedPolyline: a.encodedPolyline,
          })),
        }
      : {}),
    ...(selectedRouteId ? { selectedRouteId } : {}),
    onSelectStation: (id: string) => {
      const fromCheapest = estimate?.cheapestFill?.stations.find((s) => s.stationId === id);
      const fromNearby = nearbyStations.find((s) => s.id === id);
      actions.pickForecourt(id, undefined, fromCheapest?.pence ?? fromNearby?.pence);
    },
    ...(mapOverlays ? { overlays: mapOverlays } : {}),
    pinArmed,
    onViewChange: (center: { lat: number; lng: number }) => trip.setMapBias(center),
  };

  const originDescribedBy = [
    geoError ? "geo-error" : "",
    errorSource === "trip" && error ? "trip-error" : "",
  ]
    .filter((id) => id.length > 0)
    .join(" ");
  const destDescribedBy = errorSource === "trip" && error ? "trip-error" : "";
  const bias = mapBias ?? (originPin ? { lat: originPin.lat, lng: originPin.lng } : undefined);
  const carLabel = vehicleChipLabel({
    vehicleId,
    ...(selectedVehicle ? { selected: selectedVehicle } : {}),
    catalogue,
    propulsion: effectivePropulsion,
    vehicleKind,
  });

  const fallbackPumpPrice =
    nationalMedians[fuelGrade] ?? (effectivePropulsion === "diesel" ? 145 : 140);
  const fuelSeed = useMemo(
    () =>
      seedFuelPlay({
        distanceMeters: estimate?.distanceMeters ?? 0,
        durationSeconds: estimate?.durationSeconds ?? 0,
        consumptionDisplay: estimate?.consumption.display,
        consumptionValue: estimate?.consumption.value,
        consumptionUnit: estimate?.consumption.unit,
        pricePence: estimate?.price?.pence,
        priceUnit: estimate?.price?.unit,
        fallbackMpg: Number(mpg) > 0 ? Number(mpg) : 40,
        fallbackPricePence: fallbackPumpPrice,
      }),
    [
      estimate?.distanceMeters,
      estimate?.durationSeconds,
      estimate?.consumption.display,
      estimate?.consumption.value,
      estimate?.consumption.unit,
      estimate?.price?.pence,
      estimate?.price?.unit,
      mpg,
      fallbackPumpPrice,
    ],
  );
  const fuelSeedKey = `${fuelSeed.mpg}|${fuelSeed.price}|${fuelSeed.speed}|${fuelSeed.referenceMph}|${estimate?.distanceMeters ?? 0}`;
  const showFuelPlay = !electricTrip && (wide || Boolean(estimate) || Boolean(error));
  return {
    fuelName,
    playOk,
    pounds,
    band,
    hmrc,
    mapProps,
    originDescribedBy,
    destDescribedBy,
    bias,
    carLabel,
    fallbackPumpPrice,
    fuelSeed,
    fuelSeedKey,
    showFuelPlay,
  };
}
