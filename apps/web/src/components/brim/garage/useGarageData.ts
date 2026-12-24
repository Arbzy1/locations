import { useCallback, useEffect, useState } from "react";
import { api, asList } from "../../../lib/brim/api";
import { useUnits } from "../../../lib/units";
import type { Calibration, FillUp, NearbyFillStation, Tariff, Vehicle, ZoneComplianceRow } from "./types";
import type { FillForm, TariffForm, VehicleMetaForm } from "./useGarageForms";

type Args = {
  meta: VehicleMetaForm;
  tariff: TariffForm;
  fill: FillForm;
};

/** Garage data: vehicle list, selection, fill-ups, calibration, tariffs and compliance. */
export function useGarageData({ meta, tariff, fill }: Args) {
  const { unit } = useUnits();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [fills, setFills] = useState<FillUp[]>([]);
  const [calib, setCalib] = useState<Calibration | null>(null);
  const [tariffs, setTariffs] = useState<Tariff[]>([]);
  const [compliance, setCompliance] = useState<ZoneComplianceRow[]>([]);
  const [deleteCarOpen, setDeleteCarOpen] = useState(false);
  const [homeStations, setHomeStations] = useState<NearbyFillStation[]>([]);

  const {
    setPlateOpen,
    setNickname,
    setKind,
    setYear,
    setEuroStatus,
    setTank,
    setBattery,
    setHasHeatPump,
    setManualEconomy,
    setManualEconomyUnit,
  } = meta;
  const { setEditingTariffId } = tariff;
  const { setEditingFillId, setFillUnit, setFillStationId } = fill;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ vehicles: Vehicle[] }>("/api/brim/vehicles");
      const cars = asList(res.vehicles);
      setVehicles(cars);
      setSelected((cur) => {
        if (cur && cars.some((c) => c.id === cur)) return cur;
        return cars.find((v) => v.is_default)?.id ?? cars[0]?.id ?? null;
      });
    } catch {
      setVehicles([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const vehicle = vehicles.find((v) => v.id === selected);

  useEffect(() => {
    setPlateOpen(false);
    setEditingTariffId(null);
    setEditingFillId(null);
  }, [selected, setPlateOpen, setEditingTariffId, setEditingFillId]);

  const reloadTariffs = useCallback(async (vehicleId: string) => {
    try {
      const r = await api<{ tariffs: Tariff[] }>(`/api/brim/vehicles/${vehicleId}/tariffs`);
      const list = asList(r.tariffs);
      setTariffs(list);
    } catch {
      setTariffs([]);
    }
  }, []);

  const reloadCompliance = useCallback(async (vehicleId: string) => {
    try {
      const r = await api<{ zones: ZoneComplianceRow[] }>(
        `/api/brim/vehicles/${vehicleId}/compliance`,
      );
      setCompliance(asList(r.zones));
    } catch {
      setCompliance([]);
    }
  }, []);

  useEffect(() => {
    if (!vehicle) {
      setFills([]);
      setCalib(null);
      setTariffs([]);
      setCompliance([]);
      return;
    }
    setNickname(vehicle.nickname ?? "");
    setKind(vehicle.kind ?? "car");
    setYear(vehicle.year !== undefined ? String(vehicle.year) : "");
    setEuroStatus(vehicle.euro_status ?? "");
    setTank(vehicle.tank_litres !== undefined ? String(vehicle.tank_litres) : "");
    setBattery(vehicle.battery_kwh_usable !== undefined ? String(vehicle.battery_kwh_usable) : "");
    setHasHeatPump(vehicle.has_heat_pump === true);
    setFillUnit(vehicle.propulsion === "bev" ? "kwh" : "litres");

    const defaultConsUnit =
      vehicle.propulsion === "bev"
        ? unit === "km"
          ? "kWh/100km"
          : "mi/kWh"
        : unit === "km"
          ? "l/100km"
          : "mpg";
    if (vehicle.user_entered_consumption !== undefined) {
      setManualEconomy(String(vehicle.user_entered_consumption));
      setManualEconomyUnit(
        (vehicle.user_entered_unit as "mpg" | "l/100km" | "mi/kWh" | "kWh/100km" | undefined) ??
          defaultConsUnit,
      );
    } else {
      setManualEconomy("");
      setManualEconomyUnit(defaultConsUnit);
    }

    void api<{ fillUps: FillUp[] }>(`/api/brim/vehicles/${vehicle.id}/fill-ups`)
      .then((r) => setFills(asList(r.fillUps)))
      .catch(() => setFills([]));
    void api<Calibration>(`/api/brim/vehicles/${vehicle.id}/calibration`)
      .then(setCalib)
      .catch(() => setCalib(null));
    void reloadCompliance(vehicle.id);
    if (vehicle.propulsion === "bev" || vehicle.propulsion === "phev") {
      void reloadTariffs(vehicle.id);
    } else {
      setTariffs([]);
    }
  }, [vehicle, unit, reloadCompliance, reloadTariffs, setNickname, setKind, setYear, setEuroStatus, setTank, setBattery, setHasHeatPump, setFillUnit, setManualEconomy, setManualEconomyUnit]);

  useEffect(() => {
    if (!vehicle || vehicle.propulsion === "bev") {
      setHomeStations([]);
      setFillStationId("none");
      return;
    }
    const grade = vehicle.propulsion === "diesel" ? "B7" : "E10";
    void api<{ places: Array<{ kind: string; lat: number; lng: number }> }>("/api/brim/saved-places")
      .then(async (r) => {
        const home = asList(r.places).find((p) => p.kind === "home");
        if (!home) {
          setHomeStations([]);
          return;
        }
        const near = await api<{ stations: NearbyFillStation[] }>(
          `/api/brim/stations/near?lat=${home.lat}&lng=${home.lng}&grade=${grade}`,
        );
        setHomeStations(asList(near.stations));
      })
      .catch(() => setHomeStations([]));
  }, [vehicle, setFillStationId]);

  return {
    unit,
    vehicles,
    setVehicles,
    loading,
    selected,
    setSelected,
    vehicle,
    fills,
    setFills,
    calib,
    setCalib,
    tariffs,
    setTariffs,
    compliance,
    deleteCarOpen,
    setDeleteCarOpen,
    homeStations,
    refresh,
    reloadTariffs,
    reloadCompliance,
  };
}
