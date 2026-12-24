import { useState } from "react";
import { findPlaceByLabel } from "@locations/brim/shared";
import type { PlayFuelSuccess } from "@locations/brim/engine/what-if";
import type { CatalogueVehicle } from "../VehicleCatalogue";
import type {
  EvNetworkRow,
  FocusStop,
  FuelGrade,
  Health,
  MapBias,
  Place,
  Propulsion,
  SavedPlace,
  Vehicle,
  VehicleKind,
  ViaDraft,
} from "../../../lib/brim/estimate/types";
import { nowLocal, type Estimate, type NearbyStation, type ZoneOverlayRow } from "./estimate-types";
import type { FuelPlayReport } from "./FuelPlay";

/** Trip inputs: origin, destination, waypoints and composer UI state. */
export function useTripFormState() {
  const [origin, setOrigin] = useState("Crawley");
  const [destination, setDestination] = useState("London");
  const [originPin, setOriginPin] = useState<Place | null>(() => findPlaceByLabel("Crawley") ?? null);
  const [destPin, setDestPin] = useState<Place | null>(() => findPlaceByLabel("London") ?? null);
  const [viaDrafts, setViaDrafts] = useState<ViaDraft[]>([]);
  const [focusStop, setFocusStop] = useState<FocusStop>("origin");
  const [selectedRouteId, setSelectedRouteId] = useState<string | undefined>();
  const [roundTrip, setRoundTrip] = useState(false);
  const [passengers, setPassengers] = useState("0");
  const [departsAt, setDepartsAt] = useState(nowLocal);
  const [maps, setMaps] = useState("");
  const [composerOpen, setComposerOpen] = useState(true);
  const [pinArmed, setPinArmed] = useState(true);
  const [recents, setRecents] = useState<Place[]>([]);
  const [mapBias, setMapBias] = useState<MapBias | undefined>();
  const [tripOpen, setTripOpen] = useState(false);
  return {
    origin, setOrigin,
    destination, setDestination,
    originPin, setOriginPin,
    destPin, setDestPin,
    viaDrafts, setViaDrafts,
    focusStop, setFocusStop,
    selectedRouteId, setSelectedRouteId,
    roundTrip, setRoundTrip,
    passengers, setPassengers,
    departsAt, setDepartsAt,
    maps, setMaps,
    composerOpen, setComposerOpen,
    pinArmed, setPinArmed,
    recents, setRecents,
    mapBias, setMapBias,
    tripOpen, setTripOpen,
  };
}

/** Vehicle, tariff, catalogue and saved-place form state. */
export function useVehicleFormState() {
  const [propulsion, setPropulsion] = useState<Propulsion>("petrol");
  const [fuelGrade, setFuelGrade] = useState<FuelGrade>("E10");
  const [vehicleKind, setVehicleKind] = useState<VehicleKind>("car");
  const [vehicleYear, setVehicleYear] = useState("");
  const [euroStatus, setEuroStatus] = useState("");
  const [euroFromDvla, setEuroFromDvla] = useState(false);
  const [catalogue, setCatalogue] = useState<CatalogueVehicle | null>(null);
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [resolvedVrm, setResolvedVrm] = useState<string | undefined>();
  const [mpg, setMpg] = useState("40");
  const [tank, setTank] = useState("55");
  const [miKwh, setMiKwh] = useState("3.8");
  const [overrideMpg, setOverrideMpg] = useState("");
  const [overrideMiKwh, setOverrideMiKwh] = useState("");
  const [battery, setBattery] = useState("64");
  const [start, setStart] = useState("80");
  const [hasHeatPump, setHasHeatPump] = useState(false);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleId, setVehicleId] = useState("inline");
  const [homePence, setHomePence] = useState("7.5");
  const [publicPence, setPublicPence] = useState("65");
  const [offpeakPence, setOffpeakPence] = useState("");
  const [offpeakWindow, setOffpeakWindow] = useState("");
  const [chargingLocation, setChargingLocation] = useState<"home" | "public">("home");
  const [networkId, setNetworkId] = useState("");
  const [evNetworks, setEvNetworks] = useState<EvNetworkRow[]>([]);
  const [nationalMedians, setNationalMedians] = useState<Record<string, number>>({});
  const [zoneOverlays, setZoneOverlays] = useState<ZoneOverlayRow[]>([]);
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  return {
    propulsion, setPropulsion,
    fuelGrade, setFuelGrade,
    vehicleKind, setVehicleKind,
    vehicleYear, setVehicleYear,
    euroStatus, setEuroStatus,
    euroFromDvla, setEuroFromDvla,
    catalogue, setCatalogue,
    catalogueOpen, setCatalogueOpen,
    resolvedVrm, setResolvedVrm,
    mpg, setMpg,
    tank, setTank,
    miKwh, setMiKwh,
    overrideMpg, setOverrideMpg,
    overrideMiKwh, setOverrideMiKwh,
    battery, setBattery,
    start, setStart,
    hasHeatPump, setHasHeatPump,
    vehicles, setVehicles,
    vehicleId, setVehicleId,
    homePence, setHomePence,
    publicPence, setPublicPence,
    offpeakPence, setOffpeakPence,
    offpeakWindow, setOffpeakWindow,
    chargingLocation, setChargingLocation,
    networkId, setNetworkId,
    evNetworks, setEvNetworks,
    nationalMedians, setNationalMedians,
    zoneOverlays, setZoneOverlays,
    places, setPlaces,
  };
}

/** Estimate result, request status, dialog and playback state. */
export function useEstimateResultState() {
  const [health, setHealth] = useState<Health | null>(null);
  /** On wide screens the fuel playground folds away so the map stays visible. */
  const [playOpen, setPlayOpen] = useState(false);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorSource, setErrorSource] = useState<"maps" | "trip" | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [estimateRevealCount, setEstimateRevealCount] = useState(0);
  const [savedLabel, setSavedLabel] = useState<"vehicle" | "journey" | null>(null);
  const [fillOpen, setFillOpen] = useState(false);
  const [fillOdo, setFillOdo] = useState("");
  const [fillQty, setFillQty] = useState("");
  const [fillUnit, setFillUnit] = useState<"litres" | "kwh">("litres");
  const [fillPrice, setFillPrice] = useState("");
  const [fillBrim, setFillBrim] = useState(true);
  const [fillWhen, setFillWhen] = useState("");
  const [fillStationId, setFillStationId] = useState("none");
  const [stale, setStale] = useState(false);
  const [carOpen, setCarOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [showAllForecourts, setShowAllForecourts] = useState(false);
  const [play, setPlay] = useState<PlayFuelSuccess | null>(null);
  const [playEngaged, setPlayEngaged] = useState(false);
  const [externalPriceOverride, setExternalPriceOverride] = useState<number | undefined>();
  const [externalPriceSeq, setExternalPriceSeq] = useState(0);
  const [stationId, setStationId] = useState<string | undefined>();
  const [priceStrategy, setPriceStrategy] = useState<string | undefined>();
  const [nearbyStations, setNearbyStations] = useState<NearbyStation[]>([]);
  return {
    health, setHealth,
    playOpen, setPlayOpen,
    estimate, setEstimate,
    error, setError,
    errorSource, setErrorSource,
    geoError, setGeoError,
    loading, setLoading,
    estimateRevealCount, setEstimateRevealCount,
    savedLabel, setSavedLabel,
    fillOpen, setFillOpen,
    fillOdo, setFillOdo,
    fillQty, setFillQty,
    fillUnit, setFillUnit,
    fillPrice, setFillPrice,
    fillBrim, setFillBrim,
    fillWhen, setFillWhen,
    fillStationId, setFillStationId,
    stale, setStale,
    carOpen, setCarOpen,
    resultOpen, setResultOpen,
    showAllForecourts, setShowAllForecourts,
    play, setPlay,
    playEngaged, setPlayEngaged,
    externalPriceOverride, setExternalPriceOverride,
    externalPriceSeq, setExternalPriceSeq,
    stationId, setStationId,
    priceStrategy, setPriceStrategy,
    nearbyStations, setNearbyStations,
  };
}

export type TripFormState = ReturnType<typeof useTripFormState>;
export type VehicleFormState = ReturnType<typeof useVehicleFormState>;
export type EstimateResultState = ReturnType<typeof useEstimateResultState>;
export type PlayReportHandler = (report: FuelPlayReport) => void;
