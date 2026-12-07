import { useMemo } from "react";
import { useAtomValue } from "jotai";
import type { AssetId } from "@epanet-js/hydraulic-model";
import type { NodeExtremes } from "@epanet-js/simulation";
import { simulationDerivedAtom } from "src/state/derived-branch-state";
import { useFeatureFlag } from "src/hooks/use-feature-flags";

export const useNodeExtremes = (nodeId: AssetId): NodeExtremes | null => {
  const isMiddleStepsOn = useFeatureFlag("FLAG_MIDDLE_STEPS");
  const simulation = useAtomValue(simulationDerivedAtom);

  return useMemo(() => {
    if (!isMiddleStepsOn || simulation.status === "failure") return null;
    if (!("epsResultsReader" in simulation)) return null;

    const reader = simulation.epsResultsReader;
    if (!reader || reader.timestepCount <= 1) return null;
    return reader.getNodeExtremes(nodeId);
  }, [isMiddleStepsOn, simulation, nodeId]);
};
