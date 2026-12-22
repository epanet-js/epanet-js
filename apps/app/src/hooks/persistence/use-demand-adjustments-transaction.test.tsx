import { renderHook, act, waitFor } from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import type {
  DemandAdjustment,
  DemandAdjustments,
} from "@epanet-js/hydraulic-model";
import { initializeWorktree, type Branch } from "@epanet-js/worktree";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import { setInitialState } from "src/__helpers__/state";
import { deletedRunIds } from "src/__helpers__/run-recording-storage";
import { SCENARIO_ID, setBranchesState } from "src/__helpers__/branches";
import { useInProcessDb } from "src/lib/db/__test-helpers__/in-process-db";
import { importProject } from "src/lib/db/commands/import-project";
import { buildDemandAdjustments } from "@epanet-js/ejsdb-mappers";
import { api } from "@epanet-js/ejsdb/worker-api";
import { exportDb } from "src/lib/db/commands/export-db";
import { openProject } from "src/lib/db/commands/open-project";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { writeQueue } from "src/lib/persistence/write-queue";
import {
  demandAdjustmentsDerivedAtom,
  simulationDerivedAtom,
  simulationRunsDerivedAtom,
  stagingModelDerivedAtom,
} from "src/state/derived-branch-state";
import type { SimulationFinished } from "src/state/simulation";
import type { StoredSimulationRun } from "src/state/simulation-runs";
import { EPSResultsReader } from "src/simulation";
import { dialogAtom } from "src/state/dialog";
import { projectDataVersionAtom } from "src/state/project-revision";
import { worktreeAtom } from "src/state/scenarios";
import type { Store } from "src/state";
import { useDemandAdjustmentsTransaction } from "./use-demand-adjustments-transaction";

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

const MAX_DAY: DemandAdjustment = {
  id: "max-day",
  version: "max-day-v1",
  label: "Max day",
  defaultFactor: 1.5,
};

const withMaxDay: DemandAdjustments = {
  adjustments: [MAX_DAY],
  activeId: MAX_DAY.id,
};

const aProject = () =>
  importProject({
    newDb: true,
    hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
    projectSettings: defaultProjectSettings,
    simulationSettings: defaultSimulationSettings,
  });

const transactWith = async (store: Store, next: DemandAdjustments) => {
  const { result } = renderHook(() => useDemandAdjustmentsTransaction(), {
    wrapper: ({ children }) => (
      <JotaiProvider store={store}>{children}</JotaiProvider>
    ),
  });
  let applied = false;
  await act(async () => {
    applied = result.current.transact(next);
    await writeQueue.whenIdle();
  });
  return applied;
};

const stored = async () => ({
  definitions: buildDemandAdjustments(await api.getDemandAdjustments()),
  activeId: await api.getActiveDemandAdjustmentId(),
});

const nothingStored = { definitions: undefined, activeId: null };

describe("useDemandAdjustmentsTransaction", () => {
  useInProcessDb();

  it("stores Main's demand adjustments in the project", async () => {
    await aProject();
    const store = setInitialState({});

    const applied = await transactWith(store, withMaxDay);

    expect(applied).toBe(true);
    expect(store.get(demandAdjustmentsDerivedAtom)).toEqual(withMaxDay);
    expect(await stored()).toEqual({
      definitions: [MAX_DAY],
      activeId: MAX_DAY.id,
    });
  });

  it("keeps them in a saved file", async () => {
    await aProject();
    await transactWith(setInitialState({}), withMaxDay);

    const blob = await exportDb();
    await openProject(new File([blob], "saved.epnt"));

    expect(await stored()).toEqual({
      definitions: [MAX_DAY],
      activeId: MAX_DAY.id,
    });
  });

  it("stores a switch to another adjustment", async () => {
    await aProject();
    const store = setInitialState({});
    await transactWith(store, withMaxDay);

    await transactWith(store, { ...withMaxDay, activeId: "base" });

    expect(await stored()).toEqual({
      definitions: [MAX_DAY],
      activeId: "base",
    });
  });

  it("does not store the active adjustment when only the definitions change", async () => {
    await aProject();
    const store = setInitialState({});

    await transactWith(store, { adjustments: [MAX_DAY], activeId: "base" });

    expect(await stored()).toEqual({ definitions: [MAX_DAY], activeId: null });
  });

  it("marks the project as having changes to save", async () => {
    await aProject();
    const store = setInitialState({});
    const versionBefore = store.get(projectDataVersionAtom);

    await transactWith(store, withMaxDay);

    expect(store.get(projectDataVersionAtom)).not.toEqual(versionBefore);
  });

  it("rejects invalid adjustments without applying or storing them", async () => {
    await aProject();
    const store = setInitialState({});
    const before = store.get(demandAdjustmentsDerivedAtom);

    const applied = await transactWith(store, {
      adjustments: [{ ...MAX_DAY, defaultFactor: NaN }],
      activeId: MAX_DAY.id,
    });

    expect(applied).toBe(false);
    expect(store.get(dialogAtom)).toEqual({ type: "changeNotApplied" });
    expect(store.get(demandAdjustmentsDerivedAtom)).toEqual(before);
    expect(await stored()).toEqual(nothingStored);
  });

  it("leaves Main's stored adjustments alone while a scenario is active", async () => {
    await aProject();
    const store = setInitialState({});
    const worktree = initializeWorktree();
    const scenario: Branch = {
      id: "scenario-1",
      name: "Scenario #1",
      parentId: worktree.mainId,
      status: "open",
    };
    store.set(worktreeAtom, {
      ...worktree,
      activeBranchId: scenario.id,
      branches: new Map(worktree.branches).set(scenario.id, scenario),
      scenarios: [scenario.id],
      highestScenarioNumber: 1,
    });

    await transactWith(store, withMaxDay);

    expect(await stored()).toEqual(nothingStored);
  });

  describe("stored simulation runs", () => {
    const MIN_NIGHT: DemandAdjustment = {
      id: "min-night",
      version: "min-night-v1",
      label: "Min night",
      defaultFactor: 0.5,
    };
    const bothAdjustments = (activeId: string): DemandAdjustments => ({
      adjustments: [MAX_DAY, MIN_NIGHT],
      activeId,
    });

    const aStoredRun = (runId: string): StoredSimulationRun => ({
      status: "success",
      report: "",
      modelVersion: "model",
      settingsVersion: "settings",
      runLocation: { appId: "app", scenarioKey: "main", runId },
    });
    const shown = (run: StoredSimulationRun): SimulationFinished => ({
      ...run,
      epsResultsReader: {} as SimulationFinished["epsResultsReader"],
    });
    const shownRunId = (store: Store) =>
      (store.get(simulationDerivedAtom) as SimulationFinished).runLocation
        ?.runId;

    const aStoreShowing = (
      displayed: StoredSimulationRun,
      runs: [string, StoredSimulationRun][],
    ) => {
      const store = setInitialState({});
      store.set(demandAdjustmentsDerivedAtom, bothAdjustments(MAX_DAY.id));
      store.set(simulationRunsDerivedAtom, new Map(runs));
      store.set(simulationDerivedAtom, shown(displayed));
      return store;
    };

    beforeEach(() => {
      vi.spyOn(EPSResultsReader.prototype, "initialize").mockResolvedValue();
      vi.spyOn(
        EPSResultsReader.prototype,
        "timestepCount",
        "get",
      ).mockReturnValue(1);
      vi.spyOn(
        EPSResultsReader.prototype,
        "qualityType",
        "get",
      ).mockReturnValue("none");
    });
    afterEach(() => {
      vi.restoreAllMocks();
      deletedRunIds.length = 0;
    });

    it("shows the stored run of the adjustment switched to", async () => {
      await aProject();
      const maxDayRun = aStoredRun("max-day-run");
      const minNightRun = aStoredRun("min-night-run");
      const store = aStoreShowing(maxDayRun, [
        [MAX_DAY.id, maxDayRun],
        [MIN_NIGHT.id, minNightRun],
      ]);

      await transactWith(store, bothAdjustments(MIN_NIGHT.id));

      await waitFor(() => expect(shownRunId(store)).toEqual("min-night-run"));
      expect(deletedRunIds).toEqual([]);
    });

    it("does not show a stored run the user switched away from while it opened", async () => {
      await aProject();
      let finishOpening = () => {};
      vi.spyOn(EPSResultsReader.prototype, "initialize").mockReturnValueOnce(
        new Promise<void>((resolve) => {
          finishOpening = resolve;
        }),
      );
      const maxDayRun = aStoredRun("max-day-run");
      const minNightRun = aStoredRun("min-night-run");
      const store = aStoreShowing(maxDayRun, [
        [MAX_DAY.id, maxDayRun],
        [MIN_NIGHT.id, minNightRun],
      ]);

      await transactWith(store, bothAdjustments(MIN_NIGHT.id));
      expect(shownRunId(store)).toEqual("max-day-run");
      await transactWith(store, bothAdjustments(MAX_DAY.id));
      await act(async () => {
        finishOpening();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(shownRunId(store)).toEqual("max-day-run");
    });

    it("keeps the current results when the stored run cannot be read", async () => {
      await aProject();
      vi.spyOn(
        EPSResultsReader.prototype,
        "timestepCount",
        "get",
      ).mockReturnValue(0);
      const maxDayRun = aStoredRun("max-day-run");
      const minNightRun = aStoredRun("min-night-run");
      const store = aStoreShowing(maxDayRun, [
        [MAX_DAY.id, maxDayRun],
        [MIN_NIGHT.id, minNightRun],
      ]);

      await transactWith(store, bothAdjustments(MIN_NIGHT.id));
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

      expect(shownRunId(store)).toEqual("max-day-run");
      expect(deletedRunIds).toEqual([]);
    });

    describe("on a scenario showing its own run", () => {
      const aScenarioShowingItsOwnRun = (inherited: StoredSimulationRun) => {
        const model = HydraulicModelBuilder.with().aJunction(1).build();
        const store = setBranchesState({
          main: { model },
          scenario: { model },
        });
        const ownRun: StoredSimulationRun = {
          ...aStoredRun("own-run"),
          runLocation: {
            appId: "app",
            scenarioKey: SCENARIO_ID,
            runId: "own-run",
          },
        };
        store.set(demandAdjustmentsDerivedAtom, bothAdjustments(MAX_DAY.id));
        store.set(
          simulationRunsDerivedAtom,
          new Map([
            [MAX_DAY.id, ownRun],
            [MIN_NIGHT.id, inherited],
          ]),
        );
        store.set(simulationDerivedAtom, shown(ownRun));
        return store;
      };

      it("keeps its results instead of an inherited run that no longer matches it", async () => {
        await aProject();
        const store = aScenarioShowingItsOwnRun(aStoredRun("main-run"));

        await transactWith(store, bothAdjustments(MIN_NIGHT.id));
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

        expect(shownRunId(store)).toEqual("own-run");
      });

      it("shows an inherited run that still matches it", async () => {
        await aProject();
        const model = HydraulicModelBuilder.with().aJunction(1).build();
        const inherited: StoredSimulationRun = {
          ...aStoredRun("main-run"),
          modelVersion: model.version,
          settingsVersion: defaultSimulationSettings.version,
          demandAdjustmentVersion: MIN_NIGHT.version,
        };
        const store = aScenarioShowingItsOwnRun(inherited);
        store.set(stagingModelDerivedAtom, model);

        await transactWith(store, bothAdjustments(MIN_NIGHT.id));

        await waitFor(() => expect(shownRunId(store)).toEqual("main-run"));
      });
    });

    it("keeps showing the previous results when the adjustment has no stored run", async () => {
      await aProject();
      const maxDayRun = aStoredRun("max-day-run");
      const store = aStoreShowing(maxDayRun, [[MAX_DAY.id, maxDayRun]]);

      await transactWith(store, bothAdjustments(MIN_NIGHT.id));

      expect(shownRunId(store)).toEqual("max-day-run");
    });

    it("deletes the stored run of a deleted adjustment", async () => {
      await aProject();
      const maxDayRun = aStoredRun("max-day-run");
      const minNightRun = aStoredRun("min-night-run");
      const store = aStoreShowing(maxDayRun, [
        [MAX_DAY.id, maxDayRun],
        [MIN_NIGHT.id, minNightRun],
      ]);

      await transactWith(store, withMaxDay);

      expect([...store.get(simulationRunsDerivedAtom).keys()]).toEqual([
        MAX_DAY.id,
      ]);
      expect(deletedRunIds).toEqual(["min-night-run"]);
    });
  });
});
