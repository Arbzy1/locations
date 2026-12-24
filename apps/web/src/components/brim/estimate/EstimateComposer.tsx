import type { ReactNode } from "react";
import { Button } from "../../ui/button";
import { savedPlaceChipLabel } from "../../../lib/brim/estimate/vehicle-label";
import { TripComposer } from "./TripComposer";
import { nowLocal } from "./estimate-types";
import type { FocusStop, MapBias, Propulsion } from "../../../lib/brim/estimate/types";
import type { EstimateResultState, TripFormState, VehicleFormState } from "./useEstimateState";
import type { useEstimateActions } from "./useEstimateActions";

type Props = {
  trip: TripFormState;
  vehicle: VehicleFormState;
  result: EstimateResultState;
  actions: ReturnType<typeof useEstimateActions>;
  effectivePropulsion: Propulsion;
  wide: boolean;
  carLabel: string;
  bias?: MapBias;
  originDescribedBy: string;
  destDescribedBy: string;
};

/** TripComposer wiring: place shortcuts, waypoint editing and trip options. */
export default function EstimateComposer({
  trip,
  vehicle,
  result,
  actions,
  effectivePropulsion,
  wide,
  carLabel,
  bias,
  originDescribedBy,
  destDescribedBy,
}: Props) {
  const {
    origin, destination, originPin, destPin, viaDrafts, focusStop, roundTrip, passengers,
    departsAt, maps, composerOpen, pinArmed, recents, setOrigin, setDestination,
    setOriginPin, setDestPin, setViaDrafts, setFocusStop, setComposerOpen, setPinArmed,
    setDepartsAt, setRoundTrip, setPassengers, setMaps,
  } = trip;
  const { fuelGrade, places, setFuelGrade } = vehicle;
  const { health, stale, error, errorSource, geoError, loading, estimate } = result;

  function shortcutButtons(stop: FocusStop) {
    const chips: ReactNode[] = [];
    if (stop === "origin") {
      chips.push(
        <Button
          title="Use my current location"
          key="loc"
          type="button"
          variant="outline"
          size="sm"
          onClick={actions.useMyLocation}
        >
          My location
        </Button>,
      );
    }
    for (const p of places) {
      chips.push(
        <Button
          title={`Use ${p.label}`}
          key={`${stop}-${p.id}`}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => actions.applySaved(stop, { label: p.label, lat: p.lat, lng: p.lng })}
        >
          {savedPlaceChipLabel(p.kind, p.label)}
        </Button>,
      );
    }
    for (const p of recents) {
      if (places.some((s) => s.label === p.label)) continue;
      if (stop === "origin" && originPin?.label === p.label) continue;
      if (stop === "destination" && destPin?.label === p.label) continue;
      chips.push(
        <Button
          title={`Use ${p.label}`}
          key={`${stop}-recent-${p.label}`}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => actions.applySaved(stop, p)}
        >
          {p.label.split(",")[0] ?? p.label}
        </Button>,
      );
    }
    return chips;
  }

  return (
    <TripComposer
      collapsed={Boolean(wide && estimate && !composerOpen)}
      onExpand={() => setComposerOpen(true)}
      health={health}
      stale={stale}
      maps={maps}
      setMaps={setMaps}
      mapsInvalid={errorSource === "maps" && Boolean(error)}
      onMapsSubmit={() => void actions.runMaps(maps)}
      origin={origin}
      destination={destination}
      originPin={originPin}
      destPin={destPin}
      viaDrafts={viaDrafts}
      focusStop={focusStop}
      pinArmed={pinArmed}
      onArmPin={actions.armPin}
      onFocusStop={(stop) => setFocusStop(stop)}
      onOriginChange={(text) => {
        setOrigin(text);
        if (originPin && text !== originPin.label) setOriginPin(null);
      }}
      onOriginSelect={(place) => {
        actions.rememberPlace(place);
        setOrigin(place.label);
        setOriginPin(place);
        setFocusStop("destination");
        setPinArmed(true);
        actions.scheduleEstimate();
      }}
      onOriginClear={() => {
        setOrigin("");
        setOriginPin(null);
      }}
      onDestinationChange={(text) => {
        setDestination(text);
        if (destPin && text !== destPin.label) setDestPin(null);
      }}
      onDestinationSelect={(place) => {
        actions.rememberPlace(place);
        setDestination(place.label);
        setDestPin(place);
        actions.scheduleEstimate();
      }}
      onDestinationClear={() => {
        setDestination("");
        setDestPin(null);
      }}
      onViaChange={(index, text) =>
        setViaDrafts((drafts) =>
          drafts.map((d, i) =>
            i === index ? { ...d, text, pin: d.pin && text === d.pin.label ? d.pin : null } : d,
          ),
        )
      }
      onViaSelect={(index, place) => {
        actions.rememberPlace(place);
        setViaDrafts((drafts) =>
          drafts.map((d, i) => (i === index ? { ...d, text: place.label, pin: place } : d)),
        );
        actions.scheduleEstimate();
      }}
      onViaClear={(index) =>
        setViaDrafts((drafts) =>
          drafts.map((d, i) => (i === index ? { ...d, text: "", pin: null } : d)),
        )
      }
      onRemoveVia={(index) => {
        setViaDrafts((drafts) => drafts.filter((_, i) => i !== index));
        setFocusStop("destination");
        actions.scheduleEstimate();
      }}
      onAddStop={() => {
        setViaDrafts((drafts) => [...drafts, { id: crypto.randomUUID(), text: "", pin: null }]);
        actions.armPin(viaDrafts.length);
      }}
      departsAt={departsAt}
      setDepartsAt={(next) => {
        setDepartsAt(next);
        actions.updateTripRef({ departsAt: next });
        actions.scheduleEstimate();
      }}
      onNow={() => {
        const value = nowLocal();
        setDepartsAt(value);
        actions.updateTripRef({ departsAt: value });
        actions.scheduleEstimate();
      }}
      roundTrip={roundTrip}
      onRoundTripChange={(checked) => {
        setRoundTrip(checked);
        actions.updateTripRef({ roundTrip: checked });
        actions.scheduleEstimate();
      }}
      passengers={passengers}
      onPassengersChange={(next) => {
        setPassengers(next);
        actions.updateTripRef({ passengers: next });
        actions.scheduleEstimate();
      }}
      propulsion={effectivePropulsion}
      fuelGrade={fuelGrade}
      onFuelGradeChange={(next) => {
        setFuelGrade(next);
        actions.updateTripRef({ fuelGrade: next, stationId: undefined });
        actions.scheduleEstimate();
      }}
      loading={loading}
      onSubmit={actions.onSubmit}
      geoError={geoError}
      originDescribedBy={originDescribedBy}
      destDescribedBy={destDescribedBy}
      tripInvalid={errorSource === "trip" && Boolean(error)}
      originShortcuts={shortcutButtons("origin")}
      destShortcuts={shortcutButtons("destination")}
      viaShortcuts={(index) => shortcutButtons(index)}
      vehicleLabel={carLabel}
      onOpenVehicle={() => result.setCarOpen(true)}
      {...(bias ? { bias } : {})}
    />
  );
}
