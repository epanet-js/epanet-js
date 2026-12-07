import { useMemo } from "react";
import { useAtomValue } from "jotai";
import type { AssetId } from "@epanet-js/hydraulic-model";
import type { NodeExtremes } from "@epanet-js/simulation";
import { simulationDerivedAtom } from "src/state/derived-branch-state";
import { useFeatureFlag } from "src/hooks/use-feature-flags";

export const useNodeExtremes = (nodeId: AssetId): NodeExtremes | null => {
  const reader = useExtremesReader();
  return useMemo(
    () => reader?.getNodeExtremes(nodeId) ?? null,
    [reader, nodeId],
  );
};

const useExtremesReader = () => {
  const isMiddleStepsOn = useFeatureFlag("FLAG_MIDDLE_STEPS");
  const simulation = useAtomValue(simulationDerivedAtom);

  if (!isMiddleStepsOn || simulation.status === "failure") return null;
  if (!("epsResultsReader" in simulation)) return null;

  const reader = simulation.epsResultsReader;
  return reader && reader.timestepCount > 1 ? reader : null;
};
