import type { FormEvent } from "react";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Form, FormItem } from "../../ui/form";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";
import type { Tariff } from "./types";
import type { TariffForm } from "./useGarageForms";

type Props = {
  isDemo: boolean;
  tariffs: Tariff[];
  tariff: TariffForm;
  onSubmit: (e: FormEvent) => void;
  onMakeDefault: (id: string) => void;
  onRemove: (id: string) => void;
};

/** Home and public charging tariff list and editor. */
export default function TariffsCard({ isDemo, tariffs, tariff, onSubmit, onMakeDefault, onRemove }: Props) {
  const {
    tariffKind, tariffPence, tariffOffpeakOpen, tariffOffpeakPence, tariffOffpeakWindow,
    tariffNetwork, editingTariffId, setTariffKind, setTariffPence, setTariffOffpeakOpen,
    setTariffOffpeakPence, setTariffOffpeakWindow, setTariffNetwork, setEditingTariffId,
  } = tariff;
  return (
    <Card>
      <h2 className="mb-1 text-lg">Charging tariffs</h2>
      <p className="mb-3 text-sm text-text-muted">
        Manage home (single-rate or off-peak overnight) and public network tariffs for
        this car.
      </p>
      {tariffs.length > 0 ? (
        <ul className="mb-4 grid gap-2">
          {tariffs.map((t) => (
            <li
              key={t.id}
              className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium capitalize">{t.kind}</span>
                  {t.network ? (
                    <span className="text-text-muted">? {t.network}</span>
                  ) : null}
                  {t.is_default ? <Badge>Default</Badge> : null}
                </div>
                <p className="tabular-nums font-mono mt-0.5 text-text-muted">
                  {t.pence_per_kwh} p/kWh
                  {t.offpeak_pence !== undefined
                    ? ` ? off-peak ${t.offpeak_pence} p/kWh${t.offpeak_window ? ` (${t.offpeak_window})` : ""}`
                    : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {!t.is_default ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isDemo}
                    title="Use this tariff by default"
                    onClick={() => onMakeDefault(t.id)}
                  >
                    Make default
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isDemo}
                  title="Edit this tariff"
                  onClick={() => {
                    setEditingTariffId(t.id);
                    setTariffKind(t.kind);
                    setTariffPence(String(t.pence_per_kwh));
                    setTariffOffpeakOpen(t.offpeak_pence !== undefined);
                    setTariffOffpeakPence(
                      t.offpeak_pence !== undefined ? String(t.offpeak_pence) : "",
                    );
                    setTariffOffpeakWindow(t.offpeak_window ?? "");
                    setTariffNetwork(t.network ?? "");
                  }}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isDemo}
                  title="Delete this tariff"
                  onClick={() => onRemove(t.id)}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <Form onSubmit={onSubmit}>
        <fieldset disabled={isDemo} className="grid gap-3 disabled:opacity-60">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormItem>
              <Label htmlFor="tariff-kind">Tariff kind</Label>
              <Select
                value={tariffKind}
                onValueChange={(v) => setTariffKind(v as "home" | "public")}
              >
                <SelectTrigger id="tariff-kind" title="Home or public charging tariff">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="home">Home</SelectItem>
                  <SelectItem value="public">Public network</SelectItem>
                </SelectContent>
              </Select>
            </FormItem>
            <FormItem>
              <Label htmlFor="t-pence">
                {tariffKind === "home" ? "Standard / peak p/kWh" : "Public p/kWh"}
              </Label>
              <Input
                id="t-pence"
                title="Rate in pence per kWh"
                className="tabular-nums font-mono"
                inputMode="decimal"
                value={tariffPence}
                onChange={(e) => setTariffPence(e.target.value)}
                required
              />
            </FormItem>
          </div>
          {tariffKind === "home" ? (
            <>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <Switch
                  title="Include off-peak overnight window"
                  checked={tariffOffpeakOpen}
                  onCheckedChange={setTariffOffpeakOpen}
                />
                Has off-peak overnight rate
              </label>
              {tariffOffpeakOpen ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormItem>
                    <Label htmlFor="t-offpeak">Off-peak p/kWh</Label>
                    <Input
                      id="t-offpeak"
                      title="Off-peak rate in pence per kWh"
                      className="tabular-nums font-mono"
                      inputMode="decimal"
                      value={tariffOffpeakPence}
                      onChange={(e) => setTariffOffpeakPence(e.target.value)}
                    />
                  </FormItem>
                  <FormItem>
                    <Label htmlFor="t-window">Off-peak window</Label>
                    <Input
                      id="t-window"
                      title="Off-peak hours window"
                      value={tariffOffpeakWindow}
                      onChange={(e) => setTariffOffpeakWindow(e.target.value)}
                      placeholder="00:30-05:30"
                    />
                  </FormItem>
                </div>
              ) : null}
            </>
          ) : (
            <FormItem>
              <Label htmlFor="t-net">Network name (optional)</Label>
              <Input
                id="t-net"
                title="Public charging network name"
                value={tariffNetwork}
                onChange={(e) => setTariffNetwork(e.target.value)}
                placeholder="Tesla Supercharger, Ionity..."
              />
            </FormItem>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" title={editingTariffId ? "Update tariff" : "Add tariff"}>
              {editingTariffId ? "Update tariff" : "Save tariff"}
            </Button>
            {editingTariffId ? (
              <Button
                type="button"
                variant="outline"
                title="Cancel editing tariff"
                onClick={() => setEditingTariffId(null)}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </fieldset>
      </Form>
    </Card>
  );
}
