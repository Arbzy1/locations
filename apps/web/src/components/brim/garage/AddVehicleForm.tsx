import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../ui/accordion";
import { Button } from "../../ui/button";
import { Form, FormItem } from "../../ui/form";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { RegLookup } from "../RegLookup";
import { VehicleCatalogue, type CatalogueVehicle } from "../VehicleCatalogue";
import { euroFromVes } from "../../../lib/brim/estimate/vehicle-label";
import type { AddCarForm } from "./useGarageForms";
import type { useGarageActions } from "./useGarageActions";
import type { VesSummary } from "../RegLookup";

type Props = {
  isDemo: boolean;
  unit: "mi" | "km";
  addCar: AddCarForm;
  actions: ReturnType<typeof useGarageActions>;
};

/** Add a vehicle by registration/catalogue lookup or manual entry. */
export default function AddVehicleForm({ isDemo, unit, addCar, actions }: Props) {
  const {
    catalogue, catalogueOpen, pendingVrm, pendingVes,
    manualNick, manualKind, manualPropulsion, manualMake, manualModel, manualYear,
    manualEuro, manualCons, manualTank, manualBatt, manualVrm,
    setCatalogue, setCatalogueOpen, setPendingVrm, setPendingVes, setManualNick,
    setManualKind, setManualPropulsion, setManualMake, setManualModel, setManualYear,
    setManualEuro, setManualCons, setManualTank, setManualBatt, setManualVrm,
  } = addCar;
  const { addFromCatalogue, addManualCar } = actions;
  return (
    <fieldset disabled={isDemo} className="grid gap-4 disabled:opacity-60">
      <RegLookup
        onPick={(vehicleHit, vrm, ves) => {
          setPendingVrm(vrm);
          setPendingVes(ves);
          setCatalogue(vehicleHit);
        }}
        onChangeCar={() => setCatalogueOpen(true)}
        onVesOnly={(ves: VesSummary, vrm: string) => {
          setPendingVrm(vrm);
          setPendingVes(ves);
          if (ves.make) setManualMake(ves.make);
          if (ves.year !== undefined) setManualYear(String(ves.year));
          setManualPropulsion(ves.propulsion);
          const euro = euroFromVes(ves.euroStatus);
          if (euro) setManualEuro(euro);
          setManualVrm(vrm);
        }}
      />
      <VehicleCatalogue
        selected={catalogue}
        onSelect={(next: CatalogueVehicle | null) => {
          setCatalogue(next);
          if (next) void addFromCatalogue(next, pendingVrm, pendingVes);
        }}
        open={catalogueOpen}
        onOpenChange={setCatalogueOpen}
      />
      {catalogue && pendingVrm ? (
        <Button
          title="Add this car to your garage"
          type="button"
          onClick={() => void addFromCatalogue(catalogue, pendingVrm, pendingVes)}
        >
          Add this car
        </Button>
      ) : null}

      <Accordion type="single" collapsible>
        <AccordionItem value="manual">
          <AccordionTrigger title="Add a car, van, or motorcycle manually">
            Or enter a car, van, or motorcycle manually
          </AccordionTrigger>
          <AccordionContent>
            <Form onSubmit={(e) => void addManualCar(e)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormItem>
                  <Label htmlFor="man-nick">Nickname</Label>
                  <Input
                    id="man-nick"
                    title="Vehicle nickname"
                    value={manualNick}
                    onChange={(e) => setManualNick(e.target.value)}
                    placeholder="Weekend bike, Work van..."
                  />
                </FormItem>
                <FormItem>
                  <Label htmlFor="man-class">Vehicle class</Label>
                  <Select
                    value={manualKind}
                    onValueChange={(v) => setManualKind(v as "car" | "van" | "motorcycle")}
                  >
                    <SelectTrigger id="man-class" title="Vehicle class">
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
                  <Label htmlFor="man-propulsion">Propulsion</Label>
                  <Select
                    value={manualPropulsion}
                    onValueChange={(v) =>
                      setManualPropulsion(v as "petrol" | "diesel" | "hybrid" | "phev" | "bev")
                    }
                  >
                    <SelectTrigger id="man-propulsion" title="Fuel or propulsion">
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
                <FormItem>
                  <Label htmlFor="man-euro">Euro standard</Label>
                  <Select
                    value={manualEuro || "unknown"}
                    onValueChange={(v) => setManualEuro(v === "unknown" ? "" : v)}
                  >
                    <SelectTrigger id="man-euro" title="Euro emissions standard">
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
                <FormItem>
                  <Label htmlFor="man-make">Make (optional)</Label>
                  <Input
                    id="man-make"
                    title="Vehicle make"
                    value={manualMake}
                    onChange={(e) => setManualMake(e.target.value)}
                    placeholder="Ford, Triumph..."
                  />
                </FormItem>
                <FormItem>
                  <Label htmlFor="man-model">Model (optional)</Label>
                  <Input
                    id="man-model"
                    title="Vehicle model"
                    value={manualModel}
                    onChange={(e) => setManualModel(e.target.value)}
                    placeholder="Transit, Tiger 900..."
                  />
                </FormItem>
                <FormItem>
                  <Label htmlFor="man-year">Year (optional)</Label>
                  <Input
                    id="man-year"
                    title="Year of first registration"
                    inputMode="numeric"
                    className="tabular-nums font-mono"
                    value={manualYear}
                    onChange={(e) => setManualYear(e.target.value)}
                    placeholder="2021"
                  />
                </FormItem>
                <FormItem>
                  <Label htmlFor="man-cons">
                    {manualPropulsion === "bev"
                      ? unit === "km"
                        ? "Consumption (kWh/100km)"
                        : "Efficiency (mi/kWh)"
                      : unit === "km"
                        ? "Consumption (L/100km)"
                        : "Economy (mpg)"}
                  </Label>
                  <Input
                    id="man-cons"
                    title="Real-world economy or efficiency"
                    inputMode="decimal"
                    className="tabular-nums font-mono"
                    value={manualCons}
                    onChange={(e) => setManualCons(e.target.value)}
                    placeholder="Optional"
                  />
                </FormItem>
                {manualPropulsion !== "bev" ? (
                  <FormItem>
                    <Label htmlFor="man-tank">Tank litres (optional)</Label>
                    <Input
                      id="man-tank"
                      title="Fuel tank size in litres"
                      inputMode="decimal"
                      className="tabular-nums font-mono"
                      value={manualTank}
                      onChange={(e) => setManualTank(e.target.value)}
                    />
                  </FormItem>
                ) : null}
                {manualPropulsion === "bev" || manualPropulsion === "phev" ? (
                  <FormItem>
                    <Label htmlFor="man-batt">Usable battery kWh (optional)</Label>
                    <Input
                      id="man-batt"
                      title="Usable battery capacity in kWh"
                      inputMode="decimal"
                      className="tabular-nums font-mono"
                      value={manualBatt}
                      onChange={(e) => setManualBatt(e.target.value)}
                    />
                  </FormItem>
                ) : null}
                <FormItem>
                  <Label htmlFor="man-vrm">UK registration (optional)</Label>
                  <Input
                    id="man-vrm"
                    title="UK registration plate"
                    className="tabular-nums font-mono"
                    value={manualVrm}
                    onChange={(e) => setManualVrm(e.target.value.toUpperCase())}
                    placeholder="AB12 CDE"
                  />
                </FormItem>
              </div>
              <Button title="Save manual vehicle" type="submit" className="mt-3">
                Save vehicle
              </Button>
            </Form>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      {isDemo ? (
        <p className="text-xs text-text-muted">The demo account cannot save vehicles.</p>
      ) : null}
    </fieldset>
  );
}
