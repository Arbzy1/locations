import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { enterMotion } from "../../lib/motion";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Skeleton } from "../ui/skeleton";
import { formatBrimConsumption } from "../../lib/brim/units";
import { useSession } from "../../lib/auth";
import AddVehicleForm from "./garage/AddVehicleForm";
import VehicleDetailsCard from "./garage/VehicleDetailsCard";
import TariffsCard from "./garage/TariffsCard";
import ComplianceCard from "./garage/ComplianceCard";
import FillUpsCard from "./garage/FillUpsCard";
import {
  useAddCarForm,
  useFillForm,
  useTariffForm,
  useVehicleMetaForm,
} from "./garage/useGarageForms";
import { useGarageData } from "./garage/useGarageData";
import { useGarageActions } from "./garage/useGarageActions";
import { vehicleTitle } from "./garage/types";

export function GarageView() {
  const reduce = useReducedMotion();
  const { data: session } = useSession();
  const isDemo = (session?.user as { role?: string } | undefined)?.role === "demo";

  const meta = useVehicleMetaForm();
  const tariff = useTariffForm();
  const fill = useFillForm();
  const addCar = useAddCarForm();
  const data = useGarageData({ meta, tariff, fill });
  const actions = useGarageActions({ isDemo, data, meta, tariff, fill, addCar });
  const {
    unit, vehicles, loading, selected, setSelected, vehicle, fills, calib, tariffs,
    compliance, deleteCarOpen, setDeleteCarOpen, homeStations,
  } = data;

  const electric = vehicle?.propulsion === "bev" || vehicle?.propulsion === "phev";
  const bev = vehicle?.propulsion === "bev";
  const phev = vehicle?.propulsion === "phev";

  const calibratedDisplay =
    calib?.value !== undefined && calib.unit
      ? formatBrimConsumption(calib.value, calib.unit, unit)
      : "";

  return (
    <div className="mx-auto w-[min(720px,calc(100%-1.5rem))] py-6">
      <h2 className="font-display mb-2 text-3xl md:text-4xl">Garage</h2>
      <p className="mb-6 text-text-muted">
        Your saved vehicles, tariffs, clean-air compliance, and the fill-ups that calibrate brochure
        figures.
      </p>
      {loading ? (
        <Card aria-busy="true">
          <Skeleton className="mb-3 h-10 w-40" />
          <Skeleton className="h-24 w-full" />
        </Card>
      ) : vehicles.length === 0 ? (
        <Card>
          <p className="mb-4">Add your car and we will stop guessing.</p>
          <AddVehicleForm isDemo={isDemo} unit={unit} addCar={addCar} actions={actions} />
        </Card>
      ) : (
        <>
          <Card className="mb-6">
            <p className="mb-3 text-sm text-text-muted">Add another vehicle</p>
            <AddVehicleForm isDemo={isDemo} unit={unit} addCar={addCar} actions={actions} />
          </Card>
          <ul className="mb-6 grid gap-2">
            {vehicles.map((v) => (
              <li key={v.id}>
                <Button
                  title={`Show ${vehicleTitle(v)}`}
                  type="button"
                  variant={v.id === selected ? "default" : "outline"}
                  className="h-auto min-h-11 w-full justify-start whitespace-normal text-left"
                  onClick={() => setSelected(v.id)}
                >
                  {vehicleTitle(v)}
                  {v.is_default ? " (default)" : ""}
                </Button>
              </li>
            ))}
          </ul>
          <AnimatePresence mode="wait" initial={false}>
            {vehicle ? (
              <motion.div
                key={vehicle.id}
                className="grid gap-4"
                {...(reduce ? { initial: false as const } : enterMotion)}
              >
                <VehicleDetailsCard
                  vehicle={vehicle}
                  isDemo={isDemo}
                  bev={bev}
                  phev={phev}
                  electric={electric}
                  calib={calib}
                  calibratedDisplay={calibratedDisplay}
                  meta={meta}
                  onSaveMeta={() => void actions.saveMeta()}
                  onSetDefault={() => void actions.setDefault()}
                  onDeleteCar={() => setDeleteCarOpen(true)}
                />

                {electric ? (
                  <TariffsCard
                    isDemo={isDemo}
                    tariffs={tariffs}
                    tariff={tariff}
                    onSubmit={(e) => void actions.submitTariff(e)}
                    onMakeDefault={(id) => void actions.makeDefaultTariff(id)}
                    onRemove={(id) => void actions.removeTariff(id)}
                  />
                ) : null}

                <ComplianceCard compliance={compliance} />

                <FillUpsCard
                  isDemo={isDemo}
                  bev={bev}
                  phev={phev}
                  unit={unit}
                  fills={fills}
                  homeStations={homeStations}
                  fill={fill}
                  onSubmit={(e) => void actions.logFill(e)}
                  onSaveEdited={(id) => void actions.saveEditedFill(id)}
                  onRemove={(id) => void actions.removeFill(id)}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </>
      )}

      <AlertDialog open={deleteCarOpen} onOpenChange={setDeleteCarOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {vehicle ? vehicleTitle(vehicle) : "this car"}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the vehicle, its saved charging tariffs, and all logged
              fill-ups from your garage.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel title="Keep vehicle">Cancel</AlertDialogCancel>
            <AlertDialogAction title="Confirm deleting vehicle" onClick={() => void actions.confirmRemoveCar()}>
              Delete car
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
