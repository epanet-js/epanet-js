import { useMemo } from "react";
import { useAtomValue } from "jotai";
import type { AssetId } from "@epanet-js/hydraulic-model";
import type { Extremes, NodeExtremes } from "@epanet-js/simulation";
import { simulationDerivedAtom } from "src/state/derived-branch-state";
import { useFeatureFlag } from "src/hooks/use-feature-flags";
import type {
  QuickGraphAssetType,
  QuickGraphPropertyByAssetType,
} from "src/lib/asset-graph";

export const useNodeExtremes = (nodeId: AssetId): NodeExtremes | null => {
  const reader = useExtremesReader();
  return useMemo(
    () => reader?.getNodeExtremes(nodeId) ?? null,
    [reader, nodeId],
  );
};

export const useGraphExtremes = (
  assetId: AssetId,
  assetType: QuickGraphAssetType,
  property: QuickGraphPropertyByAssetType[QuickGraphAssetType],
): Extremes | null => {
  const reader = useExtremesReader();
  return useMemo(() => {
    if (!reader || !nodeTypes.includes(assetType)) return null;
    if (property === "level") return reader.getTankLevelExtremes(assetId);
    if (property === "pressure" || property === "head")
      return reader.getNodeExtremes(assetId)?.[property] ?? null;
    return null;
  }, [reader, assetId, assetType, property]);
};

const nodeTypes: QuickGraphAssetType[] = ["junction", "tank", "reservoir"];

const useExtremesReader = () => {
  const isMiddleStepsOn = useFeatureFlag("FLAG_MIDDLE_STEPS");
  const simulation = useAtomValue(simulationDerivedAtom);

  if (!isMiddleStepsOn || simulation.status === "failure") return null;
  if (!("epsResultsReader" in simulation)) return null;

  const reader = simulation.epsResultsReader;
  return reader && reader.timestepCount > 1 ? reader : null;
};
