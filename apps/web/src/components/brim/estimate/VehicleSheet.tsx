import type { Dispatch, SetStateAction } from "react";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Sheet, SheetContent, SheetTitle } from "../../ui/sheet";
import { FormItem } from "../../ui/form";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Switch } from "../../ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { RegLookup, type VesSummary } from "../RegLookup";
import { VehicleCatalogue, type CatalogueVehicle } from "../VehicleCatalogue";
import type { EvNetworkRow, Propulsion, Vehicle, VehicleKind } from "../../../lib/brim/estimate/types";

function savedCarOptionLabel(v: Vehicle): string {
  return v.nickname?.trim() || [v.make, v.model].filter(Boolean).join(" ").trim() || v.propulsion;
}

export function VehicleSheet({
  open,
  onOpenChange,
  wide,
  tablet = false,
  garage,
  vehicleId,
  setVehicleId,
  electricTrip,
  chargingLocation,
  setChargingLocation,
  networkId,
  setNetworkId,
  evNetworks,
  homePence,
  setHomePence,
  publicPence,
  setPublicPence,
  offpeakPence,
  setOffpeakPence,
  offpeakWindow,
  setOffpeakWindow,
  hasHeatPump,
  setHasHeatPump,
  catalogue,
  catalogueOpen,
  setCatalogueOpen,
  onPickCar,
  onPickFromReg,
  applyVes,
  propulsion,
  setPropulsion,
  vehicleKind,
  setVehicleKind,
  vehicleYear,
  setVehicleYear,
  euroStatus,
  setEuroStatus,
  setEuroFromDvla,
  mpg,
  setMpg,
  overrideMpg,
  setOverrideMpg,
  miKwh,
  setMiKwh,
  overrideMiKwh,
  setOverrideMiKwh,
  tank,
  setTank,
  battery,
  setBattery,
  start,
  setStart,
  onUseCar,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wide: boolean;
  tablet?: boolean;
  garage: Vehicle[];
  vehicleId: string;
  setVehicleId: (id: string) => void;
  electricTrip: boolean;
  chargingLocation: "home" | "public";
  setChargingLocation: (value: "home" | "public") => void;
  networkId: string;
  setNetworkId: (id: string) => void;
  evNetworks: EvNetworkRow[];
  homePence: string;
  setHomePence: (value: string) => void;
  publicPence: string;
  setPublicPence: (value: string) => void;
  offpeakPence: string;
  setOffpeakPence: (value: string) => void;
  offpeakWindow: string;
  setOffpeakWindow: (value: string) => void;
  hasHeatPump: boolean;
  setHasHeatPump: Dispatch<SetStateAction<boolean>>;
  catalogue: CatalogueVehicle | null;
  catalogueOpen: boolean;
  setCatalogueOpen: (open: boolean) => void;
  onPickCar: (next: CatalogueVehicle | null) => void;
  onPickFromReg: (vehicle: CatalogueVehicle, vrm: string, ves: VesSummary) => void;
  applyVes: (ves: VesSummary, vrm: string) => void;
  propulsion: Propulsion;
  setPropulsion: (value: Propulsion) => void;
  vehicleKind: VehicleKind;
  setVehicleKind: (value: VehicleKind) => void;
  vehicleYear: string;
  setVehicleYear: (value: string) => void;
  euroStatus: string;
  setEuroStatus: (value: string) => void;
  setEuroFromDvla: (value: boolean) => void;
  mpg: string;
  setMpg: (value: string) => void;
  overrideMpg: string;
  setOverrideMpg: (value: string) => void;
  miKwh: string;
  setMiKwh: (value: string) => void;
  overrideMiKwh: string;
  setOverrideMiKwh: (value: string) => void;
  tank: string;
  setTank: (value: string) => void;
  battery: string;
  setBattery: (value: string) => void;
  start: string;
  setStart: (value: string) => void;
  onUseCar: () => void;
}) {
  const activePence = chargingLocation === "public" ? publicPence : homePence;
  const setActivePence = chargingLocation === "public" ? setPublicPence : setHomePence;

  const fields = (
    <>
      <h2 className="font-display mb-4 pr-10 text-xl">The car on this trip</h2>
      {garage.length > 0 ? (
        <FormItem>
          <Label htmlFor="vs-saved-vehicle">Saved vehicle</Label>
          <Select value={vehicleId} onValueChange={setVehicleId}>
            <SelectTrigger id="vs-saved-vehicle" title="Saved vehicle">
              <SelectValue placeholder="Type details this time" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="inline">Type details this time</SelectItem>
              {garage.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {savedCarOptionLabel(v)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormItem>
      ) : null}
      {electricTrip ? (
        <>
          <p className="mb-3 text-sm text-text-muted">
            Petrol and diesel prices come from the government feed. EV charging prices use your tariff
            or the public network table, and you can adjust them for this trip.
          </p>
          <FormItem>
            <Label htmlFor="vs-charge-where">Charge where</Label>
            <Select
              value={chargingLocation}
              onValueChange={(v) => setChargingLocation(v as "home" | "public")}
            >
              <SelectTrigger id="vs-charge-where" title="Where you charge">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="home">Home</SelectItem>
                <SelectItem value="public">Public network</SelectItem>
              </SelectContent>
            </Select>
          </FormItem>
          {chargingLocation === "public" ? (
            <FormItem>
              <Label htmlFor="vs-network">Network</Label>
              <Select
                value={networkId || "custom"}
                onValueChange={(id) => {
                  if (id === "custom") {
                    setNetworkId("");
                    return;
                  }
                  setNetworkId(id);
                  const row = evNetworks.find((n) => n.id === id);
                  if (row) setPublicPence(String(row.pencePerKwh));
                }}
              >
                <SelectTrigger id="vs-network" title="Public charging network">
                  <SelectValue placeholder="Pick a network or custom rate" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="custom">Custom price (any charger)</SelectItem>
                  {evNetworks.map((n) => (
                    <SelectItem key={n.id} value={n.id}>
                      {n.network} ({n.speed.toUpperCase()} · {n.pencePerKwh}p)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          ) : null}
          <FormItem>
            <Label htmlFor="ev-pence">
              {chargingLocation === "public" ? "Public charger p/kWh" : "Home p/kWh"}
            </Label>
            <Input
              title="Electricity price in pence per kWh"
              id="ev-pence"
              value={activePence}
              onChange={(ev) => setActivePence(ev.target.value)}
              className="tabular-nums font-mono"
              inputMode="decimal"
              enterKeyHint="next"
            />
          </FormItem>
          {chargingLocation === "home" ? (
            <>
              <FormItem>
                <Label htmlFor="offpeak-pence">Off-peak p/kWh (optional)</Label>
                <Input
                  title="Off-peak p/kWh (optional)"
                  id="offpeak-pence"
                  value={offpeakPence}
                  onChange={(ev) => setOffpeakPence(ev.target.value)}
                  className="tabular-nums font-mono"
                  inputMode="decimal"
                  enterKeyHint="next"
                />
              </FormItem>
              <FormItem>
                <Label htmlFor="offpeak-window">Off-peak window</Label>
                <Input
                  title="Off-peak window"
                  id="offpeak-window"
                  value={offpeakWindow}
                  onChange={(ev) => setOffpeakWindow(ev.target.value)}
                  placeholder="00:30-05:30"
                />
              </FormItem>
            </>
          ) : null}
          {vehicleId !== "inline" ? (
            <FormItem>
              <Label htmlFor="saved-start">Starting charge % (0 to 100)</Label>
              <Input
                title="Starting battery charge percentage"
                id="saved-start"
                value={start}
                onChange={(ev) => setStart(ev.target.value)}
                className="tabular-nums font-mono"
                inputMode="decimal"
                enterKeyHint="next"
              />
            </FormItem>
          ) : null}
          <FormItem>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Switch
                title="Car has a heat pump"
                checked={hasHeatPump}
                onCheckedChange={setHasHeatPump}
              />
              Heat pump
            </label>
          </FormItem>
        </>
      ) : null}
      {vehicleId === "inline" ? (
        <>
          <FormItem>
            <RegLookup
              onPick={onPickFromReg}
              onChangeCar={() => setCatalogueOpen(true)}
              onVesOnly={applyVes}
            />
          </FormItem>
          <FormItem>
            <VehicleCatalogue
              selected={catalogue}
              onSelect={onPickCar}
              open={catalogueOpen}
              onOpenChange={setCatalogueOpen}
            />
          </FormItem>
          {catalogue ? (
            <FormItem>
              <span className="mb-1 block text-xs text-text-muted">Propulsion</span>
              <Badge>
                {catalogue.propulsion === "bev"
                  ? "Electric"
                  : catalogue.propulsion === "phev"
                    ? "Plug-in hybrid"
                    : catalogue.propulsion === "hybrid"
                      ? "Hybrid"
                      : catalogue.propulsion === "diesel"
                        ? "Diesel"
                        : "Petrol"}
              </Badge>
            </FormItem>
          ) : (
            <FormItem>
              <Label htmlFor="vs-propulsion">Propulsion</Label>
              <Select value={propulsion} onValueChange={(v) => setPropulsion(v as Propulsion)}>
                <SelectTrigger id="vs-propulsion" title="Fuel or propulsion">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="petrol">Petrol</SelectItem>
                  <SelectItem value="diesel">Diesel</SelectItem>
                  <SelectItem value="hybrid">Hybrid</SelectItem>
                  <SelectItem value="phev">Plug-in hybrid</SelectItem>
                  <SelectItem value="bev">Electric</SelectItem>
                </SelectContent>
              </Select>
            </FormItem>
          )}
          <FormItem>
            <Label htmlFor="vs-vehicle-class">Vehicle class</Label>
            <Select value={vehicleKind} onValueChange={(v) => setVehicleKind(v as VehicleKind)}>
              <SelectTrigger id="vs-vehicle-class" title="Vehicle class">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="car">Car</SelectItem>
                <SelectItem value="van">Van</SelectItem>
                <SelectItem value="motorcycle">Motorcycle</SelectItem>
              </SelectContent>
            </Select>
          </FormItem>
          <FormItem>
            <Label htmlFor="year">Year of first registration</Label>
            <Input
              title="Year of first registration"
              id="year"
              className="tabular-nums font-mono"
              inputMode="numeric"
              enterKeyHint="next"
              value={vehicleYear}
              onChange={(ev) => setVehicleYear(ev.target.value)}
              placeholder="Optional"
            />
          </FormItem>
          <FormItem>
            <Label htmlFor="vs-euro">Euro standard</Label>
            <Select
              value={euroStatus || "unknown"}
              onValueChange={(v) => {
                setEuroStatus(v === "unknown" ? "" : v);
                setEuroFromDvla(false);
              }}
            >
              <SelectTrigger id="vs-euro" title="Euro emissions standard">
                <SelectValue placeholder="Unknown" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unknown">Unknown</SelectItem>
                <SelectItem value="Euro 3">Euro 3</SelectItem>
                <SelectItem value="Euro 4">Euro 4</SelectItem>
                <SelectItem value="Euro 5">Euro 5</SelectItem>
                <SelectItem value="Euro 6">Euro 6</SelectItem>
              </SelectContent>
            </Select>
          </FormItem>
          {propulsion === "bev" || (propulsion === "phev" && !catalogue) ? (
            <>
              <FormItem>
                <Label htmlFor="mikwh">{catalogue ? "Your mi/kWh (optional)" : "mi/kWh"}</Label>
                <Input
                  title="Efficiency in miles per kWh"
                  id="mikwh"
                  value={catalogue ? overrideMiKwh : miKwh}
                  onChange={(ev) =>
                    catalogue ? setOverrideMiKwh(ev.target.value) : setMiKwh(ev.target.value)
                  }
                  className="tabular-nums font-mono"
                  inputMode="decimal"
                  enterKeyHint="next"
                  {...(catalogue ? { placeholder: "Leave blank to use the official figure" } : {})}
                />
              </FormItem>
              <FormItem>
                <Label htmlFor="battery">Usable battery kWh</Label>
                <Input
                  title="Usable battery kWh"
                  id="battery"
                  value={battery}
                  onChange={(ev) => setBattery(ev.target.value)}
                  className="tabular-nums font-mono"
                  inputMode="decimal"
                  enterKeyHint="next"
                />
              </FormItem>
              <FormItem>
                <Label htmlFor="start">Starting charge % (0 to 100)</Label>
                <Input
                  title="Starting battery charge percentage"
                  id="start"
                  value={start}
                  onChange={(ev) => setStart(ev.target.value)}
                  className="tabular-nums font-mono"
                  inputMode="decimal"
                  enterKeyHint="done"
                />
              </FormItem>
            </>
          ) : null}
          {propulsion === "phev" && catalogue ? (
            <>
              <FormItem>
                <Label htmlFor="battery">Usable battery kWh</Label>
                <Input
                  title="Usable battery kWh"
                  id="battery"
                  value={battery}
                  onChange={(ev) => setBattery(ev.target.value)}
                  className="tabular-nums font-mono"
                  inputMode="decimal"
                  enterKeyHint="next"
                />
              </FormItem>
              <FormItem>
                <Label htmlFor="start">Starting charge % (0 to 100)</Label>
                <Input
                  title="Starting battery charge percentage"
                  id="start"
                  value={start}
                  onChange={(ev) => setStart(ev.target.value)}
                  className="tabular-nums font-mono"
                  inputMode="decimal"
                  enterKeyHint="next"
                />
              </FormItem>
            </>
          ) : null}
          {propulsion !== "bev" ? (
            <>
              {propulsion !== "phev" || catalogue ? (
                <FormItem>
                  <Label htmlFor="mpg">{catalogue ? "Your mpg (optional)" : "mpg"}</Label>
                  <Input
                    title="Fuel economy in mpg"
                    id="mpg"
                    value={catalogue ? overrideMpg : mpg}
                    onChange={(ev) =>
                      catalogue ? setOverrideMpg(ev.target.value) : setMpg(ev.target.value)
                    }
                    className="tabular-nums font-mono"
                    inputMode="decimal"
                    enterKeyHint="next"
                    {...(catalogue ? { placeholder: "Leave blank to use the official figure" } : {})}
                  />
                </FormItem>
              ) : null}
              <FormItem>
                <Label htmlFor="tank">Tank size (litres)</Label>
                <Input
                  title="Tank size (litres)"
                  id="tank"
                  value={tank}
                  onChange={(ev) => setTank(ev.target.value)}
                  className="tabular-nums font-mono"
                  inputMode="decimal"
                  enterKeyHint="done"
                />
              </FormItem>
            </>
          ) : null}
        </>
      ) : null}
      <Button title="Use this car" type="button" className="mt-2 w-full" onClick={onUseCar}>
        Use this car
      </Button>
    </>
  );

  if (wide || tablet) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="left" title="The car on this trip" className="overflow-y-auto">
          <SheetTitle className="sr-only">The car on this trip</SheetTitle>
          {fields}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent title="The car on this trip" className="overflow-y-auto safe-pb">
        <SheetTitle className="sr-only">The car on this trip</SheetTitle>
        {fields}
      </SheetContent>
    </Sheet>
  );
}
