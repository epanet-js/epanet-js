import { useAtomValue } from "jotai";
import {
  simulationDerivedAtom,
  simulationSettingsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import { isSimulationOutdated } from "src/state/simulation";
import { useActiveDemandAdjustment } from "./use-active-demand-adjustment";

export const useIsSimulationOutdated = (): boolean => {
  const simulation = useAtomValue(simulationDerivedAtom);
  const hydraulicModel = useAtomValue(stagingModelDerivedAtom);
  const simulationSettings = useAtomValue(simulationSettingsDerivedAtom);
  const demandAdjustment = useActiveDemandAdjustment();
  return isSimulationOutdated(simulation, {
    modelVersion: hydraulicModel.version,
    settingsVersion: simulationSettings.version,
    demandAdjustmentVersion: demandAdjustment?.version,
  });
};
