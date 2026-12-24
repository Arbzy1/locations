import { useState } from "react";
import type { CatalogueVehicle } from "../VehicleCatalogue";
import type { VesSummary } from "../RegLookup";
import type { EconomyUnit } from "./types";

/** Editable metadata for the selected vehicle. */
export function useVehicleMetaForm() {
  const [hasHeatPump, setHasHeatPump] = useState(false);
  const [nickname, setNickname] = useState("");
  const [kind, setKind] = useState("car");
  const [year, setYear] = useState("");
  const [euroStatus, setEuroStatus] = useState("");
  const [tank, setTank] = useState("");
  const [battery, setBattery] = useState("");
  const [manualEconomy, setManualEconomy] = useState("");
  const [manualEconomyUnit, setManualEconomyUnit] = useState<EconomyUnit>("mpg");
  const [plateOpen, setPlateOpen] = useState(false);
  return {
    hasHeatPump, setHasHeatPump,
    nickname, setNickname,
    kind, setKind,
    year, setYear,
    euroStatus, setEuroStatus,
    tank, setTank,
    battery, setBattery,
    manualEconomy, setManualEconomy,
    manualEconomyUnit, setManualEconomyUnit,
    plateOpen, setPlateOpen,
  };
}

/** Charging tariff editor fields. */
export function useTariffForm() {
  const [tariffKind, setTariffKind] = useState<"home" | "public">("home");
  const [tariffPence, setTariffPence] = useState("7.5");
  const [tariffOffpeakOpen, setTariffOffpeakOpen] = useState(false);
  const [tariffOffpeakPence, setTariffOffpeakPence] = useState("");
  const [tariffOffpeakWindow, setTariffOffpeakWindow] = useState("");
  const [tariffNetwork, setTariffNetwork] = useState("");
  const [editingTariffId, setEditingTariffId] = useState<string | null>(null);
  return {
    tariffKind, setTariffKind,
    tariffPence, setTariffPence,
    tariffOffpeakOpen, setTariffOffpeakOpen,
    tariffOffpeakPence, setTariffOffpeakPence,
    tariffOffpeakWindow, setTariffOffpeakWindow,
    tariffNetwork, setTariffNetwork,
    editingTariffId, setEditingTariffId,
  };
}

/** Fill-up create and inline edit fields. */
export function useFillForm() {
  const [odo, setOdo] = useState("");
  const [qty, setQty] = useState("");
  const [fillUnit, setFillUnit] = useState<"litres" | "kwh">("litres");
  const [price, setPrice] = useState("");
  const [brim, setBrim] = useState(true);
  const [note, setNote] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const [fillError, setFillError] = useState<{ field: "odo" | "qty"; message: string } | null>(null);
  const [fillStationId, setFillStationId] = useState("none");
  const [editingFillId, setEditingFillId] = useState<string | null>(null);
  const [editFillOdo, setEditFillOdo] = useState("");
  const [editFillQty, setEditFillQty] = useState("");
  const [editFillPrice, setEditFillPrice] = useState("");
  const [editFillNote, setEditFillNote] = useState("");
  const [editFillBrim, setEditFillBrim] = useState(true);
  return {
    odo, setOdo,
    qty, setQty,
    fillUnit, setFillUnit,
    price, setPrice,
    brim, setBrim,
    note, setNote,
    occurredAt, setOccurredAt,
    fillError, setFillError,
    fillStationId, setFillStationId,
    editingFillId, setEditingFillId,
    editFillOdo, setEditFillOdo,
    editFillQty, setEditFillQty,
    editFillPrice, setEditFillPrice,
    editFillNote, setEditFillNote,
    editFillBrim, setEditFillBrim,
  };
}

/** Add-car flows: catalogue selection, registration lookup and manual entry. */
export function useAddCarForm() {
  const [catalogue, setCatalogue] = useState<CatalogueVehicle | null>(null);
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [pendingVrm, setPendingVrm] = useState<string | undefined>();
  const [pendingVes, setPendingVes] = useState<VesSummary | undefined>();
  const [manualNick, setManualNick] = useState("");
  const [manualKind, setManualKind] = useState<"car" | "van" | "motorcycle">("car");
  const [manualPropulsion, setManualPropulsion] = useState<"petrol" | "diesel" | "hybrid" | "phev" | "bev">("petrol");
  const [manualMake, setManualMake] = useState("");
  const [manualModel, setManualModel] = useState("");
  const [manualYear, setManualYear] = useState("");
  const [manualEuro, setManualEuro] = useState("");
  const [manualCons, setManualCons] = useState("");
  const [manualTank, setManualTank] = useState("");
  const [manualBatt, setManualBatt] = useState("");
  const [manualVrm, setManualVrm] = useState("");
  return {
    catalogue, setCatalogue,
    catalogueOpen, setCatalogueOpen,
    pendingVrm, setPendingVrm,
    pendingVes, setPendingVes,
    manualNick, setManualNick,
    manualKind, setManualKind,
    manualPropulsion, setManualPropulsion,
    manualMake, setManualMake,
    manualModel, setManualModel,
    manualYear, setManualYear,
    manualEuro, setManualEuro,
    manualCons, setManualCons,
    manualTank, setManualTank,
    manualBatt, setManualBatt,
    manualVrm, setManualVrm,
  };
}

export type VehicleMetaForm = ReturnType<typeof useVehicleMetaForm>;
export type TariffForm = ReturnType<typeof useTariffForm>;
export type FillForm = ReturnType<typeof useFillForm>;
export type AddCarForm = ReturnType<typeof useAddCarForm>;
