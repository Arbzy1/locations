import { useCallback, useEffect, useLayoutEffect, useRef, type FormEvent } from "react";
import { toast } from "sonner";
import { api, asList } from "../../../lib/brim/api";
import { reversePlace } from "../../../lib/brim/places-client";
import { composeEstimateRequest, composeVehicleInline } from "../../../lib/brim/estimate/compose-request";
import { euroFromVes } from "../../../lib/brim/estimate/vehicle-label";
import { writeLastEstimate } from "../../../lib/brim/estimate/last-estimate";
import type { CatalogueVehicle } from "../VehicleCatalogue";
import type { VesSummary } from "../RegLookup";
import type { FocusStop, Place, Propulsion, Vehicle } from "../../../lib/brim/estimate/types";
import type { Estimate } from "./estimate-types";
import { errorMessage, nowLocal } from "./estimate-types";
import type { EstimateResultState, TripFormState, VehicleFormState } from "./useEstimateState";

type ActionsArgs = {
  userId: string | undefined;
  isDemo: boolean;
  trip: TripFormState;
  vehicle: VehicleFormState;
  result: EstimateResultState;
  garage: Vehicle[];
  effectivePropulsion: Propulsion;
  electricTrip: boolean;
  savedBev: boolean;
  savedPhev: boolean;
  savedElectric: boolean;
};

/** Estimate requests, pin/place editing, saves and fill-up submission. */
export function useEstimateActions({
  userId,
  isDemo,
  trip,
  vehicle,
  result,
  garage,
  effectivePropulsion,
  electricTrip,
  savedBev,
  savedPhev,
  savedElectric,
}: ActionsArgs) {
  const {
    origin,
    destination,
    originPin,
    destPin,
    viaDrafts,
    focusStop,
    roundTrip,
    passengers,
    departsAt,
    pinArmed,
    setOrigin,
    setDestination,
    setOriginPin,
    setDestPin,
    setViaDrafts,
    setFocusStop,
    setSelectedRouteId,
    setPinArmed,
    setRecents,
    setTripOpen,
    setComposerOpen,
  } = trip;
  const {
    fuelGrade,
    vehicleKind,
    vehicleYear,
    euroStatus,
    euroFromDvla,
    catalogue,
    resolvedVrm,
    mpg,
    tank,
    miKwh,
    overrideMpg,
    overrideMiKwh,
    battery,
    start,
    hasHeatPump,
    vehicleId,
    homePence,
    publicPence,
    offpeakPence,
    offpeakWindow,
    chargingLocation,
    networkId,
    evNetworks,
    setPropulsion,
    setResolvedVrm,
    setVehicleYear,
    setEuroStatus,
    setEuroFromDvla,
    setCatalogue,
    setOverrideMpg,
    setOverrideMiKwh,
    setVehicles,
    setVehicleId,
  } = vehicle;
  const {
    estimate,
    setEstimate,
    setError,
    setErrorSource,
    setGeoError,
    setLoading,
    setEstimateRevealCount,
    setSavedLabel,
    stationId,
    priceStrategy,
    fillOdo,
    fillQty,
    fillUnit,
    fillPrice,
    fillBrim,
    fillWhen,
    fillStationId,
    setFillOpen,
    setFillOdo,
    setFillQty,
    setFillPrice,
    setFillWhen,
    setStationId,
    setPriceStrategy,
    setExternalPriceOverride,
    setExternalPriceSeq,
    setStale,
    setShowAllForecourts,
  } = result;
  const tripRef = useRef({
    origin,
    originPin,
    destination,
    destPin,
    viaDrafts,
    departsAt,
    roundTrip,
    passengers,
    effectivePropulsion,
    fuelGrade,
    vehicleId,
    savedElectric,
    electricTrip,
    homePence,
    publicPence,
    offpeakPence,
    offpeakWindow,
    chargingLocation,
    networkId,
    hasHeatPump,
    start,
    stationId,
    priceStrategy,
  });
  const runMapsRef = useRef<(url: string) => Promise<void>>(async () => undefined);
  const savedTimer = useRef(0);
  const estimateTimer = useRef(0);

  useLayoutEffect(() => {
    tripRef.current = {
      origin,
      originPin,
      destination,
      destPin,
      viaDrafts,
      departsAt,
      roundTrip,
      passengers,
      effectivePropulsion,
      fuelGrade,
      vehicleId,
      savedElectric,
      electricTrip,
      homePence,
      publicPence,
      offpeakPence,
      offpeakWindow,
      chargingLocation,
      networkId,
      hasHeatPump,
      start,
      stationId,
      priceStrategy,
    };
  });

  useEffect(() => () => window.clearTimeout(estimateTimer.current), []);
  useEffect(() => () => window.clearTimeout(savedTimer.current), []);

  const selectSavedOrInlineVehicle = useCallback(
    (nextId: string) => {
      setVehicleId(nextId);
      if (nextId !== "inline") {
        const match = garage.find((v) => v.id === nextId);
        if (match?.propulsion) {
          setPropulsion(match.propulsion as Propulsion);
        }
      }
    },
    [garage, setVehicleId, setPropulsion],
  );

  function updateTripRef(patch: Partial<typeof tripRef.current>) {
    tripRef.current = { ...tripRef.current, ...patch };
  }

  function applyEstimate(json: Estimate, collapse = false) {
    setEstimate(json);
    setEstimateRevealCount((c) => c + 1);
    setStale(false);
    setShowAllForecourts(false);
    writeLastEstimate(userId, json);
    if (json.origin) {
      setOrigin(json.origin.label);
      setOriginPin(json.origin);
    }
    if (json.destination) {
      setDestination(json.destination.label);
      setDestPin(json.destination);
    }
    if (json.waypoints) {
      setViaDrafts(
        json.waypoints.map((w) => ({ id: `${w.lat},${w.lng}`, text: w.label, pin: w })),
      );
    }
    setSelectedRouteId(json.alternatives?.[0]?.id);
    if (collapse) setComposerOpen(false);
  }

  async function runEstimate(body: unknown, collapse = false) {
    setLoading(true);
    setError(null);
    setErrorSource(null);
    try {
      applyEstimate(
        await api<Estimate>("/api/brim/estimate", { method: "POST", body: JSON.stringify(body) }),
        collapse,
      );
    } catch (err) {
      setErrorSource("trip");
      setError(
        err instanceof Error ? err.message : "Could not estimate. Check the places and try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  function vehicleInline() {
    return composeVehicleInline({
      propulsion: effectivePropulsion,
      vehicleKind,
      vehicleYear,
      euroStatus,
      euroFromDvla,
      catalogue,
      mpg,
      miKwh,
      overrideMpg,
      overrideMiKwh,
      tank,
      battery,
      start,
      hasHeatPump,
    });
  }

  function buildEstimateBody() {
    const trip = tripRef.current;
    const pax = Number(trip.passengers);
    return composeEstimateRequest({
      origin: trip.origin,
      originPin: trip.originPin,
      destination: trip.destination,
      destPin: trip.destPin,
      viaDrafts: trip.viaDrafts,
      departsAt: trip.departsAt,
      roundTrip: trip.roundTrip,
      passengers: Number.isFinite(pax) && pax > 0 ? pax : undefined,
      propulsion: trip.effectivePropulsion,
      fuelGrade: trip.fuelGrade,
      vehicleId: trip.vehicleId,
      stationId: trip.stationId,
      priceStrategy: trip.priceStrategy,
      electricTrip: trip.electricTrip,
      chargingLocation: trip.chargingLocation,
      hasHeatPump: trip.hasHeatPump,
      start: trip.start,
      homePence: trip.homePence,
      publicPence: trip.publicPence,
      networkId: trip.networkId,
      offpeakPence: trip.offpeakPence,
      offpeakWindow: trip.offpeakWindow,
      evNetworks,
      vehicleInline: vehicleInline(),
    });
  }

  async function runMaps(url: string) {
    setLoading(true);
    setError(null);
    setErrorSource(null);
    try {
      const base = buildEstimateBody();
      delete base.origin;
      delete base.destination;
      delete base.waypoints;
      applyEstimate(
        await api<Estimate>("/api/brim/estimate/from-maps-url", {
          method: "POST",
          body: JSON.stringify({ ...base, url }),
        }),
        true,
      );
    } catch (err) {
      setErrorSource("maps");
      setError(
        err instanceof Error
          ? `${err.message}. Type the places instead.`
          : "That Maps link could not be read. Type the places instead.",
      );
    } finally {
      setLoading(false);
    }
  }
  useLayoutEffect(() => {
    runMapsRef.current = runMaps;
  });

  function rememberPlace(place: Place) {
    setRecents((prev) => {
      const next = [
        place,
        ...prev.filter(
          (p) => p.label !== place.label && (p.lat !== place.lat || p.lng !== place.lng),
        ),
      ];
      return next.slice(0, 5);
    });
  }

  function armPin(stop: FocusStop) {
    setFocusStop(stop);
    setPinArmed(true);
    setTripOpen(false);
  }

  async function namePin(lat: number, lng: number): Promise<Place> {
    try {
      const place = await reversePlace(lat, lng);
      setGeoError(null);
      return place;
    } catch {
      setGeoError("Could not name that street - type the address.");
      return { label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`, lat, lng };
    }
  }

  function onMapClick(pin: { lat: number; lng: number }) {
    if (!pinArmed) return;
    void namePin(pin.lat, pin.lng).then((place) => {
      rememberPlace(place);
      if (focusStop === "origin" || !originPin) {
        setOriginPin(place);
        setOrigin(place.label);
        setFocusStop("destination");
        setPinArmed(true);
      } else if (typeof focusStop === "number") {
        setViaDrafts((drafts) =>
          drafts.map((d, i) => (i === focusStop ? { ...d, text: place.label, pin: place } : d)),
        );
      } else {
        setDestPin(place);
        setDestination(place.label);
      }
      scheduleEstimate();
    });
  }

  function onOriginDrag(pin: { lat: number; lng: number }) {
    void namePin(pin.lat, pin.lng).then((place) => {
      rememberPlace(place);
      setOriginPin(place);
      setOrigin(place.label);
      scheduleEstimate();
    });
  }

  function onDestinationDrag(pin: { lat: number; lng: number }) {
    void namePin(pin.lat, pin.lng).then((place) => {
      rememberPlace(place);
      setDestPin(place);
      setDestination(place.label);
      scheduleEstimate();
    });
  }

  function onWaypointDrag(index: number, pin: { lat: number; lng: number }) {
    void namePin(pin.lat, pin.lng).then((place) => {
      rememberPlace(place);
      setViaDrafts((drafts) =>
        drafts.map((d, i) => (i === index ? { ...d, text: place.label, pin: place } : d)),
      );
      scheduleEstimate();
    });
  }

  function useMyLocation() {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError("This browser cannot share a location - type a place or tap the map.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void namePin(pos.coords.latitude, pos.coords.longitude).then((place) => {
          rememberPlace(place);
          setOriginPin(place);
          setOrigin(place.label);
          setFocusStop("destination");
          setPinArmed(true);
          scheduleEstimate();
        });
      },
      () => {
        setGeoError("Location was blocked - type a place or tap the map.");
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 },
    );
  }

  function scheduleEstimate() {
    setStale(true);
    window.clearTimeout(estimateTimer.current);
    estimateTimer.current = window.setTimeout(() => {
      const trip = tripRef.current;
      if (!trip.origin.trim() || !trip.destination.trim()) return;
      void runEstimate(buildEstimateBody());
    }, 400);
  }

  function applyAlternative(id: string) {
    if (!estimate?.alternatives) return;
    const alt = estimate.alternatives.find((a) => a.id === id);
    if (!alt) return;
    setSelectedRouteId(id);
    setEstimate({
      ...estimate,
      encodedPolyline: alt.encodedPolyline,
      distanceMeters: alt.distanceMeters,
      durationSeconds: alt.durationSeconds,
      ...(alt.durationTrafficSeconds !== undefined
        ? { durationTrafficSeconds: alt.durationTrafficSeconds }
        : {}),
      routeLabel: alt.label,
      cost: {
        totalPence: alt.totalPence ?? {
          ...estimate.cost.totalPence,
          point: alt.costPence,
        },
        energyPence: alt.energyPence ?? estimate.cost.energyPence,
        chargesPence: alt.chargesPence ?? estimate.cost.chargesPence,
      },
      ...(alt.charges ? { charges: alt.charges } : {}),
      ...(alt.co2Kg !== undefined ? { co2Kg: alt.co2Kg } : {}),
      ...(alt.energy ? { energy: alt.energy } : {}),
    });
  }

  function pickForecourt(
    pickedId: string,
    strategy: string | undefined,
    observedPence?: number,
  ) {
    setStationId(pickedId);
    setPriceStrategy(strategy);
    tripRef.current = { ...tripRef.current, stationId: pickedId, priceStrategy: strategy };
    if (observedPence !== undefined && Number.isFinite(observedPence)) {
      setExternalPriceOverride(observedPence);
      setExternalPriceSeq((seq) => seq + 1);
    }
    scheduleEstimate();
  }

  function onPickCar(next: CatalogueVehicle | null) {
    setCatalogue(next);
    if (next) setPropulsion(next.propulsion);
    setOverrideMpg("");
    setOverrideMiKwh("");
  }

  function applyVes(ves: VesSummary, vrm: string) {
    setResolvedVrm(vrm);
    if (ves.year !== undefined) setVehicleYear(String(ves.year));
    const euro = euroFromVes(ves.euroStatus);
    if (euro) {
      setEuroStatus(euro);
      setEuroFromDvla(true);
    }
    setPropulsion(ves.propulsion);
  }

  function onPickFromReg(vehicle: CatalogueVehicle, vrm: string, ves: VesSummary) {
    onPickCar(vehicle);
    applyVes(ves, vrm);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void runEstimate(buildEstimateBody(), true);
  }

  function flashSaved(kind: "vehicle" | "journey") {
    window.clearTimeout(savedTimer.current);
    setSavedLabel(kind);
    savedTimer.current = window.setTimeout(() => setSavedLabel(null), 1200);
  }

  async function saveVehicle() {
    if (isDemo) return;
    try {
      const created = await api<{ vrmStored?: boolean }>("/api/brim/vehicles", {
        method: "POST",
        body: JSON.stringify({
          nickname: catalogue ? `${catalogue.make} ${catalogue.model}` : `${effectivePropulsion} ${vehicleKind}`,
          ...vehicleInline(),
          ...(resolvedVrm ? { vrm: resolvedVrm } : {}),
        }),
      });
      const list = await api<{ vehicles: Vehicle[] }>("/api/brim/vehicles");
      setVehicles(asList(list.vehicles));
      flashSaved("vehicle");
      if (resolvedVrm && created.vrmStored === false) {
        toast("Car saved to your garage (registration plate not stored: encryption key unset).");
      } else {
        toast("Car saved to your garage.");
      }
    } catch (err) {
      toast.error(errorMessage(err, "Could not save this car."));
    }
  }

  async function saveJourney() {
    if (!estimate || isDemo) return;
    try {
      const departsMs = Date.parse(departsAt);
      const departsIso = Number.isFinite(departsMs)
        ? new Date(departsMs).toISOString()
        : new Date().toISOString();
      await api("/api/brim/journeys", {
        method: "POST",
        body: JSON.stringify({
          origin,
          destination,
          vehicleId: vehicleId === "inline" ? undefined : vehicleId,
          ...(estimate.encodedPolyline ? { polyline: estimate.encodedPolyline } : {}),
          estimate,
          departsAt: departsIso,
        }),
      });
      flashSaved("journey");
      toast("Journey stored as a snapshot.");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save this journey."));
    }
  }

  function applySaved(stop: FocusStop, place: Place) {
    rememberPlace(place);
    if (stop === "origin") {
      setOrigin(place.label);
      setOriginPin(place);
      setFocusStop("destination");
      setPinArmed(true);
    } else if (typeof stop === "number") {
      setViaDrafts((drafts) =>
        drafts.map((d, i) => (i === stop ? { ...d, text: place.label, pin: place } : d)),
      );
    } else {
      setDestination(place.label);
      setDestPin(place);
    }
    scheduleEstimate();
  }

  function submitFill(e: FormEvent) {
    e.preventDefault();
    if (isDemo) return;
    const poundsVal = Number(fillPrice);
    const when = fillWhen.trim() ? new Date(fillWhen) : undefined;
    const unitVal = savedBev ? "kwh" : savedPhev ? fillUnit : "litres";
    void api("/api/brim/fill-ups", {
      method: "POST",
      body: JSON.stringify({
        vehicleId,
        odometerMiles: Number(fillOdo),
        quantity: Number(fillQty),
        unit: unitVal,
        price:
          Number.isFinite(poundsVal) && fillPrice.trim() !== ""
            ? Math.round(poundsVal * 100)
            : 0,
        brim: fillBrim,
        ...(when && Number.isFinite(when.getTime())
          ? { occurredAt: when.toISOString() }
          : {}),
        ...(unitVal === "litres" && fillStationId !== "none"
          ? { stationId: fillStationId }
          : {}),
      }),
    })
      .then(async () => {
        setFillOpen(false);
        setFillOdo("");
        setFillQty("");
        setFillPrice("");
        setFillWhen("");
        const cal = await api<{ confidence: string }>(
          `/api/brim/vehicles/${vehicleId}/calibration`,
        ).catch(() => null);
        toast(
          cal?.confidence === "calibrated"
            ? "Stored. Estimates will now use your fill-ups."
            : "Stored.",
        );
        void runEstimate(buildEstimateBody());
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "";
        if (message === "odometer_rollback") {
          toast("Odometer must increase in chronological order.");
          return;
        }
        if (message === "unit_mismatch") {
          toast("That quantity unit does not match this car.");
          return;
        }
        if (message === "unknown_station") {
          toast("That station is not in the price feed.");
          return;
        }
        toast.error(message || "Could not log this entry.");
      });
  }

  return {
    tripRef,
    updateTripRef,
    runMapsRef,
    selectSavedOrInlineVehicle,
    runEstimate,
    buildEstimateBody,
    runMaps,
    rememberPlace,
    armPin,
    onMapClick,
    onOriginDrag,
    onDestinationDrag,
    onWaypointDrag,
    useMyLocation,
    scheduleEstimate,
    applyAlternative,
    pickForecourt,
    onPickCar,
    applyVes,
    onPickFromReg,
    onSubmit,
    saveVehicle,
    saveJourney,
    applySaved,
    submitFill,
    nowLocal,
  };
}
