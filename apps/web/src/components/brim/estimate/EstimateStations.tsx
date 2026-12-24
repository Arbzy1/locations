import { Button } from "../../ui/button";
import { formatBrimDetourKm } from "../../../lib/brim/units";
import { formatObservedAt, type Estimate } from "./estimate-types";

type Station = NonNullable<Estimate["cheapestFill"]>["stations"][number];

type Props = {
  stations: Station[];
  visibleStations: Station[];
  rankedCount: number;
  showAllForecourts: boolean;
  stationId?: string;
  unit: "mi" | "km";
  baselineLabel?: string;
  onToggleForecourts: () => void;
  onPickForecourt: (id: string, strategy: string | undefined, observedPence?: number) => void;
};

/** Cheapest corridor forecourts with optional expansion. */
export default function EstimateStations({
  visibleStations,
  rankedCount,
  showAllForecourts,
  stationId,
  unit,
  baselineLabel,
  onToggleForecourts,
  onPickForecourt,
}: Props) {
  if (visibleStations.length === 0) return null;
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs font-medium text-text-muted">Cheapest corridor forecourts</p>
      {visibleStations.map((st) => {
        const activeStation = stationId === st.stationId;
        return (
          <Button
            key={st.stationId}
            variant={activeStation ? "default" : "ghost"}
            title={`Use price at ${st.name}`}
            type="button"
            className="h-auto min-h-11 w-full flex-col items-stretch rounded-lg border border-border p-3 text-left"
            onClick={() => onPickForecourt(st.stationId, "cheapest-on-route", st.pence)}
          >
            <p className="text-sm font-medium" title={st.name}>
              {st.brand ? `${st.brand} ? ${st.name}` : st.name}
            </p>
            <p className="tabular-nums font-mono text-sm">
              {st.pence.toFixed(1)} ppl ? {formatObservedAt(st.observedAt)}
            </p>
            <p className="tabular-nums font-mono mt-1 text-xs opacity-80">
              {formatBrimDetourKm(st.detourKm, unit)} assumed detour ? save ?
              {(st.savingPence / 100).toFixed(2)} vs {baselineLabel}
            </p>
            {st.openingHours ? (
              <p className="mt-1 text-xs opacity-80">{st.openingHours}</p>
            ) : null}
          </Button>
        );
      })}
      {rankedCount > 3 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          title={showAllForecourts ? "Show fewer forecourts" : "Show more forecourts"}
          onClick={onToggleForecourts}
        >
          {showAllForecourts ? "Show top 3" : `Show ${Math.min(5, rankedCount)} forecourts`}
        </Button>
      ) : null}
    </div>
  );
}
