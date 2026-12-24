import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../ui/dialog";
import { Form, FormItem } from "../../ui/form";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  savedBev: boolean;
  savedPhev: boolean;
  onSubmit: (e: React.FormEvent) => void;
  fillOdo: string;
  setFillOdo: (value: string) => void;
  fillQty: string;
  setFillQty: (value: string) => void;
  fillUnit: "litres" | "kwh";
  setFillUnit: (value: "litres" | "kwh") => void;
  fillPrice: string;
  setFillPrice: (value: string) => void;
  fillBrim: boolean;
  setFillBrim: (value: boolean) => void;
  fillWhen: string;
  setFillWhen: (value: string) => void;
  fillStationId: string;
  setFillStationId: (value: string) => void;
  fillStations: Array<{ id: string; name: string }>;
};

/** Log a fill-up or charge against the selected saved vehicle. */
export default function EstimateFillDialog({
  open,
  onOpenChange,
  savedBev,
  savedPhev,
  onSubmit,
  fillOdo,
  setFillOdo,
  fillQty,
  setFillQty,
  fillUnit,
  setFillUnit,
  fillPrice,
  setFillPrice,
  fillBrim,
  setFillBrim,
  fillWhen,
  setFillWhen,
  fillStationId,
  setFillStationId,
  fillStations,
}: Props) {
  const isCharge = savedBev || (savedPhev && fillUnit === "kwh");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={savedBev ? "Log a charge" : "Log a fill-up"}>
        <DialogHeader>
          <DialogTitle>{savedBev ? "Log a charge" : "Log a fill-up"}</DialogTitle>
          <DialogDescription>
            Odometer, quantity, {savedBev ? "full" : "brim"}. Used to correct the brochure figure.
          </DialogDescription>
        </DialogHeader>
        <Form onSubmit={onSubmit}>
          <FormItem>
            <Label htmlFor="est-odo">Odometer miles</Label>
            <Input
              title="Odometer miles"
              id="est-odo"
              className="tabular-nums font-mono"
              inputMode="decimal"
              enterKeyHint="next"
              value={fillOdo}
              onChange={(ev) => setFillOdo(ev.target.value)}
              required
            />
          </FormItem>
          {savedPhev ? (
            <FormItem>
              <Label htmlFor="est-entry-type">Entry type</Label>
              <Select
                value={fillUnit}
                onValueChange={(v) => setFillUnit(v as "litres" | "kwh")}
              >
                <SelectTrigger id="est-entry-type" title="Choose fuel litres or battery kWh">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="litres">Petrol fill-up (litres)</SelectItem>
                  <SelectItem value="kwh">Battery charge (kWh)</SelectItem>
                </SelectContent>
              </Select>
            </FormItem>
          ) : null}
          <FormItem>
            <Label htmlFor="est-qty">{isCharge ? "kWh" : "Litres"}</Label>
            <Input
              title={isCharge ? "kWh added" : "Litres added"}
              id="est-qty"
              className="tabular-nums font-mono"
              inputMode="decimal"
              enterKeyHint="next"
              value={fillQty}
              onChange={(ev) => setFillQty(ev.target.value)}
              required
            />
          </FormItem>
          <FormItem>
            <Label htmlFor="est-gbp">Price ?</Label>
            <Input
              title="Price ?"
              id="est-gbp"
              className="tabular-nums font-mono"
              inputMode="decimal"
              enterKeyHint="next"
              value={fillPrice}
              onChange={(ev) => setFillPrice(ev.target.value)}
            />
          </FormItem>
          <FormItem>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Switch
                title={isCharge ? "Charged to full" : "Filled to brim"}
                checked={fillBrim}
                onCheckedChange={setFillBrim}
              />
              {isCharge ? "Charged to full" : "Filled to brim"}
            </label>
          </FormItem>
          <FormItem>
            <Label htmlFor="est-when">When</Label>
            <Input
              title="When"
              id="est-when"
              type="datetime-local"
              enterKeyHint="done"
              value={fillWhen}
              onChange={(ev) => setFillWhen(ev.target.value)}
            />
          </FormItem>
          {!savedBev && (!savedPhev || fillUnit === "litres") && fillStations.length > 0 ? (
            <FormItem>
              <Label htmlFor="est-station">Station (optional)</Label>
              <Select value={fillStationId} onValueChange={setFillStationId}>
                <SelectTrigger id="est-station" title="Station (optional)">
                  <SelectValue placeholder="Skip" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Skip</SelectItem>
                  {fillStations.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          ) : null}
          <Button title={isCharge ? "Store charge" : "Store fill-up"} type="submit" className="mt-2">
            {isCharge ? "Store charge" : "Store fill-up"}
          </Button>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
