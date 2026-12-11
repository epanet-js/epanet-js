import { useMemo } from "react";
import { useAtomValue } from "jotai";
import type { AssetId } from "@epanet-js/hydraulic-model";
import type { NodeExtremes } from "@epanet-js/simulation";
import { simulationDerivedAtom } from "src/state/derived-branch-state";

export const useNodeExtremes = (nodeId: AssetId): NodeExtremes | null => {
  const reader = useExtremesReader();
  return useMemo(
    () => reader?.getNodeExtremes(nodeId) ?? null,
    [reader, nodeId],
  );
};

const useExtremesReader = () => {
  const simulation = useAtomValue(simulationDerivedAtom);

  if (simulation.status === "failure") return null;
  if (!("epsResultsReader" in simulation)) return null;

  const reader = simulation.epsResultsReader;
  return reader && reader.timestepCount > 1 ? reader : null;
};
