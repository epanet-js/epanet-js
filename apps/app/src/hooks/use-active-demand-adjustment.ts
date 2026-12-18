import { useAtomValue } from "jotai";
import {
  type DemandAdjustment,
  activeDemandAdjustment,
} from "@epanet-js/hydraulic-model";
import {
  baseDemandAdjustmentsDerivedAtom,
  demandAdjustmentsDerivedAtom,
} from "src/state/derived-branch-state";

export const useActiveDemandAdjustment = (): DemandAdjustment | undefined => {
  const demandAdjustments = useAtomValue(demandAdjustmentsDerivedAtom);
  return activeDemandAdjustment(demandAdjustments);
};

export const useMainActiveDemandAdjustment = ():
  | DemandAdjustment
  | undefined => {
  const mainDemandAdjustments = useAtomValue(baseDemandAdjustmentsDerivedAtom);
  return activeDemandAdjustment(mainDemandAdjustments);
};
