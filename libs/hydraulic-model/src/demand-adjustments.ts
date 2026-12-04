import { nanoid } from "nanoid";
import { getActiveCustomerPoints } from "./customer-points";
import {
  type Demand,
  getCustomerPointDemands,
  getJunctionDemands,
} from "./demands";
import type { HydraulicModel } from "./hydraulic-model";
import type { PatternId } from "./patterns";

export type DemandAdjustmentId = string;

export const CONSTANT_PATTERN = "constant";

export type DemandPatternKey = PatternId | typeof CONSTANT_PATTERN;

export type PatternRule = { factor?: number };

export type PatternRules = Partial<Record<DemandPatternKey, PatternRule>>;

export type DemandAdjustment = {
  id: DemandAdjustmentId;
  version: string;
  label: string;
  defaultFactor?: number;
  byPattern?: PatternRules;
};

export const demandPatternKey = (patternId?: PatternId): DemandPatternKey =>
  patternId ?? CONSTANT_PATTERN;

export const demandAdjustmentDefaultFactor = (
  adjustment: DemandAdjustment,
): number => adjustment.defaultFactor ?? 1;

export const ownPatternFactor = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
): number | undefined => adjustment.byPattern?.[key]?.factor;

export const patternFactor = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
): number =>
  ownPatternFactor(adjustment, key) ??
  demandAdjustmentDefaultFactor(adjustment);

export const demandAdjustmentFactor = (
  adjustment: DemandAdjustment,
  patternId?: PatternId,
): number => patternFactor(adjustment, demandPatternKey(patternId));

export const withDefaultFactor = (
  adjustment: DemandAdjustment,
  factor: number | undefined,
): DemandAdjustment => {
  const next: DemandAdjustment = { ...adjustment, defaultFactor: factor };
  if (factor === undefined) delete next.defaultFactor;
  return next;
};

export const withPatternFactor = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
  factor: number | undefined,
): DemandAdjustment => {
  const rule: PatternRule = { ...adjustment.byPattern?.[key], factor };
  if (factor === undefined) delete rule.factor;
  const byPattern: PatternRules = { ...adjustment.byPattern, [key]: rule };
  if (Object.keys(rule).length === 0) delete byPattern[key];
  const next: DemandAdjustment = { ...adjustment, byPattern };
  if (Object.keys(byPattern).length === 0) delete next.byPattern;
  return next;
};

export const resolveDemands = (
  demands: Demand[],
  adjustment: DemandAdjustment | undefined,
): Demand[] =>
  adjustment
    ? demands.map((demand) => ({
        ...demand,
        baseDemand:
          demand.baseDemand *
          demandAdjustmentFactor(adjustment, demand.patternId),
      }))
    : demands;

export type DemandDistribution = Map<DemandPatternKey, number>;

export function* demandDistributionSteps({
  assets,
  demands,
  customerPointsLookup,
}: Pick<
  HydraulicModel,
  "assets" | "demands" | "customerPointsLookup"
>): Generator<void, DemandDistribution> {
  const distribution: DemandDistribution = new Map();
  const add = (baseDemand: number, patternId?: PatternId) => {
    if (baseDemand === 0) return;
    const key = demandPatternKey(patternId);
    distribution.set(key, (distribution.get(key) ?? 0) + baseDemand);
  };

  for (const asset of assets.values()) {
    if (asset.type !== "junction" || !asset.isActive) continue;
    yield;
    for (const demand of getJunctionDemands(demands, asset.id)) {
      add(demand.baseDemand, demand.patternId);
    }
    for (const customerPoint of getActiveCustomerPoints(
      customerPointsLookup,
      assets,
      asset.id,
    )) {
      yield;
      for (const demand of getCustomerPointDemands(demands, customerPoint.id)) {
        add(demand.baseDemand, demand.patternId);
      }
    }
  }
  return distribution;
}

export const computeDemandDistribution = (
  model: Pick<HydraulicModel, "assets" | "demands" | "customerPointsLookup">,
): DemandDistribution => {
  const steps = demandDistributionSteps(model);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
};

export const totalBaseDemand = (distribution: DemandDistribution) => {
  let total = 0;
  for (const base of distribution.values()) total += base;
  return total;
};

export const totalScaledDemand = (
  distribution: DemandDistribution,
  adjustment: DemandAdjustment,
) => {
  let total = 0;
  for (const [key, base] of distribution) {
    total += base * patternFactor(adjustment, key);
  }
  return total;
};

export type DemandAdjustments = {
  adjustments: DemandAdjustment[];
  activeId: DemandAdjustmentId;
};

export const BASE_DEMAND_ADJUSTMENT_ID: DemandAdjustmentId = "base";

export const baseDemandAdjustment = (label: string): DemandAdjustment => ({
  id: BASE_DEMAND_ADJUSTMENT_ID,
  version: BASE_DEMAND_ADJUSTMENT_ID,
  label,
});

const MULTIPLIER_ADJUSTMENT_ID: DemandAdjustmentId = "multiplier";

export const demandAdjustmentsFromMultiplier = (
  globalDemandMultiplier: number,
  version: string,
): DemandAdjustments => {
  if (globalDemandMultiplier === 1) {
    return { adjustments: [], activeId: BASE_DEMAND_ADJUSTMENT_ID };
  }
  return {
    adjustments: [
      {
        id: MULTIPLIER_ADJUSTMENT_ID,
        version,
        label: `×${globalDemandMultiplier}`,
        defaultFactor: globalDemandMultiplier,
      },
    ],
    activeId: MULTIPLIER_ADJUSTMENT_ID,
  };
};

const findDemandAdjustment = (
  demandAdjustments: DemandAdjustments,
  id: DemandAdjustmentId,
): DemandAdjustment | undefined =>
  demandAdjustments.adjustments.find((adjustment) => adjustment.id === id);

export const activeDemandAdjustment = (
  demandAdjustments: DemandAdjustments,
): DemandAdjustment | undefined =>
  findDemandAdjustment(demandAdjustments, demandAdjustments.activeId);

export const isDemandAdjustmentAvailable = (
  demandAdjustments: DemandAdjustments,
  id: DemandAdjustmentId,
): boolean =>
  id === BASE_DEMAND_ADJUSTMENT_ID ||
  findDemandAdjustment(demandAdjustments, id) !== undefined;

export const buildUpdatedDemandAdjustments = (
  demandAdjustments: DemandAdjustments,
  adjustments: DemandAdjustment[],
): DemandAdjustments => {
  const versioned = adjustments.map((adjustment) => {
    const previous = findDemandAdjustment(demandAdjustments, adjustment.id);
    return previous && areDemandFactorsEqual(previous, adjustment)
      ? { ...adjustment, version: previous.version }
      : { ...adjustment, version: newDemandAdjustmentVersion() };
  });
  const next = { adjustments: versioned, activeId: demandAdjustments.activeId };
  return isDemandAdjustmentAvailable(next, next.activeId)
    ? next
    : { adjustments: versioned, activeId: BASE_DEMAND_ADJUSTMENT_ID };
};

export const newDemandAdjustmentId = (): DemandAdjustmentId => nanoid();

export const newDemandAdjustmentVersion = (): string => nanoid();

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
      areDemandFactorsEqual(adjustment, b[i]),
  );

export const areDemandFactorsEqual = (
  a: DemandAdjustment | undefined,
  b: DemandAdjustment | undefined,
): boolean =>
  a === undefined || b === undefined
    ? a === b
    : demandAdjustmentDefaultFactor(a) === demandAdjustmentDefaultFactor(b) &&
      areRulesByPatternEqual(a.byPattern, b.byPattern);

const areRulesByPatternEqual = (
  a: PatternRules = {},
  b: PatternRules = {},
): boolean => {
  const entries = Object.entries(a);
  const other: Record<string, PatternRule | undefined> = b;
  return (
    entries.length === Object.keys(b).length &&
    entries.every(([key, rule]) => other[key]?.factor === rule?.factor)
  );
};
