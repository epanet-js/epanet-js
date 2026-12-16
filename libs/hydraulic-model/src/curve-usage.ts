import { Pump } from "./asset-types/pump";
import { Tank } from "./asset-types/tank";
import { Valve } from "./asset-types/valve";
import type { CurveId } from "./curves";
import type { HydraulicModel } from "./hydraulic-model";

export type CurveUse = {
  kind: "pumpCurve" | "pumpEfficiency" | "tankVolume" | "valveCurve";
  label: string;
};

export const findCurveUse = (
  hydraulicModel: HydraulicModel,
  curveId: CurveId,
): CurveUse | null => {
  for (const asset of hydraulicModel.assets.values()) {
    const { label } = asset;
    if (asset instanceof Pump) {
      if (asset.curveId === curveId) return { kind: "pumpCurve", label };
      if (asset.efficiencyCurveId === curveId)
        return { kind: "pumpEfficiency", label };
    } else if (asset instanceof Tank) {
      if (asset.volumeCurveId === curveId) return { kind: "tankVolume", label };
    } else if (asset instanceof Valve) {
      if (asset.curveId === curveId) return { kind: "valveCurve", label };
    }
  }
  return null;
};

export const isCurveInUse = (
  hydraulicModel: HydraulicModel,
  curveId: CurveId,
): boolean => findCurveUse(hydraulicModel, curveId) !== null;
