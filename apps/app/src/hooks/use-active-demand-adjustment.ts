import { useAtomValue } from "jotai";
import {
  type DemandAdjustment,
  activeDemandAdjustment,
} from "@epanet-js/hydraulic-model";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import {
  baseDemandAdjustmentsDerivedAtom,
  demandAdjustmentsDerivedAtom,
} from "src/state/derived-branch-state";

export const useActiveDemandAdjustment = (): DemandAdjustment | undefined => {
  const isDemandScalingOn = useFeatureFlag("FLAG_DEMAND_SCALING");
  const demandAdjustments = useAtomValue(demandAdjustmentsDerivedAtom);
  return isDemandScalingOn
    ? activeDemandAdjustment(demandAdjustments)
    : undefined;
};

export const useMainActiveDemandAdjustment = ():
  | DemandAdjustment
  | undefined => {
  const isDemandScalingOn = useFeatureFlag("FLAG_DEMAND_SCALING");
  const mainDemandAdjustments = useAtomValue(baseDemandAdjustmentsDerivedAtom);
  return isDemandScalingOn
    ? activeDemandAdjustment(mainDemandAdjustments)
    : undefined;
};
