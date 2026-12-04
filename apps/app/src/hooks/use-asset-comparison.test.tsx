import { renderHook } from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import { describe, it, expect, beforeEach } from "vitest";
import type { Demand, DemandAdjustment } from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { HydraulicModel } from "src/hydraulic-model";
import type { Store } from "src/state";
import { stagingModelDerivedAtom } from "src/state/derived-branch-state";
import { stubFeatureOff, stubFeatureOn } from "src/__helpers__/feature-flags";
import {
  activeDemandAdjustment,
  setBranchesState,
} from "src/__helpers__/branches";
import { useAssetComparison } from "./use-asset-comparison";

const J1 = 1;
const RESIDENTIAL = 1;
const COMMERCIAL = 2;

const MIN_NIGHT: DemandAdjustment = {
  id: "min-night",
  version: "min-night-v1",
  label: "Min night",
  defaultFactor: 0.5,
};

describe("useAssetComparison", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  describe("direct demand", () => {
    it("never differs outside a scenario", () => {
      const store = setBranchesState({
        main: { model: aModel([{ baseDemand: 10 }]) },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandComparison(12)).toEqual({
        hasChanged: false,
      });
      expect(comparison.getDirectDemandsComparison([])).toEqual({
        hasChanged: false,
      });
    });

    it("differs from Main's average when the scenario changes a demand", () => {
      const store = setBranchesState({
        main: { model: aModel([{ baseDemand: 10, patternId: RESIDENTIAL }]) },
        scenario: {
          model: aModel([{ baseDemand: 12, patternId: RESIDENTIAL }]),
        },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandComparison(12)).toEqual({
        hasChanged: true,
        baseValue: 10,
      });
    });

    it("scales Main's average by Main's active adjustment", () => {
      const demands = [{ baseDemand: 10, patternId: RESIDENTIAL }];
      const store = setBranchesState({
        main: {
          model: aModel(demands),
          demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
        },
        scenario: {
          model: aModel(demands),
          demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
        },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandComparison(5)).toEqual({
        hasChanged: false,
        baseValue: 5,
      });
    });

    it("differs when only the scenario has an adjustment active", () => {
      const demands = [{ baseDemand: 10, patternId: RESIDENTIAL }];
      const store = setBranchesState({
        main: { model: aModel(demands) },
        scenario: {
          model: aModel(demands),
          demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
        },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandComparison(5)).toEqual({
        hasChanged: true,
        baseValue: 10,
      });
    });

    it("ignores Main's adjustment when demand scaling is off", () => {
      stubFeatureOff("FLAG_DEMAND_SCALING");
      const demands = [{ baseDemand: 10, patternId: RESIDENTIAL }];
      const store = setBranchesState({
        main: {
          model: aModel(demands),
          demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
        },
        scenario: { model: aModel(demands) },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandComparison(10)).toEqual({
        hasChanged: false,
        baseValue: 10,
      });
    });
  });

  describe("direct demand rows", () => {
    it("differs when a row changes pattern though the average is the same", () => {
      const store = setBranchesState({
        main: { model: aModel([{ baseDemand: 10, patternId: RESIDENTIAL }]) },
        scenario: {
          model: aModel([{ baseDemand: 10, patternId: COMMERCIAL }]),
        },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandComparison(10).hasChanged).toBe(false);
      expect(
        comparison.getDirectDemandsComparison([
          { baseDemand: 10, patternId: COMMERCIAL },
        ]),
      ).toEqual({
        hasChanged: true,
        baseValue: [{ baseDemand: 10, patternId: RESIDENTIAL }],
      });
    });

    it("differs when a row is split though the average is the same", () => {
      const store = setBranchesState({
        main: { model: aModel([{ baseDemand: 10 }]) },
        scenario: { model: aModel([{ baseDemand: 5 }, { baseDemand: 5 }]) },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandComparison(10).hasChanged).toBe(false);
      expect(
        comparison.getDirectDemandsComparison([
          { baseDemand: 5 },
          { baseDemand: 5 },
        ]).hasChanged,
      ).toBe(true);
    });

    it("does not differ when the same rows are in another order", () => {
      const store = setBranchesState({
        main: {
          model: aModel([
            { baseDemand: 10, patternId: RESIDENTIAL },
            { baseDemand: 4 },
          ]),
        },
        scenario: {
          model: aModel([
            { baseDemand: 4 },
            { baseDemand: 10, patternId: RESIDENTIAL },
          ]),
        },
      });

      const comparison = renderComparison(store);

      expect(
        comparison.getDirectDemandsComparison([
          { baseDemand: 4 },
          { baseDemand: 10, patternId: RESIDENTIAL },
        ]).hasChanged,
      ).toBe(false);
    });

    it("differs when a row is repeated in place of another", () => {
      const store = setBranchesState({
        main: { model: aModel([{ baseDemand: 10 }, { baseDemand: 4 }]) },
        scenario: { model: aModel([{ baseDemand: 10 }, { baseDemand: 10 }]) },
      });

      const comparison = renderComparison(store);

      expect(
        comparison.getDirectDemandsComparison([
          { baseDemand: 10 },
          { baseDemand: 10 },
        ]).hasChanged,
      ).toBe(true);
    });

    it("compares with Main's rows scaled by Main's active adjustment", () => {
      const demands = [
        { baseDemand: 10, patternId: RESIDENTIAL },
        { baseDemand: 4 },
      ];
      const resolvedDemands = [
        { baseDemand: 5, patternId: RESIDENTIAL },
        { baseDemand: 2 },
      ];
      const store = setBranchesState({
        main: {
          model: aModel(demands),
          demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
        },
        scenario: {
          model: aModel(demands),
          demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
        },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandsComparison(resolvedDemands)).toEqual({
        hasChanged: false,
        baseValue: resolvedDemands,
      });
    });

    it("compares with Main's rows unscaled when demand scaling is off", () => {
      stubFeatureOff("FLAG_DEMAND_SCALING");
      const demands = [{ baseDemand: 10, patternId: RESIDENTIAL }];
      const store = setBranchesState({
        main: {
          model: aModel(demands),
          demandAdjustments: activeDemandAdjustment(MIN_NIGHT),
        },
        scenario: { model: aModel(demands) },
      });

      const comparison = renderComparison(store);

      expect(comparison.getDirectDemandsComparison(demands)).toEqual({
        hasChanged: false,
        baseValue: demands,
      });
    });
  });
});

const aModel = (demands: Demand[]): HydraulicModel =>
  HydraulicModelBuilder.with()
    .aDemandPattern(RESIDENTIAL, "RESIDENTIAL", [1])
    .aDemandPattern(COMMERCIAL, "COMMERCIAL", [1])
    .aJunction(J1, { label: "J1" })
    .aJunctionDemand(J1, demands)
    .build();

const renderComparison = (store: Store) => {
  const junction = store.get(stagingModelDerivedAtom).assets.get(J1);
  return renderHook(() => useAssetComparison(junction), {
    wrapper: ({ children }) => (
      <JotaiProvider store={store}>{children}</JotaiProvider>
    ),
  }).result.current;
};
