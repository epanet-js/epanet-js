import { Node } from "./asset-types/node";
import { Pump } from "./asset-types/pump";
import { Reservoir } from "./asset-types/reservoir";
import type { Demand } from "./demands";
import type { HydraulicModel } from "./hydraulic-model";
import type { PatternId } from "./patterns";

export type PatternUse =
  | { kind: "energyGlobalPrice" }
  | { kind: "junctionDemand"; label: string }
  | { kind: "customerPointDemand"; label: string }
  | { kind: "qualitySource"; label: string }
  | { kind: "reservoirHead"; label: string }
  | { kind: "pumpSpeed"; label: string }
  | { kind: "pumpEnergyPrice"; label: string };

export const findPatternUse = (
  hydraulicModel: HydraulicModel,
  patternId: PatternId,
  energyGlobalPatternId?: PatternId | null,
): PatternUse | null => {
  if (energyGlobalPatternId === patternId) return { kind: "energyGlobalPrice" };

  const { junctions, customerPoints } = hydraulicModel.demands;
  const junctionId = idOfDemandsUsing(junctions, patternId);
  if (junctionId !== null) {
    return {
      kind: "junctionDemand",
      label: hydraulicModel.assets.get(junctionId)?.label ?? String(junctionId),
    };
  }
  const customerPointId = idOfDemandsUsing(customerPoints, patternId);
  if (customerPointId !== null) {
    return {
      kind: "customerPointDemand",
      label:
        hydraulicModel.customerPoints.get(customerPointId)?.label ??
        String(customerPointId),
    };
  }

  for (const asset of hydraulicModel.assets.values()) {
    const { label } = asset;
    if (asset instanceof Node) {
      if (asset.chemicalSourcePatternId === patternId)
        return { kind: "qualitySource", label };
      if (asset instanceof Reservoir && asset.headPatternId === patternId)
        return { kind: "reservoirHead", label };
    } else if (asset instanceof Pump) {
      if (asset.speedPatternId === patternId)
        return { kind: "pumpSpeed", label };
      if (asset.energyPricePatternId === patternId)
        return { kind: "pumpEnergyPrice", label };
    }
  }
  return null;
};

export const isPatternInUse = (
  hydraulicModel: HydraulicModel,
  patternId: PatternId,
  energyGlobalPatternId?: PatternId | null,
): boolean =>
  findPatternUse(hydraulicModel, patternId, energyGlobalPatternId) !== null;

const idOfDemandsUsing = (
  demandLists: Map<number, Demand[]>,
  patternId: PatternId,
): number | null => {
  for (const [id, demands] of demandLists) {
    for (const demand of demands) {
      if (demand.patternId === patternId) return id;
    }
  }
  return null;
};
