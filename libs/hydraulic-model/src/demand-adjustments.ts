import { nanoid } from "nanoid";

export type DemandAdjustmentId = string;

export type DemandAdjustment = {
  id: DemandAdjustmentId;
  label: string;
  defaultFactor?: number;
};

export const demandAdjustmentDefaultFactor = (
  adjustment: DemandAdjustment,
): number => adjustment.defaultFactor ?? 1;

export type DemandAdjustments = {
  adjustments: DemandAdjustment[];
  activeId: DemandAdjustmentId;
};

export const BASE_DEMAND_ADJUSTMENT_ID: DemandAdjustmentId = "base";

const MULTIPLIER_ADJUSTMENT_ID: DemandAdjustmentId = "multiplier";

export const demandAdjustmentsFromMultiplier = (
  globalDemandMultiplier: number,
): DemandAdjustments => {
  if (globalDemandMultiplier === 1) {
    return { adjustments: [], activeId: BASE_DEMAND_ADJUSTMENT_ID };
  }
  return {
    adjustments: [
      {
        id: MULTIPLIER_ADJUSTMENT_ID,
        label: `×${globalDemandMultiplier}`,
        defaultFactor: globalDemandMultiplier,
      },
    ],
    activeId: MULTIPLIER_ADJUSTMENT_ID,
  };
};

export const isDemandAdjustmentAvailable = (
  demandAdjustments: DemandAdjustments,
  id: DemandAdjustmentId,
): boolean =>
  id === BASE_DEMAND_ADJUSTMENT_ID ||
  demandAdjustments.adjustments.some((adjustment) => adjustment.id === id);

export const replaceDemandAdjustments = (
  demandAdjustments: DemandAdjustments,
  adjustments: DemandAdjustment[],
): DemandAdjustments => {
  const next = { adjustments, activeId: demandAdjustments.activeId };
  return isDemandAdjustmentAvailable(next, next.activeId)
    ? next
    : { adjustments, activeId: BASE_DEMAND_ADJUSTMENT_ID };
};

export const newDemandAdjustmentId = (): DemandAdjustmentId => nanoid();

export const isDemandAdjustmentLabelAvailable = (
  adjustments: DemandAdjustment[],
  label: string,
  reservedLabels: string[],
  excludeId?: DemandAdjustmentId,
): boolean => {
  const normalized = label.trim().toLocaleLowerCase();
  if (!normalized) return false;
  if (reservedLabels.some((r) => r.toLocaleLowerCase() === normalized))
    return false;
  return !adjustments.some(
    (adjustment) =>
      adjustment.id !== excludeId &&
      adjustment.label.toLocaleLowerCase() === normalized,
  );
};

export const areDemandAdjustmentListsEqual = (
  a: DemandAdjustment[],
  b: DemandAdjustment[],
): boolean =>
  a.length === b.length &&
  a.every(
    (adjustment, i) =>
      adjustment.id === b[i].id &&
      adjustment.label === b[i].label &&
      demandAdjustmentDefaultFactor(adjustment) ===
        demandAdjustmentDefaultFactor(b[i]),
  );
