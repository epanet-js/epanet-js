import {
  BASE_DEMAND_ADJUSTMENT_ID,
  CONSTANT_PATTERN,
  type Demand,
  type DemandAdjustment,
  type DemandPatternKey,
  type HydraulicModel,
  type PatternId,
  type Patterns,
  adjustedPatternId,
  averagePatternMultiplier,
  demandAdjustmentDefaultFactor,
  demandAdjustmentFactor,
  demandPatternKey,
  getActiveCustomerPoints,
  getCustomerPointDemands,
  getJunctionDemands,
  patternFactor,
  resolvePatternSwap,
} from "@epanet-js/hydraulic-model";

export const baseDemandAdjustment = (label: string): DemandAdjustment => ({
  id: BASE_DEMAND_ADJUSTMENT_ID,
  version: BASE_DEMAND_ADJUSTMENT_ID,
  label,
});

const factorFor = (
  demand: Demand,
  adjustment: DemandAdjustment | undefined,
): number =>
  adjustment ? demandAdjustmentFactor(adjustment, demand.patternId) : 1;

export const adjustedBaseDemand = (
  demand: Demand | undefined,
  adjustment: DemandAdjustment | undefined,
): number => (demand ? demand.baseDemand * factorFor(demand, adjustment) : 0);

const patternFor = (
  demand: Demand,
  adjustment: DemandAdjustment | undefined,
  patterns: Patterns,
): PatternId | undefined =>
  adjustment
    ? adjustedPatternId(adjustment, demand.patternId, patterns)
    : demand.patternId;

export const firstAdjustedPatternId = (
  demands: Demand[],
  adjustment: DemandAdjustment | undefined,
  patterns: Patterns,
): PatternId | null =>
  demands[0] ? (patternFor(demands[0], adjustment, patterns) ?? null) : null;

export const averageAdjustedDemand = (
  demands: Demand[],
  adjustment: DemandAdjustment | undefined,
  patterns: Patterns,
): number =>
  demands.reduce((total, demand) => {
    const patternId = patternFor(demand, adjustment, patterns);
    return (
      total +
      demand.baseDemand *
        factorFor(demand, adjustment) *
        (patternId ? averagePatternMultiplier(patternId, patterns) : 1)
    );
  }, 0);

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

export type PatternAverages = Map<DemandPatternKey, number>;

export const computePatternAverages = (
  distribution: DemandDistribution,
  patterns: Patterns,
): PatternAverages => {
  const averages: PatternAverages = new Map();
  if (distribution.has(CONSTANT_PATTERN)) averages.set(CONSTANT_PATTERN, 1);
  for (const patternId of patterns.keys()) {
    averages.set(patternId, averagePatternMultiplier(patternId, patterns));
  }
  return averages;
};

export const adjustedPatternKey = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
  averages: PatternAverages,
): DemandPatternKey =>
  resolvePatternSwap(adjustment, key, (patternId) => averages.has(patternId));

const averageOf = (averages: PatternAverages, key: DemandPatternKey) =>
  averages.get(key) ?? 1;

export const swappedAverageDemand = (
  baseDemand: number,
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
  averages: PatternAverages,
): number =>
  baseDemand *
  averageOf(averages, adjustedPatternKey(adjustment, key, averages));

export const adjustedAverageDemand = (
  baseDemand: number,
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
  averages: PatternAverages,
): number =>
  swappedAverageDemand(baseDemand, adjustment, key, averages) *
  patternFactor(adjustment, key);

export const totalAdjustedAverageDemand = (
  distribution: DemandDistribution,
  adjustment: DemandAdjustment,
  averages: PatternAverages,
  keys: Iterable<DemandPatternKey> = distribution.keys(),
): number => {
  let total = 0;
  for (const key of keys) {
    const base = distribution.get(key);
    if (base === undefined) continue;
    total += adjustedAverageDemand(base, adjustment, key, averages);
  }
  return total;
};

export const weightedPatternFactor = (
  distribution: DemandDistribution,
  adjustment: DemandAdjustment,
  averages: PatternAverages,
  keys: Iterable<DemandPatternKey> = distribution.keys(),
): number => {
  let average = 0;
  let weighted = 0;
  for (const key of keys) {
    const keyBase = distribution.get(key);
    if (keyBase === undefined) continue;
    const keyAverage = swappedAverageDemand(keyBase, adjustment, key, averages);
    average += keyAverage;
    weighted += keyAverage * patternFactor(adjustment, key);
  }
  return average
    ? weighted / average
    : demandAdjustmentDefaultFactor(adjustment);
};

export const factorForAverageDemand = (
  averageDemand: number,
  baseDemand: number,
  key: DemandPatternKey,
  averages: PatternAverages,
): number | undefined => {
  if (averageDemand === 0) return 0;
  const unscaled = baseDemand * averageOf(averages, key);
  return unscaled === 0 ? undefined : averageDemand / unscaled;
};

export type DemandAdjustmentKind =
  | "globalScaling"
  | "patternScaling"
  | "patternSwap";

export const demandAdjustmentKinds = (
  adjustment: DemandAdjustment | undefined,
): DemandAdjustmentKind[] => {
  if (adjustment === undefined) return [];
  const kinds: DemandAdjustmentKind[] = [];
  const defaultFactor = demandAdjustmentDefaultFactor(adjustment);
  if (defaultFactor !== 1) kinds.push("globalScaling");
  const rules = Object.values(adjustment.byPattern ?? {});
  if (
    rules.some(
      (rule) => rule?.factor !== undefined && rule.factor !== defaultFactor,
    )
  )
    kinds.push("patternScaling");
  if (rules.some((rule) => rule?.swapTo !== undefined))
    kinds.push("patternSwap");
  return kinds;
};
