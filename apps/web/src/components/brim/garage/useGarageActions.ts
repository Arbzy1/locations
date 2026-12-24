import type { FormEvent } from "react";
import { toast } from "sonner";
import { api, asList } from "../../../lib/brim/api";
import { euroFromVes } from "../../../lib/brim/estimate/vehicle-label";
import type { CatalogueVehicle } from "../VehicleCatalogue";
import type { VesSummary } from "../RegLookup";
import type {
  AddCarForm,
  FillForm,
  TariffForm,
  VehicleMetaForm,
} from "./useGarageForms";
import type { useGarageData } from "./useGarageData";
import { errorMessage, type Calibration, type FillUp } from "./types";

type Args = {
  isDemo: boolean;
  data: ReturnType<typeof useGarageData>;
  meta: VehicleMetaForm;
  tariff: TariffForm;
  fill: FillForm;
  addCar: AddCarForm;
};

/** All garage mutations: vehicle details, tariffs, fill-ups and add-car flows. */
export function useGarageActions({ isDemo, data, meta, tariff, fill, addCar }: Args) {
  const { vehicle, unit, refresh, reloadCompliance, reloadTariffs, tariffs, setFills, setCalib, setSelected } = data;
  const {
    hasHeatPump, nickname, kind, year, euroStatus, tank, battery,
    manualEconomy, manualEconomyUnit,
  } = meta;
  const {
    tariffKind, tariffPence, tariffOffpeakOpen, tariffOffpeakPence, tariffOffpeakWindow,
    tariffNetwork, editingTariffId, setEditingTariffId, setTariffOffpeakPence,
    setTariffOffpeakWindow, setTariffNetwork,
  } = tariff;
  const {
    odo, qty, fillUnit, price, brim, note, occurredAt, fillStationId, setFillError,
    setOdo, setQty, setPrice, setNote, setOccurredAt, setFillStationId, setEditingFillId,
    editFillOdo, editFillQty, editFillPrice, editFillNote, editFillBrim,
  } = fill;
  const {
    manualNick, manualKind, manualPropulsion, manualMake, manualModel, manualYear,
    manualEuro, manualCons, manualTank, manualBatt, manualVrm,
    setCatalogue, setPendingVrm, setPendingVes, setManualNick, setManualMake, setManualModel,
    setManualYear, setManualEuro, setManualCons, setManualTank, setManualBatt, setManualVrm,
  } = addCar;

  async function saveMeta() {
    if (!vehicle || isDemo) return;
    try {
      const trimmedEuro = euroStatus.trim();
      const prevEuro = vehicle.euro_status?.trim() ?? "";
      const euroChanged = trimmedEuro.toLowerCase() !== prevEuro.toLowerCase();

      const consNum = Number(manualEconomy);
      const hasCons = manualEconomy.trim() !== "" && Number.isFinite(consNum) && consNum > 0;

      const payload: Record<string, unknown> = {
        nickname: nickname.trim() ? nickname.trim() : null,
        kind,
        year: year.trim() ? Number(year) : null,
        euroStatus: trimmedEuro ? trimmedEuro : null,
        ...(trimmedEuro && euroChanged ? { euroStatusSource: "derived" } : {}),
        tankLitres: tank.trim() ? Number(tank) : null,
        batteryKwhUsable: battery.trim() ? Number(battery) : null,
        userEnteredConsumption: hasCons ? consNum : null,
        ...(hasCons ? { userEnteredUnit: manualEconomyUnit } : {}),
        hasHeatPump,
      };

      await api(`/api/brim/vehicles/${vehicle.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      toast("Car details saved.");
      await refresh();
      await reloadCompliance(vehicle.id);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function submitTariff(e: FormEvent) {
    e.preventDefault();
    if (!vehicle || isDemo) return;
    const pence = Number(tariffPence);
    if (!Number.isFinite(pence) || pence <= 0) {
      toast.error("Enter a valid p/kWh rate.");
      return;
    }
    const offpeak = Number(tariffOffpeakPence);
    const hasOffpeak =
      tariffKind === "home" &&
      tariffOffpeakOpen &&
      tariffOffpeakPence.trim() !== "" &&
      Number.isFinite(offpeak) &&
      offpeak > 0;

    const payload: Record<string, unknown> = {
      kind: tariffKind,
      pencePerKwh: pence,
      offpeakPence: hasOffpeak ? offpeak : null,
      offpeakWindow:
        tariffKind === "home" && tariffOffpeakOpen && tariffOffpeakWindow.trim()
          ? tariffOffpeakWindow.trim()
          : null,
      network: tariffKind === "public" && tariffNetwork.trim() ? tariffNetwork.trim() : null,
      isDefault: tariffs.length === 0 ? true : undefined,
    };

    try {
      if (editingTariffId) {
        await api(`/api/brim/vehicles/${vehicle.id}/tariffs/${editingTariffId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        toast("Tariff updated.");
      } else {
        await api(`/api/brim/vehicles/${vehicle.id}/tariffs`, {
          method: "POST",
          body: JSON.stringify({ ...payload, isDefault: true }),
        });
        toast("Tariff saved.");
      }
      setEditingTariffId(null);
      setTariffOffpeakPence("");
      setTariffOffpeakWindow("");
      setTariffNetwork("");
      await reloadTariffs(vehicle.id);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function makeDefaultTariff(tariffId: string) {
    if (!vehicle || isDemo) return;
    try {
      await api(`/api/brim/vehicles/${vehicle.id}/tariffs/${tariffId}`, {
        method: "PATCH",
        body: JSON.stringify({ isDefault: true }),
      });
      toast("Default tariff updated.");
      await reloadTariffs(vehicle.id);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function removeTariff(tariffId: string) {
    if (!vehicle || isDemo) return;
    try {
      await api(`/api/brim/vehicles/${vehicle.id}/tariffs/${tariffId}`, {
        method: "DELETE",
      });
      if (editingTariffId === tariffId) setEditingTariffId(null);
      toast("Tariff removed.");
      await reloadTariffs(vehicle.id);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function setDefault() {
    if (!vehicle || isDemo) return;
    try {
      await api("/api/brim/settings", {
        method: "PATCH",
        body: JSON.stringify({ defaultVehicleId: vehicle.id }),
      });
      toast("This is now the default car.");
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function confirmRemoveCar() {
    if (!vehicle || isDemo) return;
    data.setDeleteCarOpen(false);
    try {
      await api(`/api/brim/vehicles/${vehicle.id}`, { method: "DELETE" });
      setSelected(null);
      toast("Car deleted.");
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function logFill(e: FormEvent) {
    e.preventDefault();
    if (!vehicle || isDemo) return;
    const pounds = Number(price);
    const when = occurredAt.trim() ? new Date(occurredAt) : undefined;
    const chosenUnit =
      vehicle.propulsion === "bev"
        ? "kwh"
        : vehicle.propulsion === "phev"
          ? fillUnit
          : "litres";
    try {
      await api("/api/brim/fill-ups", {
        method: "POST",
        body: JSON.stringify({
          vehicleId: vehicle.id,
          odometerMiles: Number(odo),
          quantity: Number(qty),
          unit: chosenUnit,
          price: Number.isFinite(pounds) && price.trim() !== "" ? Math.round(pounds * 100) : 0,
          brim,
          note: note.trim() || undefined,
          ...(when && Number.isFinite(when.getTime()) ? { occurredAt: when.toISOString() } : {}),
          ...(chosenUnit === "litres" && fillStationId !== "none" ? { stationId: fillStationId } : {}),
        }),
      });
      setOdo("");
      setQty("");
      setPrice("");
      setNote("");
      setOccurredAt("");
      setFillStationId("none");
      setFillError(null);
      toast(chosenUnit === "kwh" ? "Charge stored." : "Fill-up stored.");
      const fillsRes = await api<{ fillUps: FillUp[] }>(`/api/brim/vehicles/${vehicle.id}/fill-ups`);
      setFills(asList(fillsRes.fillUps));
      setCalib(await api<Calibration>(`/api/brim/vehicles/${vehicle.id}/calibration`));
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (message === "odometer_rollback") {
        const text = "Odometer must increase in chronological order with your other entries.";
        setFillError({ field: "odo", message: text });
        toast(text);
      } else if (message === "unit_mismatch") {
        const text = "That quantity unit does not match this car.";
        setFillError({ field: "qty", message: text });
        toast(text);
      } else if (message === "unknown_station") {
        toast("That station is not in the price feed.");
      } else toast.error(message || "Could not log this entry.");
    }
  }

  async function saveEditedFill(fillId: string) {
    if (!vehicle || isDemo) return;
    const pounds = Number(editFillPrice);
    try {
      await api(`/api/brim/fill-ups/${fillId}`, {
        method: "PATCH",
        body: JSON.stringify({
          odometerMiles: Number(editFillOdo),
          quantity: Number(editFillQty),
          price: Number.isFinite(pounds) && editFillPrice.trim() !== "" ? Math.round(pounds * 100) : 0,
          brim: editFillBrim,
          note: editFillNote.trim() ? editFillNote.trim() : null,
        }),
      });
      setEditingFillId(null);
      toast("Entry updated.");
      const fillsRes = await api<{ fillUps: FillUp[] }>(`/api/brim/vehicles/${vehicle.id}/fill-ups`);
      setFills(asList(fillsRes.fillUps));
      setCalib(await api<Calibration>(`/api/brim/vehicles/${vehicle.id}/calibration`));
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (message === "odometer_rollback") {
        toast.error("Odometer must stay ordered chronologically across your entries.");
      } else {
        toast.error(message || "Could not update entry.");
      }
    }
  }

  async function removeFill(id: string) {
    if (!vehicle || isDemo) return;
    try {
      await api(`/api/brim/fill-ups/${id}`, { method: "DELETE" });
      toast("Entry deleted.");
      const fillsRes = await api<{ fillUps: FillUp[] }>(`/api/brim/vehicles/${vehicle.id}/fill-ups`);
      setFills(asList(fillsRes.fillUps));
      setCalib(await api<Calibration>(`/api/brim/vehicles/${vehicle.id}/calibration`));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function addFromCatalogue(
    picked: CatalogueVehicle,
    vrm?: string,
    ves?: VesSummary,
  ) {
    if (isDemo) return;
    try {
      const euro = euroFromVes(ves?.euroStatus);
      const res = await api<{ id: string; vrmStored?: boolean }>("/api/brim/vehicles", {
        method: "POST",
        body: JSON.stringify({
          nickname: `${picked.make} ${picked.model}`,
          kind: "car",
          propulsion: picked.propulsion,
          make: picked.make,
          model: picked.model,
          ...(picked.derivative ? { derivative: picked.derivative } : {}),
          ...(picked.transmission ? { transmission: picked.transmission } : {}),
          ...(picked.engineCc !== undefined ? { engineCc: picked.engineCc } : {}),
          ...(picked.co2Gkm !== undefined ? { co2Gkm: picked.co2Gkm } : {}),
          officialConsumption: picked.officialConsumption,
          officialUnit: picked.officialUnit,
          officialCycle: picked.officialCycle,
          vcaMatchId: picked.id,
          ...(ves?.year !== undefined ? { year: ves.year } : {}),
          ...(euro ? { euroStatus: euro, euroStatusSource: ves?.euroStatus ? "dvla" : "derived" } : {}),
          ...(vrm ? { vrm } : {}),
        }),
      });
      setCatalogue(null);
      setPendingVrm(undefined);
      setPendingVes(undefined);
      if (vrm && res.vrmStored === false) {
        toast("Car saved. Registration plate was not stored because VRM encryption is not configured.");
      } else {
        toast("Car saved.");
      }
      await refresh();
      setSelected(res.id);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function addManualCar(e: FormEvent) {
    e.preventDefault();
    if (isDemo) return;
    try {
      const consNum = Number(manualCons);
      const hasCons = manualCons.trim() !== "" && Number.isFinite(consNum) && consNum > 0;
      const defaultUnit =
        manualPropulsion === "bev"
          ? unit === "km"
            ? "kWh/100km"
            : "mi/kWh"
          : unit === "km"
            ? "l/100km"
            : "mpg";
      const fallbackNick =
        manualNick.trim() ||
        [manualMake.trim(), manualModel.trim()].filter(Boolean).join(" ") ||
        `${manualPropulsion} ${manualKind}`;
      const vrmClean = manualVrm.trim();
      const res = await api<{ id: string; vrmStored?: boolean }>("/api/brim/vehicles", {
        method: "POST",
        body: JSON.stringify({
          nickname: fallbackNick,
          kind: manualKind,
          propulsion: manualPropulsion,
          ...(manualMake.trim() ? { make: manualMake.trim() } : {}),
          ...(manualModel.trim() ? { model: manualModel.trim() } : {}),
          ...(manualYear.trim() ? { year: Number(manualYear) } : {}),
          ...(manualEuro ? { euroStatus: manualEuro, euroStatusSource: "derived" } : {}),
          ...(hasCons ? { userEnteredConsumption: consNum, userEnteredUnit: defaultUnit } : {}),
          ...(manualPropulsion !== "bev" && manualTank.trim()
            ? { tankLitres: Number(manualTank) }
            : {}),
          ...((manualPropulsion === "bev" || manualPropulsion === "phev") && manualBatt.trim()
            ? { batteryKwhUsable: Number(manualBatt) }
            : {}),
          ...(vrmClean ? { vrm: vrmClean } : {}),
        }),
      });
      setManualNick("");
      setManualMake("");
      setManualModel("");
      setManualYear("");
      setManualEuro("");
      setManualCons("");
      setManualTank("");
      setManualBatt("");
      setManualVrm("");
      if (vrmClean && res.vrmStored === false) {
        toast("Vehicle saved. Registration plate was not stored because VRM encryption is not configured.");
      } else {
        toast("Vehicle saved.");
      }
      await refresh();
      setSelected(res.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "invalid_vrm") {
        toast.error("Enter a valid UK registration format, or leave it blank.");
      } else {
        toast.error(errorMessage(err));
      }
    }
  }

  return {
    saveMeta,
    submitTariff,
    makeDefaultTariff,
    removeTariff,
    setDefault,
    confirmRemoveCar,
    logFill,
    saveEditedFill,
    removeFill,
    addFromCatalogue,
    addManualCar,
  };
}
