import { useAtomValue } from "jotai";
import isEqual from "lodash/isEqual";
import { worktreeAtom } from "src/state/scenarios";
import { baseModelDerivedAtom } from "src/state/derived-branch-state";
import type { PropertyComparison } from "./use-asset-comparison";
import { type CustomerPointId } from "@epanet-js/hydraulic-model";
import {
  type Demand,
  areDemandsEqual,
  calculateAverageDemand,
  getCustomerPointDemands,
  resolveDemands,
} from "@epanet-js/hydraulic-model";
import { useMainActiveDemandAdjustment } from "./use-active-demand-adjustment";

export function useCustomerPointComparison(
  customerPointId: CustomerPointId | undefined,
) {
  const worktree = useAtomValue(worktreeAtom);
  const baseModel = useAtomValue(baseModelDerivedAtom);
  const isInScenario = worktree.activeBranchId !== worktree.mainId;
  const mainDemandAdjustment = useMainActiveDemandAdjustment();

  const isNew =
    isInScenario &&
    customerPointId != null &&
    !baseModel.customerPoints.has(customerPointId);

  const getComparison = <T>(
    propertyName: string,
    currentValue: T,
  ): PropertyComparison<T> => {
    if (!isInScenario || customerPointId == null || isNew) {
      return { hasChanged: false };
    }

    const baseCustomerPoint = baseModel.customerPoints.get(customerPointId);
    if (!baseCustomerPoint) {
      return { hasChanged: false };
    }

    const baseValue = baseCustomerPoint.getProperty(propertyName) as T;
    const hasChanged = !isEqual(currentValue ?? null, baseValue ?? null);

    return { hasChanged, baseValue };
  };

  const getDemandComparison = (
    currentAverageDemand: number,
  ): PropertyComparison<number> => {
    if (!isInScenario || customerPointId == null || isNew)
      return { hasChanged: false };
    const baseDemands = getCustomerPointDemands(
      baseModel.demands,
      customerPointId,
    );
    const baseAverage = calculateAverageDemand(
      resolveDemands(baseDemands, mainDemandAdjustment, baseModel.patterns),
      baseModel.patterns,
    );
    return {
      hasChanged: baseAverage !== currentAverageDemand,
      baseValue: baseAverage,
    };
  };

  const getDemandsComparison = (
    currentDemands: Demand[],
  ): PropertyComparison<Demand[]> => {
    if (!isInScenario || customerPointId == null || isNew)
      return { hasChanged: false };
    const baseDemands = resolveDemands(
      getCustomerPointDemands(baseModel.demands, customerPointId),
      mainDemandAdjustment,
      baseModel.patterns,
    );
    return {
      hasChanged: !areDemandsEqual(currentDemands, baseDemands),
      baseValue: baseDemands,
    };
  };

  return {
    isInScenario,
    isNew,
    getComparison,
    getDemandComparison,
    getDemandsComparison,
  };
}
