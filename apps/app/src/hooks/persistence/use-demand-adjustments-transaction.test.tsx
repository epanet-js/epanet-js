import { renderHook, act } from "@testing-library/react";
import { Provider as JotaiProvider } from "jotai";
import type {
  DemandAdjustment,
  DemandAdjustments,
} from "@epanet-js/hydraulic-model";
import { initializeWorktree, type Branch } from "@epanet-js/worktree";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import { setInitialState } from "src/__helpers__/state";
import { useInProcessDb } from "src/lib/db/__test-helpers__/in-process-db";
import { importProject } from "src/lib/db/commands/import-project";
import { buildDemandAdjustments } from "@epanet-js/ejsdb-mappers";
import { api } from "@epanet-js/ejsdb/worker-api";
import { exportDb } from "src/lib/db/commands/export-db";
import { openProject } from "src/lib/db/commands/open-project";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { writeQueue } from "src/lib/persistence/write-queue";
import { demandAdjustmentsDerivedAtom } from "src/state/derived-branch-state";
import { dialogAtom } from "src/state/dialog";
import { projectDataVersionAtom } from "src/state/project-revision";
import { worktreeAtom } from "src/state/scenarios";
import type { Store } from "src/state";
import { useDemandAdjustmentsTransaction } from "./use-demand-adjustments-transaction";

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
});
