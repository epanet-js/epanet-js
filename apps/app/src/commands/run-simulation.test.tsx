import { screen, render, waitFor } from "@testing-library/react";
import { CommandContainer } from "./__helpers__/command-container";
import {
  SimulationFinished,
  isScriptSimulatingAtom,
} from "src/state/simulation";
import {
  demandAdjustmentsDerivedAtom,
  simulationDerivedAtom,
  simulationRunsDerivedAtom,
} from "src/state/derived-branch-state";
import type { DemandAdjustment } from "@epanet-js/hydraulic-model";
import { Store } from "src/state";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { setInitialState } from "src/__helpers__/state";
import { deletedRunIds } from "src/__helpers__/run-recording-storage";
import {
  MAIN_ID,
  SCENARIO_ID,
  setBranchesState,
} from "src/__helpers__/branches";
import { branchStateAtom } from "src/state/branch-state";
import { runLocationOf, storedRunOf } from "src/state/simulation-runs";
import { worktreeAtom } from "src/state/scenarios";
import { BASE_DEMAND_ADJUSTMENT_ID } from "@epanet-js/hydraulic-model";
import { dialogAtom } from "src/state/dialog";
import { splitsAtom } from "src/state/layout";
import { selectedReviewCheckAtom } from "src/state/network-review";
import { CheckType } from "src/lib/network-review";
import userEvent from "@testing-library/user-event";
import { useRunSimulation } from "./run-simulation";
import { lib } from "src/lib/worker";
import { Mock } from "vitest";
import { runSimulation as workerRunSimulation } from "src/simulation/epanet/worker";
import { patchEpanetLoader } from "src/__helpers__/epanet-loader";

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

vi.mock("src/lib/worker", () => ({
  lib: {
    runSimulation: vi.fn(),
  },
}));

let canValidateModelAttributes = false;
vi.mock("src/hooks/use-permissions", () => ({
  usePermissions: () => ({ canValidateModelAttributes }),
}));

type BlockingChecks = typeof import("src/lib/network-review").runBlockingChecks;
let blockingChecksOverride: BlockingChecks | null = null;
vi.mock("src/lib/network-review", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("src/lib/network-review")>();
  return {
    ...actual,
    runBlockingChecks: ((...args) =>
      (blockingChecksOverride ?? actual.runBlockingChecks)(
        ...args,
      )) as BlockingChecks,
  };
});

describe("Run simulation", () => {
  beforeAll(() => patchEpanetLoader());

  beforeEach(() => {
    wireWebWorker();
    canValidateModelAttributes = false;
  });
  afterEach(() => {
    vi.clearAllMocks();
    blockingChecksOverride = null;
    deletedRunIds.length = 0;
  });

  it("persists state the simulation when passes", async () => {
    const IDS = { r1: 1, j1: 2, p1: 3 } as const;
    const hydraulicModel = HydraulicModelBuilder.with()
      .aReservoir(IDS.r1, { head: 100 })
      .aJunction(IDS.j1, { elevation: 0 })
      .aJunctionDemand(IDS.j1, [{ baseDemand: 1 }])
      .aPipe(IDS.p1, {
        startNodeId: IDS.r1,
        endNodeId: IDS.j1,
        length: 100,
        diameter: 100,
        roughness: 100,
      })
      .build();
    const store = setInitialState({ hydraulicModel });
    renderComponent({ store });

    await triggerRun();

    await waitFor(() => {
      const simulation = store.get(simulationDerivedAtom) as SimulationFinished;
      expect(simulation.status).toEqual("success");
      expect(simulation.report).not.toContain(/error/i);
      expect(
        "epsResultsReader" in simulation && simulation.epsResultsReader,
      ).toBeTruthy();
    });
  });

  it("persists the state when the simulation fails", async () => {
    passesEveryCheck();
    const hydraulicModel = aNonSimulableModel();
    const store = setInitialState({ hydraulicModel });
    renderComponent({ store });

    await triggerRun();

    await waitFor(() => {
      const simulation = store.get(simulationDerivedAtom) as SimulationFinished;
      expect(simulation.status).toEqual("failure");
      expect(simulation.report).toContain("not enough");
      expect(simulation.modelVersion).toEqual(hydraulicModel.version);
    });
  });

  it("can show the report after a failure", async () => {
    passesEveryCheck();
    const hydraulicModel = aNonSimulableModel();
    const store = setInitialState({ hydraulicModel });
    renderComponent({ store });

    await triggerRun();

    await waitFor(() => {
      expect(screen.getByText(/with error/i)).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /view report/i }));

    await waitFor(() => {
      expect(screen.getByText(/not enough/)).toBeInTheDocument();
    });
  });

  it("shows the out of memory dialog when the simulation runs out of memory", async () => {
    (lib.runSimulation as unknown as Mock).mockResolvedValue({
      status: "failure",
      report: "",
      metadata: new ArrayBuffer(0),
      jsError: "memory access out of bounds",
      errorKind: "oom",
      simulationStats: { nodeCount: 1, linkCount: 0, stepCount: 1 },
    });

    const store = setInitialState({ hydraulicModel: aSimulableModel() });
    renderComponent({ store });

    await triggerRun();

    await waitFor(() => {
      expect(store.get(dialogAtom)).toMatchObject({
        type: "simulationOutOfMemory",
      });
    });
    expect(store.get(dialogAtom)).not.toMatchObject({
      type: "simulationSummary",
    });
  });

  it("can show the report with warnings", async () => {
    const hydraulicModel = aSimulableModelWithWarnings();
    const store = setInitialState({ hydraulicModel });
    renderComponent({ store });

    await triggerRun();

    await waitFor(() => {
      expect(screen.getByText(/simulation with warnings/i)).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /view report/i }));

    await waitFor(() => {
      expect(screen.getByText(/negative pressures/i)).toBeInTheDocument();
    });
  });

  it("can show the report after a success", async () => {
    const hydraulicModel = aSimulableModel();
    const store = setInitialState({ hydraulicModel });
    renderComponent({ store });

    await triggerRun();

    await waitFor(() => {
      expect(screen.getByText(/success/i)).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /view report/i }));

    await waitFor(() => {
      expect(screen.getByText(/Page 1/)).toBeInTheDocument();
    });
  });

  it("can skip close with keyboard after success", async () => {
    const hydraulicModel = aSimulableModel();
    const store = setInitialState({ hydraulicModel });
    renderComponent({ store });

    await triggerRun();

    await waitFor(() => {
      expect(screen.getByText(/success/i)).toBeInTheDocument();
    });

    await userEvent.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.queryByText(/success/i)).not.toBeInTheDocument();
    });
  });

  it("by default opens report on enter when failure", async () => {
    passesEveryCheck();
    const hydraulicModel = aNonSimulableModel();
    const store = setInitialState({ hydraulicModel });
    renderComponent({ store });

    await triggerRun();

    await waitFor(() => {
      expect(screen.getByText(/with error/i)).toBeInTheDocument();
    });

    await userEvent.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.getByText(/not enough/i)).toBeInTheDocument();
    });
  });

  describe("controls on inactive assets", () => {
    const aModelWithControlOnInactiveAsset = () => {
      const IDS = { r1: 1, j1: 2, p1: 3, n1: 4, n2: 5, pu1: 6 } as const;
      return HydraulicModelBuilder.with()
        .aReservoir(IDS.r1, { head: 100 })
        .aJunction(IDS.j1, { elevation: 0 })
        .aJunctionDemand(IDS.j1, [{ baseDemand: 1 }])
        .aPipe(IDS.p1, {
          startNodeId: IDS.r1,
          endNodeId: IDS.j1,
          length: 100,
          diameter: 100,
          roughness: 100,
        })
        .aJunction(IDS.n1, { elevation: 0 })
        .aJunction(IDS.n2, { elevation: 0 })
        .aPump(IDS.pu1, {
          startNodeId: IDS.n1,
          endNodeId: IDS.n2,
          definitionType: "power",
          power: 10,
          isActive: false,
        })
        .aSimpleControl({
          template: "LINK {{0}} OPEN AT TIME 6",
          assetReferences: [{ assetId: IDS.pu1, isActionTarget: true }],
        })
        .build();
    };

    it("excludes controls referencing inactive assets from the INP", async () => {
      passesEveryCheck();
      const store = setInitialState({
        hydraulicModel: aModelWithControlOnInactiveAsset(),
      });
      renderComponent({ store });

      await triggerRun();

      await waitFor(() => expect(lib.runSimulation).toHaveBeenCalled());
      const inp = (lib.runSimulation as unknown as Mock).mock
        .calls[0][0] as string;
      expect(inp).not.toContain("LINK 6 OPEN AT TIME 6");
    });
  });

  describe("with demand adjustments", () => {
    const DOUBLE: DemandAdjustment = {
      id: "double",
      version: "double-v1",
      label: "Double",
      defaultFactor: 2,
    };

    afterEach(() => {});

    it("runs the adjusted demands and records the adjustment it ran with", async () => {
      const store = setInitialState({ hydraulicModel: aSimulableModel() });
      store.set(demandAdjustmentsDerivedAtom, {
        adjustments: [DOUBLE],
        activeId: DOUBLE.id,
      });
      renderComponent({ store });

      await triggerRun();

      await waitFor(() => expect(lib.runSimulation).toHaveBeenCalled());
      const inp = (lib.runSimulation as unknown as Mock).mock
        .calls[0][0] as string;
      expect(demandLinesOf(inp)).toEqual(["2\t2"]);
      await waitFor(() =>
        expect(
          (store.get(simulationDerivedAtom) as SimulationFinished)
            .demandAdjustmentVersion,
        ).toEqual(DOUBLE.version),
      );
    });
  });

  const demandLinesOf = (inp: string) => {
    const section = inp.split("[DEMANDS]")[1]?.split("\n[")[0] ?? "";
    return section
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith(";"))
      .map((line) => line.split(/\s+/).slice(0, 2).join("\t"));
  };

  describe("stored runs", () => {
    const readerOf = (store: Store) =>
      (store.get(simulationDerivedAtom) as SimulationFinished).epsResultsReader;

    const aRun = (runId: string): SimulationFinished => ({
      status: "success",
      report: "",
      modelVersion: "previous",
      settingsVersion: "previous",
      epsResultsReader: {} as SimulationFinished["epsResultsReader"],
      runLocation: { appId: "app", scenarioKey: MAIN_ID, runId },
    });

    it("deletes the previous run when no branch holds it any more", async () => {
      const previousRun = aRun("previous-run");
      const store = setInitialState({
        hydraulicModel: aSimulableModel(),
        simulation: previousRun,
      });

      renderComponent({ store });
      await triggerRun();
      await waitFor(() =>
        expect(readerOf(store)).not.toBe(previousRun.epsResultsReader),
      );

      expect(deletedRunIds).toContain("previous-run");
    });

    it("keeps Main's run when a scenario showing it runs", async () => {
      const mainRun = aRun("main-run");
      const store = setBranchesState({
        main: { model: aSimulableModel() },
        scenario: { model: aSimulableModel() },
      });
      const branchStates = new Map(store.get(branchStateAtom));
      for (const id of [MAIN_ID, SCENARIO_ID]) {
        branchStates.set(id, {
          ...branchStates.get(id)!,
          simulation: mainRun,
          simulationRuns: new Map([
            [BASE_DEMAND_ADJUSTMENT_ID, storedRunOf(mainRun)!],
          ]),
        });
      }
      store.set(branchStateAtom, branchStates);

      renderComponent({ store });
      await triggerRun();
      await waitFor(() =>
        expect(readerOf(store)).not.toBe(mainRun.epsResultsReader),
      );

      const main = store.get(branchStateAtom).get(MAIN_ID)!;
      expect(main.simulation).toBe(mainRun);
      expect(deletedRunIds).not.toContain("main-run");
    });

    it("keeps the stored run of another adjustment", async () => {
      const otherRun = aRun("other-adjustment-run");
      const store = setInitialState({ hydraulicModel: aSimulableModel() });
      store.set(
        simulationRunsDerivedAtom,
        new Map([["other-adjustment", storedRunOf(otherRun)!]]),
      );

      renderComponent({ store });
      await triggerRun();
      await waitFor(() =>
        expect([...store.get(simulationRunsDerivedAtom).keys()]).toEqual([
          "other-adjustment",
          BASE_DEMAND_ADJUSTMENT_ID,
        ]),
      );

      expect(deletedRunIds).not.toContain("other-adjustment-run");
    });

    it("drops the adjustment's stored run when the new run fails", async () => {
      passesEveryCheck();
      const previousRun = aRun("previous-run");
      const store = setInitialState({
        hydraulicModel: aNonSimulableModel(),
        simulation: previousRun,
      });
      store.set(
        simulationRunsDerivedAtom,
        new Map([[BASE_DEMAND_ADJUSTMENT_ID, storedRunOf(previousRun)!]]),
      );

      renderComponent({ store });
      await triggerRun();
      await waitFor(() =>
        expect(store.get(simulationDerivedAtom).status).toEqual("failure"),
      );

      expect(store.get(simulationRunsDerivedAtom).size).toEqual(0);
      expect(deletedRunIds).toEqual(["previous-run"]);
    });

    it("deletes the new run when its branch was deleted during the run", async () => {
      const mainRun = aRun("main-run");
      const store = setBranchesState({
        main: { model: aSimulableModel() },
        scenario: { model: aSimulableModel() },
      });
      const branchStates = new Map(store.get(branchStateAtom));
      branchStates.set(MAIN_ID, {
        ...branchStates.get(MAIN_ID)!,
        simulation: mainRun,
      });
      store.set(branchStateAtom, branchStates);
      let finishRun = () => {};
      const runGate = new Promise<void>((resolve) => {
        finishRun = resolve;
      });
      (lib.runSimulation as unknown as Mock).mockImplementationOnce(
        async (...args: Parameters<typeof workerRunSimulation>) => {
          await runGate;
          return workerRunSimulation(...args);
        },
      );

      renderComponent({ store });
      await triggerRun();
      await waitFor(() => expect(lib.runSimulation).toHaveBeenCalled());
      store.set(worktreeAtom, {
        ...store.get(worktreeAtom),
        activeBranchId: MAIN_ID,
      });
      const withoutScenario = new Map(store.get(branchStateAtom));
      withoutScenario.delete(SCENARIO_ID);
      store.set(branchStateAtom, withoutScenario);
      finishRun();

      await waitFor(() => expect(deletedRunIds).toHaveLength(1));
      expect(deletedRunIds).not.toContain("main-run");
      expect(store.get(branchStateAtom).has(SCENARIO_ID)).toBe(false);
      expect(store.get(branchStateAtom).get(MAIN_ID)!.simulation).toBe(mainRun);
    });

    it("does not store a run under an adjustment deleted during the run", async () => {
      const maxDay: DemandAdjustment = {
        id: "max-day",
        version: "max-day-v1",
        label: "Max day",
        defaultFactor: 1.5,
      };
      const store = setInitialState({ hydraulicModel: aSimulableModel() });
      store.set(demandAdjustmentsDerivedAtom, {
        adjustments: [maxDay],
        activeId: maxDay.id,
      });
      let finishRun = () => {};
      const runGate = new Promise<void>((resolve) => {
        finishRun = resolve;
      });
      (lib.runSimulation as unknown as Mock).mockImplementationOnce(
        async (...args: Parameters<typeof workerRunSimulation>) => {
          await runGate;
          return workerRunSimulation(...args);
        },
      );

      renderComponent({ store });
      await triggerRun();
      await waitFor(() => expect(lib.runSimulation).toHaveBeenCalled());
      store.set(demandAdjustmentsDerivedAtom, {
        adjustments: [],
        activeId: BASE_DEMAND_ADJUSTMENT_ID,
      });
      finishRun();

      await waitFor(() => expect(readerOf(store)).toBeDefined());
      expect(store.get(simulationRunsDerivedAtom).has(maxDay.id)).toBe(false);
    });

    it("files the run under the branch it ran on when the user switched away", async () => {
      const mainRun = aRun("main-run");
      const store = setBranchesState({
        main: { model: aSimulableModel() },
        scenario: { model: aSimulableModel() },
      });
      const branchStates = new Map(store.get(branchStateAtom));
      branchStates.set(MAIN_ID, {
        ...branchStates.get(MAIN_ID)!,
        simulation: mainRun,
        simulationRuns: new Map([
          [BASE_DEMAND_ADJUSTMENT_ID, storedRunOf(mainRun)!],
        ]),
      });
      store.set(branchStateAtom, branchStates);
      let finishRun = () => {};
      const runGate = new Promise<void>((resolve) => {
        finishRun = resolve;
      });
      (lib.runSimulation as unknown as Mock).mockImplementationOnce(
        async (...args: Parameters<typeof workerRunSimulation>) => {
          await runGate;
          return workerRunSimulation(...args);
        },
      );

      renderComponent({ store });
      await triggerRun();
      await waitFor(() => expect(lib.runSimulation).toHaveBeenCalled());
      store.set(worktreeAtom, {
        ...store.get(worktreeAtom),
        activeBranchId: MAIN_ID,
      });
      finishRun();

      await waitFor(() =>
        expect(
          runLocationOf(store.get(branchStateAtom).get(SCENARIO_ID)!.simulation)
            ?.scenarioKey,
        ).toEqual(SCENARIO_ID),
      );
      const main = store.get(branchStateAtom).get(MAIN_ID)!;
      expect(main.simulation).toBe(mainRun);
      expect(deletedRunIds).not.toContain("main-run");
    });
  });

  const triggerRun = async () => {
    await userEvent.click(
      screen.getByRole("button", { name: "runSimulation" }),
    );
  };

  // Both calls start in the same turn, which is what a double shortcut press
  // does. Clicking the button twice would not: opfsAvailableAtom reads true
  // only until its probe resolves, and under jsdom it resolves to false.
  const triggerRunTwice = async () => {
    await userEvent.click(
      screen.getByRole("button", { name: "runSimulationTwice" }),
    );
  };

  const TestableComponent = () => {
    const runSimulation = useRunSimulation();

    return (
      <>
        <button aria-label="runSimulation" onClick={() => runSimulation()}>
          Run
        </button>
        <button
          aria-label="runSimulationTwice"
          onClick={() => {
            void runSimulation();
            void runSimulation();
          }}
        >
          Run twice
        </button>
      </>
    );
  };

  const renderComponent = ({ store }: { store: Store }) => {
    render(
      <CommandContainer store={store}>
        <TestableComponent />
      </CommandContainer>,
    );
  };

  const wireWebWorker = () => {
    (lib.runSimulation as unknown as Mock).mockImplementation(
      workerRunSimulation,
    );
  };

  // The gate runs before every simulation, so a model that is deliberately
  // broken for the run itself would never reach it.
  const passesEveryCheck = () => {
    blockingChecksOverride = () => Promise.resolve([]);
  };

  const aNonSimulableModel = () => {
    const IDS = { r1: 1 } as const;
    return HydraulicModelBuilder.with()
      .aReservoir(IDS.r1, { head: 100 })
      .build();
  };

  describe("pre-simulation checks", () => {
    beforeEach(() => {
      canValidateModelAttributes = true;
    });

    const aModelWithAnOrphan = () => {
      const IDS = { r1: 1, j1: 2, p1: 3, orphan: 4 } as const;
      return HydraulicModelBuilder.with()
        .aReservoir(IDS.r1, { head: 100 })
        .aJunction(IDS.j1, { elevation: 0 })
        .aJunctionDemand(IDS.j1, [{ baseDemand: 1 }])
        .aPipe(IDS.p1, {
          startNodeId: IDS.r1,
          endNodeId: IDS.j1,
          length: 100,
          diameter: 100,
          roughness: 100,
        })
        .aJunction(IDS.orphan, { elevation: 0 })
        .build();
    };

    // An unconnected junction and a pipe with no roughness, so both the
    // orphan-assets and the model-attributes checks report.
    const aModelFailingTwoChecks = () => {
      const IDS = { r1: 1, j1: 2, p1: 3, orphan: 4 } as const;
      return HydraulicModelBuilder.with()
        .aReservoir(IDS.r1, { head: 100 })
        .aJunction(IDS.j1, { elevation: 0 })
        .aPipe(IDS.p1, {
          startNodeId: IDS.r1,
          endNodeId: IDS.j1,
          length: 100,
          diameter: 100,
          roughness: null,
        })
        .aJunction(IDS.orphan, { elevation: 0 })
        .build();
    };

    it("blocks with the failing rules when a topology check fails", async () => {
      const store = setInitialState({ hydraulicModel: aModelWithAnOrphan() });
      renderComponent({ store });

      await triggerRun();

      await waitFor(() => {
        expect(store.get(dialogAtom)).toMatchObject({
          type: "preSimulationChecks",
          failingRules: ["asset.connected"],
        });
      });
      expect(lib.runSimulation).not.toHaveBeenCalled();
    });

    it("reports every failing check, not just the first", async () => {
      const store = setInitialState({
        hydraulicModel: aModelFailingTwoChecks(),
      });
      renderComponent({ store });

      await triggerRun();

      await waitFor(() => {
        const dialog = store.get(dialogAtom) as {
          type: string;
          failingRules: string[];
        };
        expect(dialog.type).toEqual("preSimulationChecks");
        // Topology problems lead, attribute rules follow.
        expect(dialog.failingRules).toEqual([
          "asset.connected",
          "pipe.roughness.present",
        ]);
      });
    });

    it("blocks even without the validation permission", async () => {
      canValidateModelAttributes = false;
      const store = setInitialState({
        hydraulicModel: aModelWithEmptyRoughness(),
      });
      renderComponent({ store });

      await triggerRun();

      await waitFor(() => {
        expect(store.get(dialogAtom)).toMatchObject({
          type: "preSimulationChecks",
          failingRules: ["pipe.roughness.present"],
        });
      });
      expect(lib.runSimulation).not.toHaveBeenCalled();
    });

    it("runs the simulation when every check passes", async () => {
      const store = setInitialState({ hydraulicModel: aSimulableModel() });
      renderComponent({ store });

      await triggerRun();

      await waitFor(() => {
        expect(lib.runSimulation).toHaveBeenCalled();
      });
    });

    it("does not block on a disconnected tank or reservoir", async () => {
      const IDS = { r1: 1, j1: 2, p1: 3, tank: 4, r2: 5 } as const;
      const hydraulicModel = HydraulicModelBuilder.with()
        .aReservoir(IDS.r1, { head: 100 })
        .aJunction(IDS.j1, { elevation: 0 })
        .aJunctionDemand(IDS.j1, [{ baseDemand: 1 }])
        .aPipe(IDS.p1, {
          startNodeId: IDS.r1,
          endNodeId: IDS.j1,
          length: 100,
          diameter: 100,
          roughness: 100,
        })
        .aTank(IDS.tank, {
          elevation: 10,
          initialLevel: 5,
          diameter: 10,
          minLevel: 0,
          maxLevel: 10,
        })
        .aReservoir(IDS.r2, { head: 100 })
        .build();
      const store = setInitialState({ hydraulicModel });
      renderComponent({ store });

      await triggerRun();

      await waitFor(() => {
        expect(lib.runSimulation).toHaveBeenCalled();
      });
      expect(store.get(dialogAtom)).not.toMatchObject({
        type: "preSimulationChecks",
      });
    });

    it("runs anyway when the user chooses to", async () => {
      const store = setInitialState({ hydraulicModel: aModelWithAnOrphan() });
      renderComponent({ store });
      await triggerRun();
      await waitFor(() => {
        expect(store.get(dialogAtom)).toMatchObject({
          type: "preSimulationChecks",
        });
      });

      await userEvent.click(
        screen.getByRole("button", { name: /run anyway/i }),
      );

      await waitFor(() => {
        expect(lib.runSimulation).toHaveBeenCalled();
      });
    });

    it("opens the failing section directly when only one check failed", async () => {
      const store = setInitialState({ hydraulicModel: aModelWithAnOrphan() });
      renderComponent({ store });
      await triggerRun();
      await waitFor(() => {
        expect(store.get(dialogAtom)).toMatchObject({
          type: "preSimulationChecks",
        });
      });

      await userEvent.click(
        screen.getByRole("button", { name: /review issues/i }),
      );

      await waitFor(() => {
        expect(store.get(selectedReviewCheckAtom)).toEqual(
          CheckType.orphanAssets,
        );
      });
      expect(store.get(splitsAtom).leftOpen).toBe(true);
    });

    it("opens the summary when more than one check failed", async () => {
      const store = setInitialState({
        hydraulicModel: aModelFailingTwoChecks(),
      });
      renderComponent({ store });
      await triggerRun();
      await waitFor(() => {
        expect(store.get(dialogAtom)).toMatchObject({
          type: "preSimulationChecks",
        });
      });

      await userEvent.click(
        screen.getByRole("button", { name: /review issues/i }),
      );

      await waitFor(() => {
        expect(store.get(selectedReviewCheckAtom)).toEqual("summary");
      });
    });

    // The gate is advisory: a check that breaks must not become the reason a
    // model cannot be simulated.
    describe("when a check fails", () => {
      beforeEach(() => {
        blockingChecksOverride = () =>
          Promise.reject(new Error("the worker exploded"));
      });

      it("reports the failure instead of running", async () => {
        const store = setInitialState({ hydraulicModel: aSimulableModel() });
        renderComponent({ store });

        await triggerRun();

        await waitFor(() => {
          expect(store.get(dialogAtom)).toMatchObject({
            type: "preSimulationChecks",
            status: "failed",
          });
        });
        expect(lib.runSimulation).not.toHaveBeenCalled();
      });

      it("still lets the user run anyway", async () => {
        const store = setInitialState({ hydraulicModel: aSimulableModel() });
        renderComponent({ store });
        await triggerRun();
        await waitFor(() => {
          expect(store.get(dialogAtom)).toMatchObject({
            type: "preSimulationChecks",
            status: "failed",
          });
        });

        await userEvent.click(
          screen.getByRole("button", { name: /run anyway/i }),
        );

        await waitFor(() => {
          expect(lib.runSimulation).toHaveBeenCalled();
        });
      });

      it("still lets the user go and review the network", async () => {
        const store = setInitialState({ hydraulicModel: aSimulableModel() });
        renderComponent({ store });
        await triggerRun();
        await waitFor(() => {
          expect(store.get(dialogAtom)).toMatchObject({
            type: "preSimulationChecks",
            status: "failed",
          });
        });

        await userEvent.click(
          screen.getByRole("button", { name: /review issues/i }),
        );

        await waitFor(() => {
          expect(store.get(selectedReviewCheckAtom)).toEqual("summary");
        });
      });
    });

    describe("when the user cancels while the checks run", () => {
      beforeEach(() => {
        // Cancelling terminates the check workers, and a terminated Comlink
        // call never settles — so the abort signal, not a rejection, is what
        // ends the wait.
        blockingChecksOverride = () => new Promise(() => {});
      });

      it("closes the dialog without running", async () => {
        const store = setInitialState({ hydraulicModel: aSimulableModel() });
        renderComponent({ store });
        await triggerRun();
        await waitFor(() => {
          expect(store.get(dialogAtom)).toMatchObject({
            type: "preSimulationChecks",
            status: "running",
          });
        });

        await userEvent.click(screen.getByRole("button", { name: /cancel/i }));

        await waitFor(() => {
          expect(store.get(dialogAtom)).toBeNull();
        });
        expect(lib.runSimulation).not.toHaveBeenCalled();
      });
    });

    // Two runs in flight would spawn a duplicate set of workers, and cancelling
    // the dialog on screen would only abort one of them.
    it("ignores a second run while the checks are still going", async () => {
      let started = 0;
      blockingChecksOverride = () => {
        started += 1;
        return new Promise(() => {});
      };
      const store = setInitialState({ hydraulicModel: aSimulableModel() });
      renderComponent({ store });

      await triggerRunTwice();

      await waitFor(() => {
        expect(store.get(dialogAtom)).toMatchObject({ status: "running" });
      });
      expect(started).toEqual(1);
    });
  });

  describe("while a script is simulating", () => {
    it("does not run", async () => {
      passesEveryCheck();
      const store = setInitialState({ hydraulicModel: aSimulableModel() });
      store.set(isScriptSimulatingAtom, true);
      renderComponent({ store });

      await triggerRun();

      expect(store.get(simulationDerivedAtom).status).toEqual("idle");
      expect(lib.runSimulation).not.toHaveBeenCalled();
    });

    it("does not run when the script started during the checks", async () => {
      let finishChecks: () => void = () => {};
      blockingChecksOverride = () =>
        new Promise((resolve) => (finishChecks = () => resolve([])));
      const store = setInitialState({ hydraulicModel: aSimulableModel() });
      renderComponent({ store });

      await triggerRun();
      await waitFor(() => {
        expect(store.get(dialogAtom)).toMatchObject({ status: "running" });
      });
      store.set(isScriptSimulatingAtom, true);
      finishChecks();

      await waitFor(() => {
        expect(store.get(dialogAtom)).toBeNull();
      });
      expect(store.get(simulationDerivedAtom).status).toEqual("idle");
      expect(lib.runSimulation).not.toHaveBeenCalled();
    });
  });

  const aModelWithEmptyRoughness = () => {
    const IDS = { r1: 1, j1: 2, p1: 3 } as const;
    return HydraulicModelBuilder.with()
      .aReservoir(IDS.r1, { head: 100 })
      .aJunction(IDS.j1, { elevation: 0 })
      .aJunctionDemand(IDS.j1, [{ baseDemand: 1 }])
      .aPipe(IDS.p1, {
        startNodeId: IDS.r1,
        endNodeId: IDS.j1,
        length: 100,
        diameter: 100,
        roughness: null,
      })
      .build();
  };

  const aSimulableModel = () => {
    const IDS = { r1: 1, j1: 2, p1: 3 } as const;
    return HydraulicModelBuilder.with()
      .aReservoir(IDS.r1, { head: 100 })
      .aJunction(IDS.j1, { elevation: 0 })
      .aJunctionDemand(IDS.j1, [{ baseDemand: 1 }])
      .aPipe(IDS.p1, {
        startNodeId: IDS.r1,
        endNodeId: IDS.j1,
        length: 100,
        diameter: 100,
        roughness: 100,
      })
      .build();
  };

  const aSimulableModelWithWarnings = () => {
    const IDS = { r1: 1, j1: 2, p1: 3 } as const;
    return HydraulicModelBuilder.with()
      .aReservoir(IDS.r1, { head: 0 })
      .aJunction(IDS.j1, { elevation: 0 })
      .aJunctionDemand(IDS.j1, [{ baseDemand: 10 }])
      .aPipe(IDS.p1, {
        startNodeId: IDS.r1,
        endNodeId: IDS.j1,
        length: 100,
        diameter: 100,
        roughness: 100,
      })
      .build();
  };
});
