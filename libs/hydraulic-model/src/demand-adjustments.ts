import { nanoid } from "nanoid";
import { getActiveCustomerPoints } from "./customer-points";
import {
  type Demand,
  averagePatternMultiplier,
  getCustomerPointDemands,
  getJunctionDemands,
} from "./demands";
import type { HydraulicModel } from "./hydraulic-model";
import type { PatternId, Patterns } from "./patterns";

export type DemandAdjustmentId = string;

export const CONSTANT_PATTERN = "constant";

export type DemandPatternKey = PatternId | typeof CONSTANT_PATTERN;

export type PatternRule = { factor?: number; swapTo?: DemandPatternKey };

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

export const ownPatternSwap = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
): DemandPatternKey | undefined => adjustment.byPattern?.[key]?.swapTo;

const swapTarget = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
  patternExists: (patternId: PatternId) => boolean,
): DemandPatternKey => {
  const swapTo = ownPatternSwap(adjustment, key);
  if (swapTo === undefined) return key;
  return swapTo === CONSTANT_PATTERN || patternExists(swapTo) ? swapTo : key;
};

export const adjustedPatternId = (
  adjustment: DemandAdjustment,
  patternId: PatternId | undefined,
  patterns: Patterns,
): PatternId | undefined => {
  const target = swapTarget(adjustment, demandPatternKey(patternId), (id) =>
    patterns.has(id),
  );
  return target === CONSTANT_PATTERN ? undefined : target;
};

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

const withPatternRule = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
  rule: PatternRule,
): DemandAdjustment => {
  const definedRule: PatternRule = { ...rule };
  if (definedRule.factor === undefined) delete definedRule.factor;
  if (definedRule.swapTo === undefined) delete definedRule.swapTo;
  const byPattern: PatternRules = {
    ...adjustment.byPattern,
    [key]: definedRule,
  };
  if (Object.keys(definedRule).length === 0) delete byPattern[key];
  const next: DemandAdjustment = { ...adjustment, byPattern };
  if (Object.keys(byPattern).length === 0) delete next.byPattern;
  return next;
};

export const withPatternFactor = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
  factor: number | undefined,
): DemandAdjustment =>
  withPatternRule(adjustment, key, { ...adjustment.byPattern?.[key], factor });

export const withPatternSwap = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
  swapTo: DemandPatternKey | undefined,
): DemandAdjustment =>
  withPatternRule(adjustment, key, {
    ...adjustment.byPattern?.[key],
    swapTo: swapTo === key ? undefined : swapTo,
  });

export const withoutPatternRule = (
  adjustment: DemandAdjustment,
  key: DemandPatternKey,
): DemandAdjustment => withPatternRule(adjustment, key, {});

export const resolveDemands = (
  demands: Demand[],
  adjustment: DemandAdjustment | undefined,
  patterns: Patterns,
): Demand[] =>
  adjustment
    ? demands.map((demand) => {
        const baseDemand =
          demand.baseDemand *
          demandAdjustmentFactor(adjustment, demand.patternId);
        const patternId = adjustedPatternId(
          adjustment,
          demand.patternId,
          patterns,
        );
        return patternId === demand.patternId
          ? { ...demand, baseDemand }
          : { ...demand, baseDemand, patternId };
      })
    : demands;

const factorFor = (
  demand: Demand,
  adjustment: DemandAdjustment | undefined,
): number =>
  adjustment ? demandAdjustmentFactor(adjustment, demand.patternId) : 1;

export const adjustedBaseDemand = (
  demand: Demand | undefined,
  adjustment: DemandAdjustment | undefined,
): number => (demand ? demand.baseDemand * factorFor(demand, adjustment) : 0);

export const averageAdjustedDemand = (
  demands: Demand[],
  adjustment: DemandAdjustment | undefined,
  patterns: Patterns,
): number =>
  demands.reduce((total, demand) => {
    const patternId = adjustment
      ? adjustedPatternId(adjustment, demand.patternId, patterns)
      : demand.patternId;
    return (
      total +
      demand.baseDemand *
        factorFor(demand, adjustment) *
        (patternId ? averagePatternMultiplier(patternId, patterns) : 1)
    );
  }, 0);

export const demandAdjustmentUsingPattern = (
  adjustments: DemandAdjustment[],
  patternId: PatternId,
): DemandAdjustment | undefined =>
  adjustments.find((adjustment) =>
    Object.entries(adjustment.byPattern ?? {}).some(
      ([key, rule]) =>
        rule?.swapTo === patternId ||
        (key === String(patternId) &&
          (rule?.factor !== undefined || rule?.swapTo !== undefined)),
    ),
  );

export const isPatternUsedByDemandAdjustments = (
  adjustments: DemandAdjustment[],
  patternId: PatternId,
): boolean =>
  demandAdjustmentUsingPattern(adjustments, patternId) !== undefined;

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
  swapTarget(adjustment, key, (patternId) => averages.has(patternId));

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

export const demandAdjustmentsFromMultiplier = (
  globalDemandMultiplier: number,
): DemandAdjustments | undefined => {
  if (globalDemandMultiplier === 1) return undefined;
  const id = newDemandAdjustmentId();
  return {
    adjustments: [
      {
        id,
        version: newDemandAdjustmentVersion(),
        label: `×${globalDemandMultiplier}`,
        defaultFactor: globalDemandMultiplier,
      },
    ],
    activeId: id,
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

export const withActiveDemandAdjustment = (
  adjustments: DemandAdjustment[],
  activeId: DemandAdjustmentId | null,
): DemandAdjustments => {
  const requested = {
    adjustments,
    activeId: activeId ?? BASE_DEMAND_ADJUSTMENT_ID,
  };
  return isDemandAdjustmentAvailable(requested, requested.activeId)
    ? requested
    : { adjustments, activeId: BASE_DEMAND_ADJUSTMENT_ID };
};

export const buildUpdatedDemandAdjustments = (
  demandAdjustments: DemandAdjustments,
  adjustments: DemandAdjustment[],
): DemandAdjustments => {
  const versioned = adjustments.map((adjustment) => {
    const previous = findDemandAdjustment(demandAdjustments, adjustment.id);
    return previous && areDemandRulesEqual(previous, adjustment)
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

const normalizeLabel = (label: string): string =>
  label.trim().toLocaleLowerCase();

export const findDemandAdjustmentByLabel = (
  adjustments: DemandAdjustment[],
  label: string,
): DemandAdjustment | undefined => {
  const normalized = normalizeLabel(label);
  return adjustments.find(
    (adjustment) => normalizeLabel(adjustment.label) === normalized,
  );
};

export const isDemandAdjustmentLabelAvailable = (
  adjustments: DemandAdjustment[],
  label: string,
  reservedLabels: string[],
  excludeId?: DemandAdjustmentId,
): boolean => {
  const normalized = normalizeLabel(label);
  if (!normalized) return false;
  if (reservedLabels.some((r) => normalizeLabel(r) === normalized))
    return false;
  return !adjustments.some(
    (adjustment) =>
      adjustment.id !== excludeId &&
      normalizeLabel(adjustment.label) === normalized,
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
      areDemandRulesEqual(adjustment, b[i]),
  );

export const areDemandRulesEqual = (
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
    entries.every(
      ([key, rule]) =>
        other[key]?.factor === rule?.factor &&
        other[key]?.swapTo === rule?.swapTo,
    )
  );
};
