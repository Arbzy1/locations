import type { ReactNode } from "react";
import { motion } from "motion/react";
import { arrivalCopy } from "@locations/brim/shared";
import { PumpReadout } from "../PumpReadout";
import { fadeMotion, enterMotion, revealMotion, staggerChildren } from "../../../lib/motion";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../ui/accordion";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { InlineNote } from "../../ui/states";
import { formatBrimConsumption, formatBrimDistance, formatBrimDuration } from "../../../lib/brim/units";
import EstimateCharges from "./EstimateCharges";
import EstimateStations from "./EstimateStations";
import EstimateResultActions from "./EstimateResultActions";
import { formatObservedAt, formatRouteLabel, priceSourceLabel, type Estimate } from "./estimate-types";

type Props = {
  estimate: Estimate;
  wide: boolean;
  reduce: boolean;
  loading: boolean;
  shouldStagger: boolean;
  unit: "mi" | "km";
  fuelName: string;
  pounds: number;
  band: string;
  playOk: boolean;
  playSlot: ReactNode;
  selectedRouteId?: string;
  onSelectAlternative: (id: string) => void;
  resultOpen: boolean;
  onToggleResult: () => void;
  showResultDetail: boolean;
  stale: boolean;
  isDemo: boolean;
  savedLabel: "vehicle" | "journey" | null;
  vehicleId: string;
  savedBev: boolean;
  stationId?: string;
  showAllForecourts: boolean;
  onToggleForecourts: () => void;
  onPickForecourt: (id: string, strategy: string | undefined, observedPence?: number) => void;
  hmrc: string | null;
  onRefresh: () => void;
  onSaveVehicle: () => void;
  onSaveJourney: () => void;
  onOpenFill: () => void;
};

/** Motion result card: headline cost, route alternatives, breakdown, charges and actions. */
export default function EstimateResult({
  estimate,
  wide,
  reduce,
  loading,
  shouldStagger,
  unit,
  fuelName,
  pounds,
  band,
  playOk,
  playSlot,
  selectedRouteId,
  onSelectAlternative,
  resultOpen,
  onToggleResult,
  showResultDetail,
  stale,
  isDemo,
  savedLabel,
  vehicleId,
  savedBev,
  stationId,
  showAllForecourts,
  onToggleForecourts,
  onPickForecourt,
  hmrc,
  onRefresh,
  onSaveVehicle,
  onSaveJourney,
  onOpenFill,
}: Props) {
  const rankedStations = estimate.cheapestFill?.stations ?? [];
  const visibleStations = showAllForecourts
    ? rankedStations.slice(0, 5)
    : rankedStations.slice(0, 3);
  const routeLabelFriendly = formatRouteLabel(estimate.routeLabel);
  return (
    <motion.section
      key="result"
      aria-live="polite"
      variants={staggerChildren}
      initial={shouldStagger ? "initial" : false}
      animate="animate"
      exit={reduce ? fadeMotion.exit : enterMotion.exit}
      transition={enterMotion.transition}
      className={
        wide
          ? "cq relative rounded-lg border border-border bg-surface p-4"
          : "cq relative bg-surface p-3"
      }
    >
      {loading ? <div className="absolute inset-0 z-10 bg-bg/40" aria-busy="true" /> : null}
      <motion.div variants={revealMotion}>
        <PumpReadout value={pounds} fractionDigits={playOk ? 2 : 0} />
      </motion.div>
      <motion.p variants={revealMotion} className="tabular-nums font-mono mt-2 text-text-muted">
        {band}
      </motion.p>

      <motion.div variants={revealMotion} className="mt-2 space-y-1 text-sm">
        <p className="tabular-nums font-mono text-text">
          {formatBrimDistance(estimate.distanceMeters, unit)}
          {" ? "}
          {formatBrimDuration(estimate.durationTrafficSeconds ?? estimate.durationSeconds)}
          {estimate.durationTrafficSeconds !== undefined &&
          Math.abs(estimate.durationTrafficSeconds - estimate.durationSeconds) >= 60
            ? ` (with traffic, vs ${formatBrimDuration(estimate.durationSeconds)} typical)`
            : ""}
          {estimate.roundTrip ? " ? Return" : ""}
        </p>
        {routeLabelFriendly ? (
          <p className="text-xs text-text-muted">{routeLabelFriendly}</p>
        ) : null}
        {estimate.energy.kwh || estimate.energy.litres ? (
          <p className="tabular-nums font-mono text-xs text-text-muted">
            {estimate.energy.kwh
              ? `${estimate.energy.kwh.battery.toFixed(1)} kWh battery (${estimate.energy.kwh.grid.toFixed(1)} kWh from grid)`
              : ""}
            {estimate.energy.kwh && estimate.energy.litres ? " + " : ""}
            {estimate.energy.litres
              ? `${estimate.energy.litres.point.toFixed(1)} L ${fuelName}`
              : ""}
          </p>
        ) : null}
      </motion.div>

      {estimate.alternatives && estimate.alternatives.length > 1 ? (
        <div className="mt-3 space-y-1.5" role="group" aria-label="Route alternatives">
          <p className="text-xs font-medium text-text-muted">Routes</p>
          <div className="grid gap-1.5">
            {estimate.alternatives.map((alt) => {
              const isSelected = (selectedRouteId ?? estimate.alternatives?.[0]?.id) === alt.id;
              const altPence = alt.totalPence?.point ?? alt.costPence;
              return (
                <Button
                  key={alt.id}
                  type="button"
                  variant={isSelected ? "default" : "outline"}
                  title={`Select ${alt.label}`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectAlternative(alt.id)}
                  className="h-auto min-h-11 w-full justify-between px-3 py-2 text-left"
                >
                  <span className="min-w-0 truncate text-xs">
                    <span className="block truncate font-medium">{alt.label}</span>
                    <span className="tabular-nums font-mono opacity-80">
                      {formatBrimDistance(alt.distanceMeters, unit)} ?{" "}
                      {formatBrimDuration(alt.durationTrafficSeconds ?? alt.durationSeconds)}
                    </span>
                  </span>
                  <span className="tabular-nums font-mono ml-2 shrink-0 text-sm font-semibold">
                    ?{(altPence / 100).toFixed(2)}
                  </span>
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}

      {playSlot}

      {estimate.warnings.map((w) => {
        const sev = w.severity ?? "warning";
        const key = `${w.code ?? ""}:${w.message}`;
        return sev === "info" ? (
          <p key={key} className="mt-2 text-sm text-text-muted">
            {w.message}
          </p>
        ) : (
          <InlineNote
            key={key}
            tone={sev === "blocking" ? "error" : "warning"}
            boxed={sev === "blocking"}
            live={false}
            className="mt-2"
          >
            {w.message}
          </InlineNote>
        );
      })}

      {wide ? null : (
        <Button
          title={resultOpen ? "Hide breakdown" : "Show cost breakdown"}
          type="button"
          variant="outline"
          className="mt-3 w-full"
          aria-expanded={resultOpen}
          onClick={onToggleResult}
        >
          {resultOpen ? "Hide breakdown" : "Breakdown"}
        </Button>
      )}
      {showResultDetail ? (
        <>
          {estimate.price ? (
            <p
              className={
                estimate.price.source === "hardcoded-fallback"
                  ? "mt-2 text-sm text-warning"
                  : "mt-2 text-sm text-text-muted"
              }
            >
              <span className="tabular-nums font-mono">
                {estimate.price.pence.toFixed(1)} {estimate.price.unit}
              </span>
              {" ? "}
              {priceSourceLabel(estimate.price.source)}
              {estimate.price.source !== "hardcoded-fallback"
                ? ` ? ${formatObservedAt(estimate.price.observedAt)}`
                : null}
            </p>
          ) : null}
          {visibleStations.length > 0 && estimate.cheapestFill ? (
            <EstimateStations
              stations={rankedStations}
              visibleStations={visibleStations}
              rankedCount={rankedStations.length}
              showAllForecourts={showAllForecourts}
              stationId={stationId}
              unit={unit}
              baselineLabel={estimate.cheapestFill?.baseline.label}
              onToggleForecourts={onToggleForecourts}
              onPickForecourt={onPickForecourt}
            />
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge className="border-walk/40 bg-walk/10 text-walk-strong">
              {estimate.consumption.label}
            </Badge>
            <span className="tabular-nums font-mono text-sm">
              {formatBrimConsumption(
                estimate.consumption.value,
                estimate.consumption.unit,
                unit,
                estimate.consumption.display,
              )}
            </span>
          </div>
          {estimate.energy.arrivalStateOfCharge ? (
            <p className="mt-2 text-sm">{arrivalCopy(estimate.energy.arrivalStateOfCharge)}</p>
          ) : null}
          {typeof estimate.co2Kg === "number" ? (
            <p className="tabular-nums font-mono mt-2 text-sm text-text-muted">
              About {estimate.co2Kg.toFixed(1)} kg CO?
            </p>
          ) : null}
          {hmrc ? (
            <p className="tabular-nums font-mono mt-2 text-sm text-text-muted">{hmrc}</p>
          ) : null}
          <div>
            <Accordion type="single" collapsible className="mt-2">
              <AccordionItem value="reasons">
                <AccordionTrigger title="Show calculation assumptions and adjustments">
                  How we got there
                </AccordionTrigger>
                <AccordionContent>
                  <ul className="list-disc space-y-1 pl-4">
                    {estimate.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>
          <EstimateCharges charges={estimate.charges} />
          <p className="mt-3 text-sm text-text-muted">
            This is an estimate. You remain responsible for paying or staying out. Cars, vans and
            motorcycles only; HGV, bus and taxi classes are not modelled.
          </p>
          <EstimateResultActions
            stale={stale}
            isDemo={isDemo}
            savedLabel={savedLabel}
            vehicleId={vehicleId}
            savedBev={savedBev}
            onRefresh={onRefresh}
            onSaveVehicle={onSaveVehicle}
            onSaveJourney={onSaveJourney}
            onOpenFill={onOpenFill}
          />
        </>
      ) : null}
    </motion.section>
  );
}
