import {
  type CustomerPointId,
  type DemandAdjustment,
} from "@epanet-js/hydraulic-model";
import {
  adjustedBaseDemand,
  firstAdjustedPatternId,
  averageAdjustedDemand,
} from "src/hydraulic-model/demand-adjustments";
import {
  getCustomerPointDemands,
  type HydraulicModel,
  type PatternId,
} from "src/hydraulic-model";
import type { UnitsSpec } from "@epanet-js/project-settings";

export type CustomerPointRow = {
  id: CustomerPointId;
  label: string;
  connectedPipeLabel: string | null;
  connectedJunctionLabel: string | null;
  baseDemand: number;
  patternId: PatternId | null;
  demandsCount: number;
  avgDemand: number;
};

export type CpAccessorCtx = {
  model: HydraulicModel;
  units: UnitsSpec;
  demandAdjustment?: DemandAdjustment;
};

const CP_COMPUTED_KEYS = new Set<keyof CustomerPointRow>([
  "connectedPipeLabel",
  "connectedJunctionLabel",
  "baseDemand",
  "avgDemand",
  "demandsCount",
  "patternId",
]);

export function isCpComputedKey(key: string): boolean {
  return CP_COMPUTED_KEYS.has(key as keyof CustomerPointRow);
}

export function cpAccessor(
  key: keyof CustomerPointRow,
  ctx: CpAccessorCtx,
): (row: CustomerPointRow) => unknown {
  return (row) => {
    const { model, demandAdjustment } = ctx;
    const cp = model.customerPoints.get(row.id);
    if (!cp) return null;
    const demands = () => getCustomerPointDemands(model.demands, row.id);

    switch (key) {
      case "connectedPipeLabel":
        return cp.connection
          ? (model.assets.get(cp.connection.pipeId)?.label ?? null)
          : null;
      case "connectedJunctionLabel":
        return cp.connection
          ? (model.assets.get(cp.connection.junctionId)?.label ?? null)
          : null;
      case "demandsCount":
        return getCustomerPointDemands(model.demands, row.id).length;
      case "patternId":
        return firstAdjustedPatternId(
          demands(),
          demandAdjustment,
          model.patterns,
        );
      case "baseDemand":
        return adjustedBaseDemand(demands()[0], demandAdjustment);
      case "avgDemand":
        return averageAdjustedDemand(
          demands(),
          demandAdjustment,
          model.patterns,
        );
      default:
        return null;
    }
  };
}

export function buildCustomerPointModelRows(
  hydraulicModel: HydraulicModel,
  onlyIds?: ReadonlySet<number>,
): CustomerPointRow[] {
  const rows: CustomerPointRow[] = [];
  for (const cp of hydraulicModel.customerPoints.values()) {
    if (onlyIds && !onlyIds.has(cp.id)) continue;
    rows.push(cp as unknown as CustomerPointRow);
  }
  return rows;
}
