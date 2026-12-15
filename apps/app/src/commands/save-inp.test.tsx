import { render, screen, waitFor } from "@testing-library/react";
import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import { inpFileInfoAtom } from "src/state/file-system";
import { Store } from "src/state";
import userEvent from "@testing-library/user-event";
import { useSaveInp } from "./save-inp";
import { aFileInfo, setInitialState } from "src/__helpers__/state";
import { CommandContainer } from "./__helpers__/command-container";
import { FileSystemHelpers } from "src/infra/storage";
import { waitForNotLoading } from "src/__helpers__/ui-expects";
import { worktreeAtom } from "src/state/scenarios";
import { stubUserTracking } from "src/__helpers__/user-tracking";
import { branchStateAtom } from "src/state/branch-state";
import { SimulationSettingsBuilder } from "src/__helpers__/simulation-settings-builder";
import { demandAdjustmentsDerivedAtom } from "src/state/derived-branch-state";
import { stubFeatureOff, stubFeatureOn } from "src/__helpers__/feature-flags";

describe("save inp", () => {
  beforeEach(() => {
    vi.spyOn(FileSystemHelpers, "isFileSystemAccessSupported").mockReturnValue(
      true,
    );
    vi.spyOn(FileSystemHelpers, "triggerDownload").mockResolvedValue(undefined);
  });

  it("serializes the model into an inp representation", async () => {
    const IDS = { J1: 1 } as const;
    const { handle, chunks } = buildWritableHandleMock({
      fileName: "my-network.inp",
    });
    vi.spyOn(FileSystemHelpers, "openFileInFileSystem").mockResolvedValue(
      handle,
    );
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .build();
    const store = setInitialState({
      hydraulicModel,
    });

    renderComponent({ store });

    await triggerSave();

    expect(FileSystemHelpers.openFileInFileSystem).toHaveBeenCalledWith(
      "my-network.inp",
      ".INP",
      "text/plain",
      ".inp",
    );
    expect(chunks.join("")).toContain("J1");

    const fileInfo = store.get(inpFileInfoAtom);
    expect(fileInfo).toEqual({
      name: "my-network.inp",
      handle,
      options: { type: "inp" },
      isMadeByApp: true,
      isDemoNetwork: false,
    });

    expect(screen.getByText(/exported as inp/i)).toBeInTheDocument();
  });

  it("reuses previous file handle when available", async () => {
    const { handle: oldHandle } = buildWritableHandleMock({
      fileName: "NAME",
    });
    vi.spyOn(FileSystemHelpers, "openFileInFileSystem").mockResolvedValue(
      buildWritableHandleMock().handle,
    );
    const store = setInitialState({
      fileInfo: aFileInfo({
        name: "NAME",
        handle: oldHandle,
        options: { type: "inp" },
        isMadeByApp: false,
      }),
    });

    renderComponent({ store });

    await triggerSave();
    await waitForNotLoading();

    expect(FileSystemHelpers.openFileInFileSystem).not.toHaveBeenCalled();
    expect(oldHandle.createWritable).toHaveBeenCalled();

    const fileInfo = store.get(inpFileInfoAtom);
    expect(fileInfo).toEqual(
      expect.objectContaining({
        handle: oldHandle,
      }),
    );
  });

  it("forces new handle when saving as", async () => {
    const { handle: oldHandle } = buildWritableHandleMock();
    const { handle: newHandle } = buildWritableHandleMock({
      fileName: "other.inp",
    });
    vi.spyOn(FileSystemHelpers, "openFileInFileSystem").mockResolvedValue(
      newHandle,
    );
    const store = setInitialState({
      fileInfo: aFileInfo({
        name: "NAME",
        handle: oldHandle,
        options: { type: "inp" },
      }),
    });

    renderComponent({ store });

    await triggerSaveAs();

    expect(FileSystemHelpers.openFileInFileSystem).toHaveBeenCalled();
    expect(oldHandle.createWritable).not.toHaveBeenCalled();

    const fileInfo = store.get(inpFileInfoAtom);
    expect(fileInfo).toEqual(
      expect.objectContaining({
        handle: newHandle,
      }),
    );
  });

  it("writes to a temporary OPFS file and triggers a download when native FS is unavailable", async () => {
    const IDS = { J1: 1 } as const;
    vi.spyOn(FileSystemHelpers, "isFileSystemAccessSupported").mockReturnValue(
      false,
    );
    const { handle, chunks } = buildWritableHandleMock({
      fileName: "my-network.inp",
    });
    vi.spyOn(FileSystemHelpers, "openFileInOpfs").mockResolvedValue(handle);
    vi.spyOn(FileSystemHelpers, "openFileInFileSystem");
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .build();
    const store = setInitialState({
      hydraulicModel,
    });

    renderComponent({ store });

    await triggerSave();

    expect(FileSystemHelpers.openFileInOpfs).toHaveBeenCalledWith(
      "my-network.inp",
    );
    expect(FileSystemHelpers.openFileInFileSystem).not.toHaveBeenCalled();
    expect(chunks.join("")).toContain("J1");
    expect(FileSystemHelpers.triggerDownload).toHaveBeenCalledWith(
      "my-network.inp",
      handle,
    );
    expect(store.get(inpFileInfoAtom)).toBeNull();
    expect(screen.getByText(/exported as inp/i)).toBeInTheDocument();
  });

  it("tracks how many scenarios the exported project has", async () => {
    const userTracking = stubUserTracking();
    const { handle } = buildWritableHandleMock();
    vi.spyOn(FileSystemHelpers, "openFileInFileSystem").mockResolvedValue(
      handle,
    );
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
    });
    const worktree = store.get(worktreeAtom);
    store.set(worktreeAtom, {
      ...worktree,
      branches: new Map(worktree.branches).set("scenario-1", {
        id: "scenario-1",
        name: "Scenario #1",
        parentId: worktree.mainId,
        status: "open",
      }),
      scenarios: ["scenario-1"],
      highestScenarioNumber: 1,
    });

    renderComponent({ store });
    await triggerSave();

    expect(userTracking.capture).toHaveBeenCalledWith(
      expect.objectContaining({ name: "inp.exported", scenariosCount: 1 }),
    );
  });

  it("exports the active scenario", async () => {
    const { handle, chunks } = buildWritableHandleMock();
    vi.spyOn(FileSystemHelpers, "openFileInFileSystem").mockResolvedValue(
      handle,
    );
    const store = setInitialStateWithActiveScenario();

    renderComponent({ store });
    await triggerSave();

    const inp = chunks.join("");
    expect(inp).toContain("SCENARIO_PIPE");
    expect(inp).not.toContain("MAIN_PIPE");
    expect(inp).toContain("Demand Multiplier\t2");
    expect(FileSystemHelpers.openFileInFileSystem).toHaveBeenCalledWith(
      "my-network - Scenario #1.inp",
      ".INP",
      "text/plain",
      ".inp",
    );
    expect(store.get(inpFileInfoAtom)).toBeNull();
  });

  it("writes the adjusted demands with a multiplier of 1 when demand scaling is on", async () => {
    stubFeatureOn("FLAG_DEMAND_SCALING");
    onTestFinished(() => stubFeatureOff("FLAG_DEMAND_SCALING"));
    const IDS = { J1: 1 } as const;
    const { handle, chunks } = buildWritableHandleMock({
      fileName: "my-network.inp",
    });
    vi.spyOn(FileSystemHelpers, "openFileInFileSystem").mockResolvedValue(
      handle,
    );
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with()
        .aJunction(IDS.J1)
        .aJunctionDemand(IDS.J1, [{ baseDemand: 3 }])
        .build(),
      simulationSettings: SimulationSettingsBuilder.with()
        .globalDemandMultiplier(5)
        .build(),
    });
    store.set(demandAdjustmentsDerivedAtom, {
      adjustments: [
        { id: "double", version: "v1", label: "Double", defaultFactor: 2 },
      ],
      activeId: "double",
    });

    renderComponent({ store });
    await triggerSave();

    const inp = chunks.join("");
    expect(inp).toContain("Demand Multiplier\t1");
    expect(inp).toMatch(/\[DEMANDS\][\s\S]*J1\s+6\b/);
  });

  it("displays an error when not saved", async () => {
    const IDS = { J1: 1 } as const;
    vi.spyOn(FileSystemHelpers, "openFileInFileSystem").mockRejectedValue(
      new Error("Something went wrong"),
    );
    const hydraulicModel = HydraulicModelBuilder.with()
      .aJunction(IDS.J1)
      .build();
    const store = setInitialState({
      hydraulicModel,
    });

    renderComponent({ store });
    await triggerSave();

    expect(screen.getByText(/canceled exporting inp/i)).toBeInTheDocument();
  });

  const setInitialStateWithActiveScenario = () => {
    const store = setInitialState({
      hydraulicModel: HydraulicModelBuilder.with()
        .aPipe(1, { label: "MAIN_PIPE" })
        .build(),
      simulationSettings: SimulationSettingsBuilder.with()
        .globalDemandMultiplier(1)
        .build(),
    });
    const worktree = store.get(worktreeAtom);
    const mainState = store.get(branchStateAtom).get(worktree.mainId)!;
    store.set(
      branchStateAtom,
      new Map(store.get(branchStateAtom)).set("scenario-1", {
        ...mainState,
        hydraulicModel: HydraulicModelBuilder.with()
          .aPipe(1, { label: "SCENARIO_PIPE" })
          .build(),
        simulationSettings: SimulationSettingsBuilder.with()
          .globalDemandMultiplier(2)
          .build(),
      }),
    );
    store.set(worktreeAtom, {
      ...worktree,
      branches: new Map(worktree.branches).set("scenario-1", {
        id: "scenario-1",
        name: "Scenario #1",
        parentId: worktree.mainId,
        status: "open",
      }),
      scenarios: ["scenario-1"],
      highestScenarioNumber: 1,
      activeBranchId: "scenario-1",
    });
    return store;
  };

  const buildWritableHandleMock = ({
    fileName = "mock.inp",
  }: { fileName?: string } = {}) => {
    const chunks: string[] = [];
    const handle = {
      name: fileName,
      kind: "file",
      createWritable: vi.fn(() =>
        Promise.resolve({
          write: vi.fn((chunk: string) => {
            chunks.push(chunk);
            return Promise.resolve();
          }),
          close: vi.fn(() => Promise.resolve()),
          abort: vi.fn(() => Promise.resolve()),
        } as unknown as FileSystemWritableFileStream),
      ),
    } as unknown as FileSystemFileHandle;
    return { handle, chunks };
  };

  const triggerSave = async () => {
    await userEvent.click(screen.getByRole("button", { name: "saveInp" }));
    await waitFor(() => {
      expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
    });
  };

  const triggerSaveAs = async () => {
    await userEvent.click(screen.getByRole("button", { name: "saveAs" }));
    await waitFor(() => {
      expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
    });
  };

  const TestableComponent = () => {
    const saveInp = useSaveInp();

    return (
      <>
        <button
          aria-label="saveInp"
          onClick={() => saveInp({ source: "test" })}
        >
          Save inp
        </button>
        <button
          aria-label="saveAs"
          onClick={() => saveInp({ source: "test", isSaveAs: true })}
        >
          Save as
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
});
