import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import {
  MAIN_ID,
  SCENARIO_ID,
  setBranchesState,
} from "src/__helpers__/branches";
import { branchStateAtom } from "src/state/branch-state";
import { simulationStepAtom } from "src/state/simulation";
import type { SimulationFinished } from "src/state/simulation";
import { emptySimulationRuns } from "src/state/simulation-runs";
import {
  commitSimulationResultAtom,
  showStoredSimulationAtom,
} from "./simulation-step";

const aRunWithSteps = (timestepCount: number): SimulationFinished => ({
  status: "success",
  report: "",
  modelVersion: "model",
  settingsVersion: "settings",
  epsResultsReader: { timestepCount } as SimulationFinished["epsResultsReader"],
});

const aScenarioStore = () => {
  const model = HydraulicModelBuilder.with().aJunction(1).build();
  return setBranchesState({ main: { model }, scenario: { model } });
};

describe("showStoredSimulationAtom", () => {
  it("keeps the timestep within the shown run's length", () => {
    const store = aScenarioStore();
    store.set(simulationStepAtom, 12);

    store.set(showStoredSimulationAtom, aRunWithSteps(5));

    expect(store.get(simulationStepAtom)).toEqual(4);
  });

  it("clears the timestep when the shown run has none", () => {
    const store = aScenarioStore();
    store.set(simulationStepAtom, 3);

    store.set(showStoredSimulationAtom, aRunWithSteps(0));

    expect(store.get(simulationStepAtom)).toBeNull();
  });
});

describe("commitSimulationResultAtom", () => {
  it("starts the active branch's new results at the first timestep", () => {
    const store = aScenarioStore();
    store.set(simulationStepAtom, 7);

    store.set(commitSimulationResultAtom, {
      branchId: SCENARIO_ID,
      simulation: aRunWithSteps(24),
      simulationRuns: emptySimulationRuns(),
    });

    expect(store.get(simulationStepAtom)).toEqual(0);
  });

  it("leaves the timestep alone when the results belong to another branch", () => {
    const store = aScenarioStore();
    store.set(simulationStepAtom, 7);
    const results = aRunWithSteps(24);

    store.set(commitSimulationResultAtom, {
      branchId: MAIN_ID,
      simulation: results,
      simulationRuns: emptySimulationRuns(),
    });

    expect(store.get(simulationStepAtom)).toEqual(7);
    expect(store.get(branchStateAtom).get(MAIN_ID)!.simulation).toBe(results);
  });
});
