import { renderHook } from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import { describe, it, expect, beforeEach } from "vitest";
import type { Demand, DemandAdjustment } from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { HydraulicModel } from "src/hydraulic-model";
import type { Store } from "src/state";
import { stubFeatureOn } from "src/__helpers__/feature-flags";
import {
  activeDemandAdjustment,
  setBranchesState,
} from "src/__helpers__/branches";
import { useCustomerPointComparison } from "./use-customer-point-comparison";

const CP1 = 1;
const RESIDENTIAL = 1;
const COMMERCIAL = 2;

const MIN_NIGHT: DemandAdjustment = {
  id: "min-night",
  version: "min-night-v1",
  label: "Min night",
  defaultFactor: 0.5,
};

describe("useCustomerPointComparison", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  it("never differs outside a scenario", () => {
    const store = setBranchesState({
      main: { model: aModel([{ baseDemand: 10 }]) },
    });

    const comparison = renderComparison(store);

    expect(comparison.getDemandComparison(12)).toEqual({ hasChanged: false });
    expect(comparison.getDemandsComparison([])).toEqual({ hasChanged: false });
  });

  it("differs from Main's average when the scenario changes a demand", () => {
    const store = setBranchesState({
      main: { model: aModel([{ baseDemand: 10, patternId: RESIDENTIAL }]) },
      scenario: { model: aModel([{ baseDemand: 12, patternId: RESIDENTIAL }]) },
    });

    const comparison = renderComparison(store);

    expect(comparison.getDemandComparison(12)).toEqual({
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

    expect(comparison.getDemandComparison(5)).toEqual({
      hasChanged: false,
      baseValue: 5,
    });
  });

  it("differs when a row changes pattern though the average is the same", () => {
    const store = setBranchesState({
      main: { model: aModel([{ baseDemand: 10, patternId: RESIDENTIAL }]) },
      scenario: { model: aModel([{ baseDemand: 10, patternId: COMMERCIAL }]) },
    });

    const comparison = renderComparison(store);

    expect(comparison.getDemandComparison(10).hasChanged).toBe(false);
    expect(
      comparison.getDemandsComparison([
        { baseDemand: 10, patternId: COMMERCIAL },
      ]),
    ).toEqual({
      hasChanged: true,
      baseValue: [{ baseDemand: 10, patternId: RESIDENTIAL }],
    });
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

    expect(comparison.getDemandsComparison(resolvedDemands)).toEqual({
      hasChanged: false,
      baseValue: resolvedDemands,
    });
  });

  it("has nothing to compare for a customer point new in the scenario", () => {
    const store = setBranchesState({
      main: { model: aModelWithout() },
      scenario: { model: aModel([{ baseDemand: 12 }]) },
    });

    const comparison = renderComparison(store);

    expect(comparison.isNew).toBe(true);
    expect(comparison.getDemandComparison(12)).toEqual({ hasChanged: false });
    expect(comparison.getDemandsComparison([])).toEqual({ hasChanged: false });
  });
});

const aModel = (demands: Demand[]): HydraulicModel =>
  HydraulicModelBuilder.with()
    .aDemandPattern(RESIDENTIAL, "RESIDENTIAL", [1])
    .aDemandPattern(COMMERCIAL, "COMMERCIAL", [1])
    .aCustomerPoint(CP1, { label: "CP1" })
    .aCustomerPointDemand(CP1, demands)
    .build();

const aModelWithout = (): HydraulicModel =>
  HydraulicModelBuilder.with()
    .aDemandPattern(RESIDENTIAL, "RESIDENTIAL", [1])
    .build();

const renderComparison = (store: Store) =>
  renderHook(() => useCustomerPointComparison(CP1), {
    wrapper: ({ children }) => (
      <JotaiProvider store={store}>{children}</JotaiProvider>
    ),
  }).result.current;
