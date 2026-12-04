import { act, renderHook } from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import { beforeEach, describe, expect, it } from "vitest";
import {
  BASE_DEMAND_ADJUSTMENT_ID,
  type DemandAdjustment,
  buildUpdatedDemandAdjustments,
  withDefaultFactor,
} from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import type { Store } from "src/state";
import {
  demandAdjustmentsDerivedAtom,
  simulationDerivedAtom,
  simulationSettingsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import { stubFeatureOff, stubFeatureOn } from "src/__helpers__/feature-flags";
import { setBranchesState } from "src/__helpers__/branches";
import { useIsSimulationOutdated } from "./use-is-simulation-outdated";

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
};

const MIN_NIGHT: DemandAdjustment = {
  id: "min-night",
  version: "min-night-v1",
  label: "Min night",
  defaultFactor: 0.4,
};

describe("useIsSimulationOutdated", () => {
  beforeEach(() => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
  });

  it("is not outdated right after a run under the active adjustment", () => {
    const store = storeAfterRunWith(MAX_DAY.id);

    expect(renderOutdated(store).current).toBe(false);
  });

  it("is outdated after switching to another adjustment", () => {
    const store = storeAfterRunWith(MAX_DAY.id);
    const result = renderOutdated(store);

    switchTo(store, MIN_NIGHT.id);

    expect(result.current).toBe(true);
  });

  it("is current again after switching back to the simulated adjustment", () => {
    const store = storeAfterRunWith(MAX_DAY.id);
    const result = renderOutdated(store);

    switchTo(store, MIN_NIGHT.id);
    switchTo(store, MAX_DAY.id);

    expect(result.current).toBe(false);
  });

  it("is outdated after switching to Base", () => {
    const store = storeAfterRunWith(MAX_DAY.id);
    const result = renderOutdated(store);

    switchTo(store, BASE_DEMAND_ADJUSTMENT_ID);

    expect(result.current).toBe(true);
  });

  it("stays current when an adjustment that is not active changes", () => {
    const store = storeAfterRunWith(MAX_DAY.id);
    const result = renderOutdated(store);

    save(store, [MAX_DAY, withDefaultFactor(MIN_NIGHT, 0.2)]);

    expect(result.current).toBe(false);
  });

  it("is outdated when the active adjustment's factors change", () => {
    const store = storeAfterRunWith(MAX_DAY.id);
    const result = renderOutdated(store);

    save(store, [withDefaultFactor(MAX_DAY, 2), MIN_NIGHT]);

    expect(result.current).toBe(true);
  });

  it("ignores the adjustments when demand scaling is off", () => {
    stubFeatureOff("FLAG_DEMAND_SCALING");
    const store = storeAfterRunWith(BASE_DEMAND_ADJUSTMENT_ID, undefined);
    const result = renderOutdated(store);

    switchTo(store, MIN_NIGHT.id);

    expect(result.current).toBe(false);
  });
});

const storeAfterRunWith = (
  activeId: string,
  recordedVersion: string | undefined = [MAX_DAY, MIN_NIGHT].find(
    (adjustment) => adjustment.id === activeId,
  )?.version,
): Store => {
  const store = setBranchesState({
    main: {
      model: HydraulicModelBuilder.with().build(),
      demandAdjustments: { adjustments: [MAX_DAY, MIN_NIGHT], activeId },
    },
  });
  store.set(simulationDerivedAtom, {
    status: "success",
    report: "",
    modelVersion: store.get(stagingModelDerivedAtom).version,
    settingsVersion: store.get(simulationSettingsDerivedAtom).version,
    demandAdjustmentVersion: recordedVersion,
  });
  return store;
};

const renderOutdated = (store: Store) =>
  renderHook(() => useIsSimulationOutdated(), {
    wrapper: ({ children }) => (
      <JotaiProvider store={store}>{children}</JotaiProvider>
    ),
  }).result;

const switchTo = (store: Store, activeId: string) =>
  act(() => {
    store.set(demandAdjustmentsDerivedAtom, {
      ...store.get(demandAdjustmentsDerivedAtom),
      activeId,
    });
  });

const save = (store: Store, adjustments: DemandAdjustment[]) =>
  act(() => {
    store.set(
      demandAdjustmentsDerivedAtom,
      buildUpdatedDemandAdjustments(
        store.get(demandAdjustmentsDerivedAtom),
        adjustments,
      ),
    );
  });
