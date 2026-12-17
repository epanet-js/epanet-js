import { useMemo } from "react";
import { useAtomValue } from "jotai";
import isEqual from "lodash/isEqual";
import { worktreeAtom } from "src/state/scenarios";
import { baseModelDerivedAtom } from "src/state/derived-branch-state";
import { buildRoughnessInferrer } from "@epanet-js/hydraulic-model";
import { useMainActiveDemandAdjustment } from "./use-active-demand-adjustment";
import type { Asset, Patterns, Pipe, Pump } from "src/hydraulic-model";
import {
  type Pattern,
  type PatternId,
  getActiveCustomerPoints,
  CurveId,
  CurvePoint,
  Curves,
  ICurve,
} from "@epanet-js/hydraulic-model";
import {
  type Demand,
  areDemandsEqual,
  calculateAverageDemand,
  getCustomerPointDemands,
  getJunctionDemands,
  resolveDemands,
} from "@epanet-js/hydraulic-model";

export type ComparisonReference<T = unknown> = {
  label: string;
  value: T;
};

export type PropertyComparison<T = unknown> = {
  hasChanged: boolean;
  baseValue?: T;
  references?: ComparisonReference<T>[];
};

export type PumpCurveComparison = PropertyComparison<
  CurvePoint[] | undefined
> & { curve?: Pick<ICurve, "id" | "label"> };

export function useAssetComparison(asset: Asset | undefined) {
  const worktree = useAtomValue(worktreeAtom);
  const baseModel = useAtomValue(baseModelDerivedAtom);
  const isInScenario = worktree.activeBranchId !== worktree.mainId;
  const mainDemandAdjustment = useMainActiveDemandAdjustment();

  const inferBaseRoughness = useMemo(
    () => buildRoughnessInferrer(baseModel.pipeMaterials),
    [baseModel.pipeMaterials],
  );

  const baseAsset = useMemo(() => {
    if (!isInScenario || !asset) {
      return undefined;
    }
    return baseModel.assets.get(asset.id);
  }, [isInScenario, asset, baseModel]);

  const isNew = isInScenario && asset !== undefined && baseAsset === undefined;

  // Roughness can be inferred from each branch's own pipe library, so the base
  // side is resolved rather than read: a scenario that only changes the
  // material or the library still counts as a change. Callers pass the
  // effective value they display.
  const baseValueOf = (propertyName: string): unknown => {
    if (propertyName !== "roughness")
      return baseAsset!.getProperty(propertyName);

    const basePipe = baseAsset as Pipe;
    return basePipe.roughness ?? inferBaseRoughness(basePipe);
  };

  const getComparison = <T>(
    propertyName: string,
    currentValue: T,
  ): PropertyComparison<T> => {
    if (!isInScenario || !baseAsset) {
      return { hasChanged: false };
    }

    const baseValue = baseValueOf(propertyName) as T;
    const hasChanged = !isEqual(currentValue ?? null, baseValue ?? null);

    return { hasChanged, baseValue };
  };

  const getDirectDemandComparison = (
    currentDirectDemand: number,
  ): PropertyComparison<number> => {
    if (!isInScenario || !baseAsset || !asset) {
      return { hasChanged: false };
    }

    const baseDemands = getJunctionDemands(baseModel.demands, asset.id);

    const baseDirectDemand = calculateAverageDemand(
      resolveDemands(baseDemands, mainDemandAdjustment, baseModel.patterns),
      baseModel.patterns,
    );

    const hasChanged = baseDirectDemand !== currentDirectDemand;

    return { hasChanged, baseValue: baseDirectDemand };
  };

  const getDirectDemandsComparison = (
    currentDirectDemands: Demand[],
  ): PropertyComparison<Demand[]> => {
    if (!isInScenario || !baseAsset || !asset) {
      return { hasChanged: false };
    }

    const baseDirectDemands = resolveDemands(
      getJunctionDemands(baseModel.demands, asset.id),
      mainDemandAdjustment,
      baseModel.patterns,
    );

    return {
      hasChanged: !areDemandsEqual(currentDirectDemands, baseDirectDemands),
      baseValue: baseDirectDemands,
    };
  };

  const getPatternComparison = (
    propertyName: string,
    currentPatternId: PatternId | undefined,
    currentPatterns: Patterns,
  ): PropertyComparison<Pattern> => {
    if (!isInScenario || !baseAsset) {
      return { hasChanged: false };
    }

    const basePatternId = baseAsset.getProperty(propertyName) as
      | PatternId
      | undefined;

    const basePattern = basePatternId
      ? baseModel.patterns.get(basePatternId)
      : undefined;

    if (basePatternId !== currentPatternId) {
      return { hasChanged: true, baseValue: basePattern };
    }

    if (currentPatternId != null) {
      const currentPattern = currentPatterns.get(currentPatternId);
      if (
        basePattern &&
        currentPattern &&
        !isEqual(basePattern.multipliers, currentPattern.multipliers)
      ) {
        return { hasChanged: true, baseValue: basePattern };
      }
    }

    return { hasChanged: false };
  };

  const getCurveComparison = (
    propertyName: string,
    currentCurveId: CurveId | undefined,
    currentCurves: Curves,
  ): PropertyComparison<ICurve> => {
    if (!isInScenario || !baseAsset) {
      return { hasChanged: false };
    }

    const baseCurveId = baseAsset.getProperty(propertyName) as
      | CurveId
      | undefined;

    const baseCurve = baseCurveId
      ? baseModel.curves.get(baseCurveId)
      : undefined;

    if (baseCurveId !== currentCurveId) {
      return { hasChanged: true, baseValue: baseCurve };
    }

    if (currentCurveId != null) {
      const currentCurve = currentCurves.get(currentCurveId);
      if (
        baseCurve &&
        currentCurve &&
        !isEqual(baseCurve.points, currentCurve.points)
      ) {
        return { hasChanged: true, baseValue: baseCurve };
      }
    }

    return { hasChanged: false };
  };

  const getPumpCurveComparison = (
    currentCurve: CurvePoint[] | undefined,
  ): PumpCurveComparison => {
    if (!isInScenario || !baseAsset) {
      return { hasChanged: false };
    }
    const baseCurve = (baseAsset as Pump).getCurve(baseModel.curves);
    const baseCurvePoints = baseCurve
      ? "id" in baseCurve
        ? baseCurve.points
        : baseCurve
      : undefined;

    const hasChanged = !isEqual(currentCurve, baseCurvePoints);

    return {
      hasChanged,
      baseValue: baseCurvePoints,
      curve: baseCurve && "id" in baseCurve ? baseCurve : undefined,
    };
  };

  const getCustomerDemandComparison = (
    currentTotalDemand: number,
  ): PropertyComparison<number> => {
    if (!isInScenario || !baseAsset || !asset) {
      return { hasChanged: false };
    }

    const baseCustomerPoints = getActiveCustomerPoints(
      baseModel.customerPointsLookup,
      baseModel.assets,
      asset.id,
    );

    const baseTotalDemand = baseCustomerPoints.reduce(
      (sum, cp) =>
        sum +
        calculateAverageDemand(
          resolveDemands(
            getCustomerPointDemands(baseModel.demands, cp.id),
            mainDemandAdjustment,
            baseModel.patterns,
          ),
          baseModel.patterns,
        ),
      0,
    );

    return {
      hasChanged: baseTotalDemand !== currentTotalDemand,
      baseValue: baseTotalDemand,
    };
  };

  const getCustomerCountComparison = (
    currentCount: number,
  ): PropertyComparison<number> => {
    if (!isInScenario || !baseAsset || !asset) {
      return { hasChanged: false };
    }

    const baseCustomerPoints = getActiveCustomerPoints(
      baseModel.customerPointsLookup,
      baseModel.assets,
      asset.id,
    );

    const baseCount = baseCustomerPoints.length;

    return {
      hasChanged: baseCount !== currentCount,
      baseValue: baseCount,
    };
  };

  return {
    isInScenario,
    getComparison,
    getPatternComparison,
    getDirectDemandComparison,
    getDirectDemandsComparison,
    getCustomerDemandComparison,
    getCustomerCountComparison,
    getCurveComparison,
    getPumpCurveComparison,
    isNew,
  };
}
