import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  lazy,
  Suspense,
  useCallback,
} from "react";
import { fadeMotion } from "../../lib/motion";
import { Card } from "../ui/card";
import { Button } from "../ui/button";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { Skeleton } from "../ui/skeleton";
import { InlineNote } from "../ui/states";
import { useBreakpoint } from "../../hooks/useBreakpoint";
import { useSession } from "../../lib/auth";
import { useUnits } from "../../lib/units";
import { FuelPlay, type FuelPlayReport } from "./estimate/FuelPlay";
import { PinHud } from "./estimate/PinHud";
import { asList } from "../../lib/brim/api";
import {
  useTripFormState,
  useVehicleFormState,
  useEstimateResultState,
} from "./estimate/useEstimateState";
import { useEstimateEffects } from "./estimate/useEstimateEffects";
import { useEstimateActions } from "./estimate/useEstimateActions";
import { useEstimateModel } from "./estimate/useEstimateModel";
import EstimateResult from "./estimate/EstimateResult";
import EstimateFillDialog from "./estimate/EstimateFillDialog";
import EstimateComposer from "./estimate/EstimateComposer";

const RouteMap = lazy(() => import("./RouteMap"));
const VehicleSheet = lazy(() =>
  import("./estimate/VehicleSheet").then((mod) => ({ default: mod.VehicleSheet })),
);

export function EstimateView() {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const isDemo = (session?.user as { role?: string } | undefined)?.role === "demo";
  const { unit } = useUnits();
  const reduce = useReducedMotion();
  const { isDesktop: wide, isTablet } = useBreakpoint();

  const trip = useTripFormState();
  const vehicle = useVehicleFormState();
  const result = useEstimateResultState();
  const {
    origin, destination, originPin, destPin, focusStop, selectedRouteId, pinArmed, tripOpen,
    setFocusStop, setComposerOpen, setPinArmed, setTripOpen,
  } = trip;
  const {
    propulsion, vehicleKind, vehicleYear, euroStatus, catalogue, catalogueOpen, mpg, tank,
    miKwh, overrideMpg, overrideMiKwh, battery, start, hasHeatPump, vehicles, vehicleId,
    homePence, publicPence, offpeakPence, offpeakWindow, chargingLocation, networkId,
    evNetworks, setPropulsion, setVehicleKind, setVehicleYear, setEuroStatus,
    setEuroFromDvla, setCatalogueOpen, setMpg, setTank, setMiKwh, setOverrideMpg,
    setOverrideMiKwh, setBattery, setStart, setHasHeatPump, setHomePence, setPublicPence,
    setOffpeakPence, setOffpeakWindow, setChargingLocation, setNetworkId,
  } = vehicle;
  const {
    playOpen, estimate, error, errorSource, loading, estimateRevealCount, savedLabel,
    fillOpen, fillOdo, fillQty, fillUnit, fillPrice, fillBrim, fillWhen, fillStationId,
    stale, carOpen, resultOpen, showAllForecourts, externalPriceOverride, externalPriceSeq,
    stationId, setPlayOpen, setPlay, setPlayEngaged, setFillOpen, setFillOdo, setFillQty,
    setFillUnit, setFillPrice, setFillBrim, setFillWhen, setFillStationId, setCarOpen,
    setResultOpen, setShowAllForecourts,
  } = result;

  const garage = asList(vehicles);
  const selectedVehicle = garage.find((v) => v.id === vehicleId);
  const effectivePropulsion =
    vehicleId !== "inline" && selectedVehicle
      ? ((selectedVehicle.propulsion as typeof propulsion) || propulsion)
      : propulsion;
  const savedElectric =
    selectedVehicle?.propulsion === "bev" || selectedVehicle?.propulsion === "phev";
  const savedBev = selectedVehicle?.propulsion === "bev";
  const savedPhev = selectedVehicle?.propulsion === "phev";
  const electricTrip =
    effectivePropulsion === "bev" || effectivePropulsion === "phev" || savedElectric;

  const actions = useEstimateActions({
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
  });
  const { fillStations } = useEstimateEffects({
    userId,
    trip,
    vehicle,
    result,
    effectivePropulsion,
    selectedVehicle,
    savedBev,
    savedElectric,
    electricTrip,
    runMapsRef: actions.runMapsRef,
  });
  const onPlayReport = useCallback(
    (report: FuelPlayReport) => {
      setPlay(report.result);
      setPlayEngaged(report.engaged);
    },
    [setPlay, setPlayEngaged],
  );
  const {
    fuelName, playOk, pounds, band, hmrc, mapProps, originDescribedBy, destDescribedBy,
    bias, carLabel, fallbackPumpPrice, fuelSeed, fuelSeedKey, showFuelPlay,
  } = useEstimateModel({
    trip,
    vehicle,
    result,
    effectivePropulsion,
    electricTrip,
    wide,
    reduce: Boolean(reduce),
    selectedVehicle,
    actions,
  });

  const playSlot = showFuelPlay ? (
    <FuelPlay
      routeMeters={estimate?.distanceMeters ?? 0}
      seed={fuelSeed}
      seedKey={fuelSeedKey}
      chargesPence={estimate?.cost.chargesPence ?? 0}
      propulsion={effectivePropulsion === "diesel" ? "diesel" : "petrol"}
      externalPriceOverride={externalPriceOverride}
      externalPriceSeq={externalPriceSeq}
      {...(estimate?.price?.source === "hardcoded-fallback"
        ? {
            priceNote: `Live pump prices are not connected, so this starts at ${fallbackPumpPrice.toFixed(0)} p per litre. Type the price on the sign.`,
          }
        : {})}
      onReport={onPlayReport}
    />
  ) : null;

  const shouldStagger = Boolean(estimate) && estimateRevealCount <= 1 && !reduce;
  const showResultDetail = wide || resultOpen;

  const resultSlot = (
    <div className={wide ? "relative min-h-[7rem]" : "relative min-h-[4.5rem]"}>
      <AnimatePresence initial={false}>
        {loading && !estimate ? (
          <motion.div key="skeleton" {...fadeMotion} aria-busy="true">
            <Card {...(wide ? {} : { className: "border-0 p-0" })}>
              <Skeleton className="mb-3 h-16 w-48" />
              <Skeleton className="h-4 w-24" />
            </Card>
          </motion.div>
        ) : null}
        {estimate ? (
          <EstimateResult
            key="result"
            estimate={estimate}
            wide={wide}
            reduce={Boolean(reduce)}
            loading={loading}
            shouldStagger={shouldStagger}
            unit={unit}
            fuelName={fuelName}
            pounds={pounds}
            band={band}
            playOk={Boolean(playOk)}
            playSlot={playSlot}
            selectedRouteId={selectedRouteId}
            onSelectAlternative={actions.applyAlternative}
            resultOpen={resultOpen}
            onToggleResult={() => setResultOpen((open) => !open)}
            showResultDetail={showResultDetail}
            stale={stale}
            isDemo={isDemo}
            savedLabel={savedLabel}
            vehicleId={vehicleId}
            savedBev={savedBev}
            stationId={stationId}
            showAllForecourts={showAllForecourts}
            onToggleForecourts={() => setShowAllForecourts((v) => !v)}
            onPickForecourt={actions.pickForecourt}
            hmrc={hmrc}
            onRefresh={() => void actions.runEstimate(actions.buildEstimateBody())}
            onSaveVehicle={() => void actions.saveVehicle()}
            onSaveJourney={() => void actions.saveJourney()}
            onOpenFill={() => setFillOpen(true)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );

  const errorLine = error ? (
    <InlineNote
      id={errorSource === "maps" ? "maps-error" : "trip-error"}
      className={wide ? "mb-2" : "px-3 pt-2"}
    >
      {error}
    </InlineNote>
  ) : null;

  return (
    <div className="relative mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border">
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
          <Suspense
            fallback={
              <div className="h-full min-h-40" aria-busy="true">
                <Skeleton className="h-full w-full" />
              </div>
            }
          >
            <RouteMap {...mapProps} />
          </Suspense>
        </div>

        {pinArmed ? <PinHud
            focusStop={focusStop}
            wide={wide}
            isSet={focusStop === "origin" ? Boolean(originPin) : focusStop === "destination" ? Boolean(destPin) : false}
            onCancel={() => setPinArmed(false)} /> : null}

        {wide ? (
          <aside className="absolute left-3 top-3 z-10 max-h-[calc(100%-1.5rem)] w-[min(24rem,calc(100%-1.5rem))] overflow-y-auto">
            <Card>
              <EstimateComposer
                trip={trip}
                vehicle={vehicle}
                result={result}
                actions={actions}
                effectivePropulsion={effectivePropulsion}
                wide={wide}
                carLabel={carLabel}
                bias={bias}
                originDescribedBy={originDescribedBy}
                destDescribedBy={destDescribedBy}
              />
            </Card>
          </aside>
        ) : null}

        {wide ? (
          <div className="absolute right-3 top-3 z-10 max-h-[calc(100%-1.5rem)] w-[min(21rem,calc(100%-1.5rem))] overflow-y-auto">
            {errorLine}
            {resultSlot}
            {estimate || !playSlot ? null : playOpen ? (
              <Card>
                {playSlot}
                <Button title="Hide the fuel price sliders" type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setPlayOpen(false)}>
                  Hide
                </Button>
              </Card>
            ) : (
              <Button type="button" variant="outline" className="ml-auto flex" title="Try different fuel prices, mpg and speeds" onClick={() => setPlayOpen(true)}>
                Play with fuel prices
              </Button>
            )}
          </div>
        ) : null}
      </div>

      {wide ? null : (
        <>
          {error || loading || estimate || showFuelPlay ? (
            <div className="max-h-[45%] shrink-0 overflow-y-auto border-t border-border bg-surface">
              {errorLine}
              {resultSlot}
              {estimate ? null : playSlot}
            </div>
          ) : null}
          <div className="shrink-0 border-t border-border bg-surface px-3 pb-3 pt-2">
            <div className="grid grid-cols-3 gap-1">
              <Button
                title="Set where the trip starts"
                type="button"
                variant="outline"
                className="h-auto min-w-0 flex-col items-stretch gap-0 py-1"
                onClick={() => {
                  setFocusStop("origin");
                  setComposerOpen(true);
                  setTripOpen(true);
                }}
              >
                <span className="text-xs text-text-muted">From</span>
                <span className="truncate text-sm">{origin || "Set"}</span>
              </Button>
              <Button
                title="Set where the trip ends"
                type="button"
                variant="outline"
                className="h-auto min-w-0 flex-col items-stretch gap-0 py-1"
                onClick={() => {
                  setFocusStop("destination");
                  setComposerOpen(true);
                  setTripOpen(true);
                }}
              >
                <span className="text-xs text-text-muted">To</span>
                <span className="truncate text-sm">{destination || "Set"}</span>
              </Button>
              <Button
                title="Choose the car for this trip"
                type="button"
                variant="outline"
                className="h-auto min-w-0 flex-col items-stretch gap-0 py-1"
                onClick={() => setCarOpen(true)}
              >
                <span className="text-xs text-text-muted">Car</span>
                <span className="truncate text-sm">{carLabel}</span>
              </Button>
            </div>
          </div>
          <Sheet open={tripOpen} onOpenChange={setTripOpen}>
            <SheetContent
              side={isTablet ? "left" : "bottom"}
              title="Edit trip"
              className="overflow-y-auto safe-pb"
            >
              <SheetTitle className="font-display mb-3 text-xl">Edit trip</SheetTitle>
              <EstimateComposer
                trip={trip}
                vehicle={vehicle}
                result={result}
                actions={actions}
                effectivePropulsion={effectivePropulsion}
                wide={wide}
                carLabel={carLabel}
                bias={bias}
                originDescribedBy={originDescribedBy}
                destDescribedBy={destDescribedBy}
              />
            </SheetContent>
          </Sheet>
        </>
      )}

      {carOpen ? (
        <Suspense fallback={null}>
          <VehicleSheet
            open={carOpen}
            onOpenChange={setCarOpen}
            wide={wide}
            tablet={isTablet}
            garage={garage}
            vehicleId={vehicleId}
            setVehicleId={actions.selectSavedOrInlineVehicle}
            electricTrip={electricTrip}
            chargingLocation={chargingLocation}
            setChargingLocation={setChargingLocation}
            networkId={networkId}
            setNetworkId={setNetworkId}
            evNetworks={evNetworks}
            homePence={homePence}
            setHomePence={setHomePence}
            publicPence={publicPence}
            setPublicPence={setPublicPence}
            offpeakPence={offpeakPence}
            setOffpeakPence={setOffpeakPence}
            offpeakWindow={offpeakWindow}
            setOffpeakWindow={setOffpeakWindow}
            hasHeatPump={hasHeatPump}
            setHasHeatPump={setHasHeatPump}
            catalogue={catalogue}
            catalogueOpen={catalogueOpen}
            setCatalogueOpen={setCatalogueOpen}
            onPickCar={actions.onPickCar}
            onPickFromReg={actions.onPickFromReg}
            applyVes={actions.applyVes}
            propulsion={propulsion}
            setPropulsion={setPropulsion}
            vehicleKind={vehicleKind}
            setVehicleKind={setVehicleKind}
            vehicleYear={vehicleYear}
            setVehicleYear={setVehicleYear}
            euroStatus={euroStatus}
            setEuroStatus={setEuroStatus}
            setEuroFromDvla={setEuroFromDvla}
            mpg={mpg}
            setMpg={setMpg}
            overrideMpg={overrideMpg}
            setOverrideMpg={setOverrideMpg}
            miKwh={miKwh}
            setMiKwh={setMiKwh}
            overrideMiKwh={overrideMiKwh}
            setOverrideMiKwh={setOverrideMiKwh}
            tank={tank}
            setTank={setTank}
            battery={battery}
            setBattery={setBattery}
            start={start}
            setStart={setStart}
            onUseCar={() => {
              setCarOpen(false);
              actions.scheduleEstimate();
            }}
          />
        </Suspense>
      ) : null}

      <EstimateFillDialog
        open={fillOpen}
        onOpenChange={setFillOpen}
        savedBev={savedBev}
        savedPhev={savedPhev}
        onSubmit={actions.submitFill}
        fillOdo={fillOdo}
        setFillOdo={setFillOdo}
        fillQty={fillQty}
        setFillQty={setFillQty}
        fillUnit={fillUnit}
        setFillUnit={setFillUnit}
        fillPrice={fillPrice}
        setFillPrice={setFillPrice}
        fillBrim={fillBrim}
        setFillBrim={setFillBrim}
        fillWhen={fillWhen}
        setFillWhen={setFillWhen}
        fillStationId={fillStationId}
        setFillStationId={setFillStationId}
        fillStations={fillStations}
      />
    </div>
  );
}
