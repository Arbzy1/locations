import { Button } from "../../ui/button";

type Props = {
  stale: boolean;
  isDemo: boolean;
  savedLabel: "vehicle" | "journey" | null;
  vehicleId: string;
  savedBev: boolean;
  onRefresh: () => void;
  onSaveVehicle: () => void;
  onSaveJourney: () => void;
  onOpenFill: () => void;
};

/** Refresh, save car/journey and fill-up actions under the estimate breakdown. */
export default function EstimateResultActions({
  stale,
  isDemo,
  savedLabel,
  vehicleId,
  savedBev,
  onRefresh,
  onSaveVehicle,
  onSaveJourney,
  onOpenFill,
}: Props) {
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {stale ? (
        <Button
          title="Re-run live estimate for this journey"
          type="button"
          onClick={onRefresh}
        >
          Refresh live estimate
        </Button>
      ) : null}
      <Button
        title={
          isDemo
            ? "Demo account cannot save cars"
            : savedLabel === "vehicle"
              ? "Saved"
              : "Save this car"
        }
        type="button"
        variant="outline"
        disabled={isDemo}
        onClick={onSaveVehicle}
      >
        {savedLabel === "vehicle" ? "Saved" : "Save this car"}
      </Button>
      <Button
        title={
          isDemo
            ? "Demo account cannot save journeys"
            : savedLabel === "journey"
              ? "Saved"
              : "Save journey"
        }
        type="button"
        variant="outline"
        disabled={isDemo}
        onClick={onSaveJourney}
      >
        {savedLabel === "journey" ? "Saved" : "Save journey"}
      </Button>
      {vehicleId !== "inline" ? (
        <Button
          title={
            isDemo
              ? "Demo account cannot log fill-ups"
              : savedBev
                ? "Log a charge"
                : "Log a fill-up"
          }
          type="button"
          variant="outline"
          disabled={isDemo}
          onClick={onOpenFill}
        >
          {savedBev ? "Log a charge" : "Log a fill-up"}
        </Button>
      ) : null}
    </div>
  );
}
