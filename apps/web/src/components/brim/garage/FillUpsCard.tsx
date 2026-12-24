import type { FormEvent } from "react";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Form, FormItem } from "../../ui/form";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";
import { InlineNote } from "../../ui/states";
import { formatBrimMiles } from "../../../lib/brim/units";
import type { FillForm } from "./useGarageForms";
import type { FillUp, NearbyFillStation } from "./types";

type Props = {
  isDemo: boolean;
  bev: boolean;
  phev: boolean;
  unit: "mi" | "km";
  fills: FillUp[];
  homeStations: NearbyFillStation[];
  fill: FillForm;
  onSubmit: (e: FormEvent) => void;
  onSaveEdited: (id: string) => void;
  onRemove: (id: string) => void;
};

/** Create and inline-edit fill-ups or charges. */
export default function FillUpsCard({
  isDemo,
  bev,
  phev,
  unit,
  fills,
  homeStations,
  fill,
  onSubmit,
  onSaveEdited,
  onRemove,
}: Props) {
  const {
    odo, qty, fillUnit, price, brim, note, occurredAt, fillError, fillStationId,
    editingFillId, editFillOdo, editFillQty, editFillPrice, editFillNote, editFillBrim,
    setOdo, setQty, setFillUnit, setPrice, setBrim, setNote, setOccurredAt,
    setFillStationId, setEditingFillId, setEditFillOdo, setEditFillQty, setEditFillPrice,
    setEditFillNote, setEditFillBrim,
  } = fill;
  return (
    <Card>
      <h2 className="mb-3 text-lg">
        {bev ? "Log a charge" : phev ? "Log a fill-up or charge" : "Log a fill-up"}
      </h2>
      <p className="mb-3 text-sm text-text-muted">
        Odometer, quantity, {bev ? "full" : "brim"}. Historical receipts can be added in
        any order when you set the date.
      </p>
      <Form onSubmit={onSubmit}>
        <fieldset disabled={isDemo} className="grid gap-3 disabled:opacity-60">
          <FormItem>
            <Label htmlFor="odo">Odometer miles</Label>
            <Input
              title="Odometer miles"
              id="odo"
              className="tabular-nums font-mono"
              inputMode="decimal"
              enterKeyHint="next"
              value={odo}
              onChange={(ev) => setOdo(ev.target.value)}
              required
              aria-invalid={fillError?.field === "odo" || undefined}
              aria-describedby={fillError?.field === "odo" ? "fill-error" : undefined}
            />
          </FormItem>
          {phev ? (
            <FormItem>
              <Label htmlFor="fill-entry-type">Entry type</Label>
              <Select
                value={fillUnit}
                onValueChange={(v) => setFillUnit(v as "litres" | "kwh")}
              >
                <SelectTrigger id="fill-entry-type" title="Choose fuel litres or battery kWh">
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
            <Label htmlFor="qty">
              {bev || (phev && fillUnit === "kwh") ? "kWh" : "Litres"}
            </Label>
            <Input
              title={bev || (phev && fillUnit === "kwh") ? "kWh added" : "Litres added"}
              id="qty"
              className="tabular-nums font-mono"
              inputMode="decimal"
              enterKeyHint="next"
              value={qty}
              onChange={(ev) => setQty(ev.target.value)}
              required
              aria-invalid={fillError?.field === "qty" || undefined}
              aria-describedby={fillError?.field === "qty" ? "fill-error" : undefined}
            />
          </FormItem>
          <FormItem>
            <Label htmlFor="gbp">Price ?</Label>
            <Input
              title="Price ?"
              id="gbp"
              className="tabular-nums font-mono"
              inputMode="decimal"
              enterKeyHint="next"
              value={price}
              onChange={(ev) => setPrice(ev.target.value)}
            />
          </FormItem>
          <FormItem>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Switch
                title={
                  bev || (phev && fillUnit === "kwh")
                    ? "Charged to full"
                    : "Filled to brim"
                }
                checked={brim}
                onCheckedChange={setBrim}
              />
              {bev || (phev && fillUnit === "kwh")
                ? "Charged to full"
                : "Filled to brim"}
            </label>
          </FormItem>
          <FormItem>
            <Label htmlFor="when">When</Label>
            <Input
              title="Date and time of fill-up or charge"
              id="when"
              type="datetime-local"
              value={occurredAt}
              onChange={(ev) => setOccurredAt(ev.target.value)}
            />
          </FormItem>
          <FormItem>
            <Label htmlFor="note">Note</Label>
            <Input
              title="Optional note"
              id="note"
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
            />
          </FormItem>
          {!bev && (!phev || fillUnit === "litres") && homeStations.length > 0 ? (
            <FormItem>
              <Label htmlFor="fill-station">Station (optional)</Label>
              <Select value={fillStationId} onValueChange={setFillStationId}>
                <SelectTrigger id="fill-station" title="Station (optional)">
                  <SelectValue placeholder="Skip" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Skip</SelectItem>
                  {homeStations.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          ) : null}
          <Button
            title={bev || (phev && fillUnit === "kwh") ? "Store charge" : "Store fill-up"}
            type="submit"
            className="mt-2"
          >
            {bev || (phev && fillUnit === "kwh") ? "Store charge" : "Store fill-up"}
          </Button>
          {fillError ? (
            <InlineNote id="fill-error" className="mt-2">
              {fillError.message}
            </InlineNote>
          ) : null}
        </fieldset>
      </Form>
      <ul className="mt-4 grid gap-2">
        {fills.map((f) => (
          <li
            key={f.id}
            className="flex flex-col gap-2 border-t border-border pt-2.5 text-sm"
          >
            {editingFillId === f.id ? (
              <div className="grid gap-2 sm:grid-cols-4">
                <Input
                  title="Odometer miles"
                  value={editFillOdo}
                  onChange={(e) => setEditFillOdo(e.target.value)}
                  inputMode="decimal"
                  className="tabular-nums font-mono"
                  placeholder="Odometer mi"
                />
                <Input
                  title="Quantity"
                  value={editFillQty}
                  onChange={(e) => setEditFillQty(e.target.value)}
                  inputMode="decimal"
                  className="tabular-nums font-mono"
                  placeholder={f.unit}
                />
                <Input
                  title="Price ?"
                  value={editFillPrice}
                  onChange={(e) => setEditFillPrice(e.target.value)}
                  inputMode="decimal"
                  className="tabular-nums font-mono"
                  placeholder="?"
                />
                <Input
                  title="Note"
                  value={editFillNote}
                  onChange={(e) => setEditFillNote(e.target.value)}
                  placeholder="Note"
                />
                <label className="flex min-h-11 items-center gap-2 text-xs sm:col-span-2">
                  <Switch
                    title="Brim or full charge"
                    checked={editFillBrim}
                    onCheckedChange={setEditFillBrim}
                  />
                  {f.unit === "kwh" ? "Full charge" : "Filled to brim"}
                </label>
                <div className="flex gap-1.5 sm:col-span-2 sm:justify-end">
                  <Button
                    type="button"
                    size="sm"
                    title="Save edited entry"
                    onClick={() => onSaveEdited(f.id)}
                  >
                    Save
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    title="Cancel editing entry"
                    onClick={() => setEditingFillId(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="tabular-nums font-mono text-text-muted">
                    {f.occurredAt.slice(0, 10)} ? {formatBrimMiles(f.odometerMiles, unit, 0)} ?{" "}
                    {f.quantity} {f.unit}
                    {f.brim ? (f.unit === "kwh" ? " ? full" : " ? brim") : ""}
                    {f.stationName ? ` ? ${f.stationName}` : ""}
                    {f.pricePence > 0 ? ` ? ?${(f.pricePence / 100).toFixed(2)}` : ""}
                  </span>
                  {f.note ? (
                    <p className="mt-0.5 text-xs text-text">{f.note}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button
                    title="Edit entry"
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isDemo}
                    onClick={() => {
                      setEditingFillId(f.id);
                      setEditFillOdo(String(f.odometerMiles));
                      setEditFillQty(String(f.quantity));
                      setEditFillPrice(
                        f.pricePence > 0 ? (f.pricePence / 100).toFixed(2) : "",
                      );
                      setEditFillNote(f.note ?? "");
                      setEditFillBrim(f.brim);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    title="Delete entry"
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isDemo}
                    onClick={() => onRemove(f.id)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
