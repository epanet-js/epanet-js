import { act, renderHook } from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import { BASE_DEMAND_ADJUSTMENT_ID } from "@epanet-js/hydraulic-model";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import {
  MAIN_ID,
  SCENARIO_ID,
  setBranchesState,
} from "src/__helpers__/branches";
import { deletedRunIds } from "src/__helpers__/run-recording-storage";
import { branchStateAtom } from "src/state/branch-state";
import type { SimulationFinished } from "src/state/simulation";
import type { StoredSimulationRun } from "src/state/simulation-runs";
import { useDeleteBranch } from "./use-delete-branch";

vi.mock("src/infra/storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("src/infra/storage")>();
  const { runRecordingStorage } = await import(
    "src/__helpers__/run-recording-storage"
  );
  return {
    ...original,
    OPFSStorage: runRecordingStorage(original.InMemoryStorage),
  };
});

const aStoredRun = (runId: string): StoredSimulationRun => ({
  status: "success",
  report: "",
  modelVersion: "model",
  settingsVersion: "settings",
  runLocation: { appId: "app", scenarioKey: MAIN_ID, runId },
});

const showing = (run: StoredSimulationRun): SimulationFinished => ({
  ...run,
  epsResultsReader: {} as SimulationFinished["epsResultsReader"],
});

describe("useDeleteBranch", () => {
  afterEach(() => {
    deletedRunIds.length = 0;
  });

  it("deletes the scenario's own runs and keeps the ones main still uses", () => {
    const mainRun = aStoredRun("main-run");
    const scenarioRun = aStoredRun("scenario-run");
    const model = HydraulicModelBuilder.with().aJunction(1).build();
    const store = setBranchesState({ main: { model }, scenario: { model } });
    const branchStates = new Map(store.get(branchStateAtom));
    branchStates.set(MAIN_ID, {
      ...branchStates.get(MAIN_ID)!,
      simulation: showing(mainRun),
      simulationRuns: new Map([[BASE_DEMAND_ADJUSTMENT_ID, mainRun]]),
    });
    branchStates.set(SCENARIO_ID, {
      ...branchStates.get(SCENARIO_ID)!,
      simulation: showing(scenarioRun),
      simulationRuns: new Map([
        [BASE_DEMAND_ADJUSTMENT_ID, scenarioRun],
        ["max-day", mainRun],
      ]),
    });
    store.set(branchStateAtom, branchStates);
    const { result } = renderHook(() => useDeleteBranch(), {
      wrapper: ({ children }) => (
        <JotaiProvider store={store}>{children}</JotaiProvider>
      ),
    });

    act(() => {
      result.current.deleteBranch(SCENARIO_ID, MAIN_ID);
    });

    expect(store.get(branchStateAtom).has(SCENARIO_ID)).toBe(false);
    expect(deletedRunIds).toEqual(["scenario-run"]);
  });
});
