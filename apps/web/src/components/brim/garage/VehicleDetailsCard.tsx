import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../ui/accordion";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Form, FormItem } from "../../ui/form";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";
import type { Calibration, Vehicle } from "./types";
import type { VehicleMetaForm } from "./useGarageForms";

type Props = {
  vehicle: Vehicle;
  isDemo: boolean;
  bev: boolean;
  phev: boolean;
  electric: boolean;
  calib: Calibration | null;
  calibratedDisplay: string;
  meta: VehicleMetaForm;
  onSaveMeta: () => void;
  onSetDefault: () => void;
  onDeleteCar: () => void;
};

/** Selected vehicle metadata form, calibration note and save/default/delete actions. */
export default function VehicleDetailsCard({
  vehicle,
  isDemo,
  bev,
  phev,
  electric,
  calib,
  calibratedDisplay,
  meta,
  onSaveMeta,
  onSetDefault,
  onDeleteCar,
}: Props) {
  const {
    hasHeatPump, nickname, kind, year, euroStatus, tank, battery,
    manualEconomy, manualEconomyUnit, plateOpen,
    setHasHeatPump, setNickname, setKind, setYear, setEuroStatus, setTank, setBattery,
    setManualEconomy, setManualEconomyUnit, setPlateOpen,
  } = meta;
  return (
    <Card>
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveMeta();
        }}
      >
        <fieldset disabled={isDemo} className="grid gap-3 disabled:opacity-60">
          <FormItem>
            <Label htmlFor="nick">Nickname</Label>
            <Input
              title="Nickname"
              id="nick"
              enterKeyHint="next"
              value={nickname}
              onChange={(ev) => setNickname(ev.target.value)}
            />
          </FormItem>
          {vehicle.vrm ? (
            <FormItem>
              <p className="text-sm">Registration</p>
              <div className="flex items-center gap-2">
                <span className="tabular-nums font-mono text-sm">
                  {plateOpen ? vehicle.vrm : "Hidden"}
                </span>
                <Button
                  title={plateOpen ? "Hide registration" : "Show registration"}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPlateOpen((open) => !open)}
                >
                  {plateOpen ? "Hide registration" : "Show registration"}
                </Button>
              </div>
            </FormItem>
          ) : null}
          <FormItem>
            <Label htmlFor="edit-class">Vehicle class</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger id="edit-class" title="Vehicle class">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="car">Car</SelectItem>
                <SelectItem value="van">Van</SelectItem>
                <SelectItem value="motorcycle">Motorcycle</SelectItem>
              </SelectContent>
            </Select>
          </FormItem>
          <Accordion type="single" collapsible>
            <AccordionItem value="details">
              <AccordionTrigger title="Edit year, Euro standard, economy, and capacities">
                More details
              </AccordionTrigger>
              <AccordionContent>
                <div className="grid gap-3">
                  <FormItem>
                    <Label htmlFor="year">Year of first registration</Label>
                    <Input
                      title="Year of first registration"
                      id="year"
                      className="tabular-nums font-mono"
                      inputMode="numeric"
                      enterKeyHint="next"
                      value={year}
                      onChange={(ev) => setYear(ev.target.value)}
                      placeholder="Leave blank to clear"
                    />
                  </FormItem>
                  <FormItem>
                    <Label htmlFor="euro">
                      Euro standard
                      {vehicle.euro_status_source === "dvla" ? " (from DVLA)" : ""}
                    </Label>
                    <Input
                      title="Euro standard"
                      id="euro"
                      value={euroStatus}
                      onChange={(ev) => setEuroStatus(ev.target.value)}
                      placeholder="Euro 6"
                    />
                  </FormItem>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <FormItem>
                      <Label htmlFor="man-override">
                        Manual consumption override (optional)
                      </Label>
                      <Input
                        id="man-override"
                        title="Manual consumption figure"
                        className="tabular-nums font-mono"
                        inputMode="decimal"
                        value={manualEconomy}
                        onChange={(ev) => setManualEconomy(ev.target.value)}
                        placeholder="Leave blank for brochure/calibration"
                      />
                    </FormItem>
                    <FormItem>
                      <Label htmlFor="edit-economy-unit">Consumption unit</Label>
                      <Select
                        value={manualEconomyUnit}
                        onValueChange={(v) =>
                          setManualEconomyUnit(
                            v as "mpg" | "l/100km" | "mi/kWh" | "kWh/100km",
                          )
                        }
                      >
                        <SelectTrigger id="edit-economy-unit" title="Manual consumption unit">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {bev ? (
                            <>
                              <SelectItem value="mi/kWh">mi/kWh</SelectItem>
                              <SelectItem value="kWh/100km">kWh/100km</SelectItem>
                            </>
                          ) : phev ? (
                            <>
                              <SelectItem value="mpg">mpg</SelectItem>
                              <SelectItem value="l/100km">L/100km</SelectItem>
                              <SelectItem value="mi/kWh">mi/kWh</SelectItem>
                              <SelectItem value="kWh/100km">kWh/100km</SelectItem>
                            </>
                          ) : (
                            <>
                              <SelectItem value="mpg">mpg</SelectItem>
                              <SelectItem value="l/100km">L/100km</SelectItem>
                            </>
                          )}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  </div>
                  {electric ? (
                    <>
                      <FormItem>
                        <Label htmlFor="batt">Usable battery kWh</Label>
                        <Input
                          title="Usable battery kWh"
                          id="batt"
                          className="tabular-nums font-mono"
                          inputMode="decimal"
                          enterKeyHint="next"
                          value={battery}
                          onChange={(ev) => setBattery(ev.target.value)}
                        />
                      </FormItem>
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
                  {!bev ? (
                    <FormItem>
                      <Label htmlFor="tank">Tank litres</Label>
                      <Input
                        title="Tank litres"
                        id="tank"
                        className="tabular-nums font-mono"
                        inputMode="decimal"
                        enterKeyHint="done"
                        value={tank}
                        onChange={(ev) => setTank(ev.target.value)}
                      />
                    </FormItem>
                  ) : null}
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button title="Save vehicle details" type="submit">
              Save details
            </Button>
            <Button
              title="Make this your default vehicle"
              type="button"
              variant="outline"
              onClick={onSetDefault}
            >
              Make default
            </Button>
            <Button
              title="Delete this vehicle"
              type="button"
              variant="destructive"
              onClick={onDeleteCar}
            >
              Delete car
            </Button>
          </div>
        </fieldset>
      </Form>
      {calib ? (
        <p className="tabular-nums font-mono mt-4 text-sm text-text-muted">
          {calib.confidence === "calibrated"
            ? `Based on your last ${calib.sampleCount} brim-to-brim intervals${calibratedDisplay ? `, ${calibratedDisplay}` : ""}.`
            : calib.confidence === "building"
              ? `${calib.sampleCount} brim-to-brim interval${calib.sampleCount === 1 ? "" : "s"} so far. Need 3 for a personal figure.`
              : bev
                ? "No full charges yet."
                : "No brim fill-ups yet."}
        </p>
      ) : null}
    </Card>
  );
}
