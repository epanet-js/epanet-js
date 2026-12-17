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

export const demandAdjustmentKinds = (
  adjustment: DemandAdjustment | undefined,
): ("globalScaling" | "patternScaling")[] => {
  if (adjustment === undefined) return [];
  const kinds: ("globalScaling" | "patternScaling")[] = [];
  if (adjustment.defaultFactor !== undefined && adjustment.defaultFactor !== 1)
    kinds.push("globalScaling");
  const hasPatternRules = Object.values(adjustment.byPattern ?? {}).some(
    (rule) => rule?.factor !== undefined,
  );
  if (hasPatternRules) kinds.push("patternScaling");
  return kinds;
};

export const useMainActiveDemandAdjustment = ():
  | DemandAdjustment
  | undefined => {
  const mainDemandAdjustments = useAtomValue(baseDemandAdjustmentsDerivedAtom);
  return activeDemandAdjustment(mainDemandAdjustments);
};
