import { act, renderHook } from "@testing-library/react";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import {
  MAIN_ID,
  SCENARIO_ID,
  setBranchesState,
} from "src/__helpers__/branches";
import {
  clearedAppIds,
  deletedRunIds,
} from "src/__helpers__/run-recording-storage";
import { branchStateAtom } from "src/state/branch-state";
import type { SimulationFinished } from "src/state/simulation";
import type { StoredSimulationRun } from "src/state/simulation-runs";
import type { Store } from "src/state";
import { CommandContainer } from "./__helpers__/command-container";
import {
  measureFreeableSimulationSpace,
  useFreeSimulationSpace,
} from "./free-simulation-space";

const tabFolders = vi.hoisted(() => [] as string[]);
const otherOpenTabs = vi.hoisted(() => [] as string[]);
const folderBytes = vi.hoisted(() => new Map<string, number>());

vi.mock("src/infra/storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("src/infra/storage")>();
  const { runRecordingStorage } = await import(
    "src/__helpers__/run-recording-storage"
  );
  return {
    ...original,
    OPFSStorage: runRecordingStorage(original.InMemoryStorage),
    initStorage: () => Promise.resolve(),
    listSimulationAppIds: () => Promise.resolve([...tabFolders]),
    measureSimulationBytes: (...path: string[]) =>
      Promise.resolve(folderBytes.get(`results/${path.join("/")}`) ?? 0),
  };
});

vi.mock("@epanet-js/ejsdb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@epanet-js/ejsdb")>()),
  measureDbPoolBytes: (appId: string) =>
    Promise.resolve(folderBytes.get(`model/${appId}`) ?? 0),
}));

vi.mock("src/infra/session-lock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("src/infra/session-lock")>()),
  canDetectLiveSessions: () => Promise.resolve(false),
  otherLiveSessionIds: () => Promise.resolve([...otherOpenTabs]),
}));

vi.mock("src/infra/app-instance", () => ({
  getAppId: () => "this-tab",
  resetAppId: () => "this-tab",
}));

const aStoredRun = (
  runId: string,
  { appId = "this-tab", scenarioKey = MAIN_ID } = {},
): StoredSimulationRun => ({
  status: "success",
  report: "",
  modelVersion: "model",
  settingsVersion: "settings",
  runLocation: { appId, scenarioKey, runId },
});

const showing = (run: StoredSimulationRun): SimulationFinished => ({
  ...run,
  epsResultsReader: {} as SimulationFinished["epsResultsReader"],
});

const aProjectWith = (
  main: { shown: StoredSimulationRun; stored: [string, StoredSimulationRun][] },
  scenario: {
    shown: StoredSimulationRun;
    stored: [string, StoredSimulationRun][];
  },
) => {
  const model = HydraulicModelBuilder.with().aJunction(1).build();
  const store = setBranchesState({ main: { model }, scenario: { model } });
  const branchStates = new Map(store.get(branchStateAtom));
  for (const [id, { shown, stored }] of [
    [MAIN_ID, main],
    [SCENARIO_ID, scenario],
  ] as const) {
    branchStates.set(id, {
      ...branchStates.get(id)!,
      simulation: showing(shown),
      simulationRuns: new Map(stored),
    });
  }
  store.set(branchStateAtom, branchStates);
  return store;
};

const free = async (
  store: Store,
  choice: { savedRuns: boolean; otherTabs: boolean },
) => {
  const { result } = renderHook(() => useFreeSimulationSpace(), {
    wrapper: ({ children }) => (
      <CommandContainer store={store}>{children}</CommandContainer>
    ),
  });
  await act(() => result.current(choice));
};

describe("useFreeSimulationSpace", () => {
  afterEach(() => {
    deletedRunIds.length = 0;
    clearedAppIds.length = 0;
    tabFolders.length = 0;
    otherOpenTabs.length = 0;
    folderBytes.clear();
  });

  it("deletes this tab's saved runs that no branch shows, from every branch", async () => {
    const mainBase = aStoredRun("main-base");
    const mainMaxDay = aStoredRun("main-max-day");
    const scenarioBase = aStoredRun("scenario-base", {
      scenarioKey: SCENARIO_ID,
    });
    const store = aProjectWith(
      {
        shown: mainBase,
        stored: [
          ["base", mainBase],
          ["max-day", mainMaxDay],
        ],
      },
      {
        shown: scenarioBase,
        stored: [
          ["base", scenarioBase],
          ["max-day", mainMaxDay],
        ],
      },
    );

    await free(store, { savedRuns: true, otherTabs: false });

    expect(deletedRunIds).toEqual(["main-max-day"]);
    for (const state of store.get(branchStateAtom).values()) {
      expect([...state.simulationRuns.keys()]).toEqual(["base"]);
    }
    expect(clearedAppIds).toEqual([]);
  });

  it("clears other tabs' results but never a folder this tab still uses", async () => {
    tabFolders.push("this-tab", "this-tab-before-rebuild", "other-tab");
    const beforeRebuild = aStoredRun("main-base", {
      appId: "this-tab-before-rebuild",
    });
    const store = aProjectWith(
      { shown: beforeRebuild, stored: [["base", beforeRebuild]] },
      { shown: beforeRebuild, stored: [["base", beforeRebuild]] },
    );

    await free(store, { savedRuns: false, otherTabs: true });

    expect(clearedAppIds).toEqual(["other-tab"]);
    expect(deletedRunIds).toEqual([]);
  });

  it("counts the results and models of other open tabs as freed by closing them", async () => {
    const mainBase = aStoredRun("main-base");
    const store = aProjectWith(
      { shown: mainBase, stored: [["base", mainBase]] },
      { shown: mainBase, stored: [["base", mainBase]] },
    );
    otherOpenTabs.push("other-open-tab");
    folderBytes.set("results/this-tab", 1000);
    folderBytes.set("model/this-tab", 1000);
    folderBytes.set("results/other-open-tab", 50);
    folderBytes.set("model/other-open-tab", 20);

    const { closingOtherTabsBytes } = await measureFreeableSimulationSpace(
      store.get,
    );

    expect(closingOtherTabsBytes).toEqual(70);
  });
});
