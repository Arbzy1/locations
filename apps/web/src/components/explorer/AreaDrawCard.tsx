import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Circle, Pentagon, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { EjectField } from "../ui/eject-field";
import { InlineNote } from "../ui/states";
import { useUnits } from "../../lib/units";
import {
  formatDate,
  formatDistance,
  formatDuration,
  formatNumber,
  formatShortDate,
} from "../../utils/format";
import {
  DEFAULT_AREA_RADIUS_M,
  clampAreaRadius,
  isValidLatLon,
  type DrawnArea,
  type DrawnAreaStats,
  type LatLon,
} from "../../lib/explorer/area-draw";

export type AreaMode = "circle" | "polygon" | null;

type CardProps = {
  area: DrawnArea | null;
  mode: AreaMode;
  stats: DrawnAreaStats | null;
  suggestedCenter?: LatLon | null;
  onAreaChange: (area: DrawnArea | null) => void;
  onModeChange: (mode: AreaMode) => void;
  onStartDrawing?: () => void;
};

function radiusInputValue(radiusMeters: number, unit: "mi" | "km"): string {
  const factor = unit === "km" ? 1000 : 1609.344;
  return String(Number((radiusMeters / factor).toFixed(2)));
}

function AreaStatsSummary({ stats, compact = false }: { stats: DrawnAreaStats; compact?: boolean }) {
  const { timezone } = useUnits();
  return (
    <dl className={compact ? "grid grid-cols-3 gap-2 text-xs" : "grid grid-cols-2 gap-2 text-sm sm:grid-cols-3"}>
      <div className="rounded-lg border border-border bg-bg/50 p-2">
        <dt className="text-xs text-text-muted">Visits</dt>
        <dd className="mt-0.5 font-mono text-text">{formatNumber(stats.visits)}</dd>
      </div>
      <div className="rounded-lg border border-border bg-bg/50 p-2">
        <dt className="text-xs text-text-muted">Days</dt>
        <dd className="mt-0.5 font-mono text-text">{formatNumber(stats.days)}</dd>
      </div>
      <div className="rounded-lg border border-border bg-bg/50 p-2">
        <dt className="text-xs text-text-muted">Time</dt>
        <dd className="mt-0.5 font-mono text-text">
          {stats.minutes > 0 ? formatDuration(stats.minutes) : "0 min"}
        </dd>
      </div>
      {!compact && (
        <>
          <div className="rounded-lg border border-border bg-bg/50 p-2">
            <dt className="text-xs text-text-muted">First visit</dt>
            <dd className="mt-0.5 text-text">
              {stats.firstDate ? formatDate(stats.firstDate, timezone) : "None"}
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-bg/50 p-2">
            <dt className="text-xs text-text-muted">Last visit</dt>
            <dd className="mt-0.5 text-text">
              {stats.lastDate ? formatDate(stats.lastDate, timezone) : "None"}
            </dd>
          </div>
        </>
      )}
    </dl>
  );
}

function MatchingDays({ stats }: { stats: DrawnAreaStats }) {
  const days = stats.dates.slice(-14).reverse();
  if (!days.length) {
    if (!stats.visits) return null;
    return (
      <p className="mt-3 text-xs text-text-muted">
        Matching days are not available for this view. Switch area stats on the Hotspots map after
        the heatmap loads.
      </p>
    );
  }
  return (
    <div className="mt-3">
      <p className="text-xs font-medium text-text-muted">Matching days</p>
      <div className="mt-1 flex flex-wrap gap-1">
        {days.map((date) => (
          <Link
            key={date}
            to={`/day/${date}`}
            title={`Open ${date} in Day View`}
            className="inline-flex min-h-11 items-center rounded-lg border border-border px-2 text-xs text-accent hover:underline"
          >
            {formatShortDate(date)}
          </Link>
        ))}
      </div>
      {stats.dates.length > days.length && (
        <p className="mt-1 text-xs text-text-muted">
          Showing the {days.length} most recent of {stats.dates.length} days.
        </p>
      )}
    </div>
  );
}

/** Card in the Hotspots panel: draw, edit, keyboard centre + radius and stats. */
export function AreaDrawCard({
  area,
  mode,
  stats,
  suggestedCenter,
  onAreaChange,
  onModeChange,
  onStartDrawing,
}: CardProps) {
  const { unit } = useUnits();
  const factor = unit === "km" ? 1000 : 1609.344;
  const radiusUnit = unit === "km" ? "km" : "mi";
  const [lat, setLat] = useState(() => (suggestedCenter ? suggestedCenter.lat.toFixed(5) : ""));
  const [lon, setLon] = useState(() => (suggestedCenter ? suggestedCenter.lon.toFixed(5) : ""));
  const [radius, setRadius] = useState(() =>
    radiusInputValue(DEFAULT_AREA_RADIUS_M, unit),
  );
  const [formError, setFormError] = useState("");
  const seeded = useRef(Boolean(suggestedCenter));

  useEffect(() => {
    if (area?.kind === "circle") {
      setLat(area.center.lat.toFixed(5));
      setLon(area.center.lon.toFixed(5));
      setRadius(radiusInputValue(area.radiusMeters, unit));
      setFormError("");
      return;
    }
    if (!seeded.current && suggestedCenter) {
      seeded.current = true;
      setLat(suggestedCenter.lat.toFixed(5));
      setLon(suggestedCenter.lon.toFixed(5));
    }
  }, [area, unit, suggestedCenter]);

  const apply = (next: AreaMode) => {
    onModeChange(mode === next ? null : next);
    onStartDrawing?.();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const nextLat = Number(lat);
    const nextLon = Number(lon);
    const nextRadius = Number(radius);
    if (!isValidLatLon(nextLat, nextLon)) {
      setFormError("Enter a latitude from -90 to 90 and a longitude from -180 to 180.");
      return;
    }
    if (!Number.isFinite(nextRadius) || nextRadius <= 0) {
      setFormError(`Enter a radius greater than zero in ${radiusUnit}.`);
      return;
    }
    setFormError("");
    onAreaChange({
      kind: "circle",
      center: { lat: nextLat, lon: nextLon },
      radiusMeters: clampAreaRadius(nextRadius * factor),
    });
    onModeChange(null);
  };

  const finishPolygon =
    area?.kind === "polygon" && area.points.length >= 3;

  return (
    <Card className="mt-3">
      <CardTitle className="flex items-center gap-2 text-base">
        <Pentagon size={16} className="text-accent" />
        Area stats
      </CardTitle>
      <p className="mt-1 text-xs leading-relaxed text-text-muted">
        Draw a circle or polygon on the map to see visits, days and time inside it. Worked out in
        this browser from the heatmap you already loaded; nothing is sent to the server. Drag the
        handles to edit the area.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={mode === "circle" ? "default" : "outline"}
          aria-pressed={mode === "circle"}
          title={mode === "circle" ? "Cancel drawing a circle" : "Draw a circle on the map"}
          onClick={() => apply("circle")}
        >
          <Circle size={14} />
          {mode === "circle" ? "Cancel circle" : "Circle"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "polygon" ? "default" : "outline"}
          aria-pressed={mode === "polygon"}
          title={mode === "polygon" ? "Finish adding polygon corners" : "Draw a polygon on the map"}
          onClick={() => apply("polygon")}
        >
          <Pentagon size={14} />
          {mode === "polygon" ? "Finish polygon" : "Polygon"}
        </Button>
        {mode === "polygon" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Finish drawing this polygon"
            disabled={!finishPolygon}
            onClick={() => onModeChange(null)}
          >
            Done
          </Button>
        )}
        {area && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Clear the drawn area and its stats"
            onClick={() => {
              onAreaChange(null);
              onModeChange(null);
            }}
          >
            <Trash2 size={14} />
            Clear area
          </Button>
        )}
      </div>
      {mode && (
        <p className="mt-2 text-xs text-text-muted">
          {mode === "circle"
            ? "Tap the map to place the circle centre, then drag the handles or use the fields below."
            : "Tap the map to add corners. Add at least three, then press Finish polygon."}
        </p>
      )}

      <form className="mt-3 rounded-lg border border-border bg-bg/40 p-3" onSubmit={submit} aria-label="Circle from centre and radius">
        <p className="text-xs font-medium text-text">Centre and radius (keyboard friendly)</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <EjectField label="Latitude" htmlFor="area-centre-lat">
            <Input
              id="area-centre-lat"
              title="Area centre latitude in degrees"
              inputMode="decimal"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              placeholder="51.5"
            />
          </EjectField>
          <EjectField label="Longitude" htmlFor="area-centre-lon">
            <Input
              id="area-centre-lon"
              title="Area centre longitude in degrees"
              inputMode="decimal"
              value={lon}
              onChange={(e) => setLon(e.target.value)}
              placeholder="-0.1"
            />
          </EjectField>
          <EjectField
            label={`Radius (${radiusUnit})`}
            htmlFor="area-radius"
            className="col-span-2"
          >
            <Input
              id="area-radius"
              title={`Circle radius in ${radiusUnit === "km" ? "kilometres" : "miles"}`}
              inputMode="decimal"
              value={radius}
              onChange={(e) => setRadius(e.target.value)}
            />
          </EjectField>
        </div>
        {formError && <InlineNote className="mt-2">{formError}</InlineNote>}
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="mt-2"
          title="Show stats for this centre and radius"
        >
          Show circle stats
        </Button>
      </form>

      {area && (
        <div className="mt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
            <span>
              {area.kind === "circle"
                ? `Circle, radius ${formatDistance(area.radiusMeters, unit)}`
                : `Polygon with ${area.points.length} corner${area.points.length === 1 ? "" : "s"}`}
            </span>
            <span>In this browser only</span>
          </div>
          {stats ? (
            <>
              <AreaStatsSummary stats={stats} />
              {stats.visits === 0 ? (
                <p className="mt-2 text-sm text-text-muted">No visits inside this area.</p>
              ) : (
                <MatchingDays stats={stats} />
              )}
            </>
          ) : (
            <p className="text-sm text-text-muted">Heatmap data is not loaded yet.</p>
          )}
        </div>
      )}
    </Card>
  );
}

type OverlayProps = {
  area: DrawnArea | null;
  mode: AreaMode;
  stats: DrawnAreaStats | null;
  onAreaChange: (area: DrawnArea | null) => void;
  onModeChange: (mode: AreaMode) => void;
};

/** Compact controls over the map while drawing, and on phones while the sheet is closed. */
export function AreaMapOverlay({ area, mode, stats, onAreaChange, onModeChange }: OverlayProps) {
  if (!mode && !area) return null;
  const finish = () => onModeChange(null);
  const canFinishPolygon = area?.kind === "polygon" && area.points.length >= 3;
  return (
    <div
      role="region"
      aria-label="Area drawing on the map"
      className="pointer-events-auto absolute bottom-4 left-1/2 z-[450] w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-xl border border-border bg-surface/95 p-3 text-sm text-text shadow-lg backdrop-blur-sm"
    >
      {mode === "circle" && (
        <p className="text-xs text-text-muted">
          Tap the map to place the circle centre. The circle uses the current radius or a 500 m
          default.
        </p>
      )}
      {mode === "polygon" && (
        <p className="text-xs text-text-muted">
          Tap the map to add corners ({area?.kind === "polygon" ? area.points.length : 0} so far).
          Add at least three, then finish.
        </p>
      )}
      {!mode && area && stats && (
        <div className="mb-2">
          <AreaStatsSummary stats={stats} compact />
          {stats.firstDate && stats.lastDate && (
            <p className="mt-1 text-xs text-text-muted">
              First {formatDate(stats.firstDate)} to last {formatDate(stats.lastDate)}
            </p>
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {mode === "polygon" && (
          <Button
            type="button"
            size="sm"
            title="Finish drawing this polygon"
            disabled={!canFinishPolygon}
            onClick={finish}
          >
            Finish area
          </Button>
        )}
        {mode && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Cancel drawing without keeping changes"
            onClick={finish}
          >
            Cancel drawing
          </Button>
        )}
        {area && !mode && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Clear the drawn area and stats"
            onClick={() => onAreaChange(null)}
          >
            Clear area
          </Button>
        )}
      </div>
    </div>
  );
}
