import { HydraulicModelBuilder } from "@epanet-js/hydraulic-model-testing";
import {
  type Bookmark,
  initializeBookmarks,
  initializeSelectionSets,
} from "src/lib/collections";
import { USelection } from "src/selection";
import { defaultSimulationSettings } from "src/simulation/simulation-settings";
import { defaultProjectSettings } from "@epanet-js/project-settings";
import { defaultMapThemeSymbology } from "src/state/map-themes";
import { toMapThemeSpec } from "../mappers/map-themes/to-rows";

const reinstallSahpool = vi.fn<(appId: string) => Promise<string>>();
const configure =
  vi.fn<(args: { mode: string; sahpoolId: string }) => Promise<string>>();
const sahpoolFailure = vi.fn<() => { name: string; message: string } | null>(
  () => null,
);
vi.mock("@epanet-js/ejsdb", async (importActual) => ({
  ...(await importActual<typeof import("@epanet-js/ejsdb")>()),
  getWorker: () => ({
    reinstallSahpool,
    sahpoolFailure,
    configure,
  }),
}));

const resetAppId = vi.fn(() => "tab-fresh");
vi.mock("src/infra/app-instance", async (importActual) => ({
  ...(await importActual<typeof import("src/infra/app-instance")>()),
  resetAppId: () => resetAppId(),
}));

const holdSessionLock = vi.fn<(appId: string) => Promise<void>>(() =>
  Promise.resolve(),
);
vi.mock("src/infra/session-lock", () => ({
  holdSessionLock: (appId: string) => holdSessionLock(appId),
  isSessionAlive: () => Promise.resolve(false),
}));

const importProject = vi.fn<(input: unknown) => Promise<void>>(() =>
  Promise.resolve(),
);
vi.mock("./import-project", () => ({
  importProject: (input: unknown) => importProject(input),
}));

const addToErrorLog = vi.fn<(crumb: unknown) => void>();
vi.mock("src/infra/error-tracking", async (importActual) => ({
  ...(await importActual<typeof import("src/infra/error-tracking")>()),
  addToErrorLog: (crumb: unknown) => {
    addToErrorLog(crumb);
  },
}));

import { rebuildDbFromMemory } from "./rebuild-from-memory";

const anInput = () => ({
  hydraulicModel: HydraulicModelBuilder.with().aJunction(1).build(),
  projectSettings: defaultProjectSettings,
  simulationSettings: defaultSimulationSettings,
  selectionSetGroups: [],
  selectionSets: initializeSelectionSets(),
  bookmarks: initializeBookmarks(),
  scripts: [],
  mapThemes: [],
  activeMapThemeId: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  importProject.mockResolvedValue(undefined);
  configure.mockResolvedValue("memory");
});

describe("rebuildDbFromMemory", () => {
  it("reinstalls OPFS on a fresh pool and holds its lock", async () => {
    reinstallSahpool.mockResolvedValue("sahpool");

    const mode = await rebuildDbFromMemory(anInput());

    expect(mode).toBe("opfs");
    // The old directory is what failed, so the retry must not reuse it.
    expect(resetAppId).toHaveBeenCalledTimes(1);
    expect(reinstallSahpool).toHaveBeenCalledWith("tab-fresh");
    expect(holdSessionLock).toHaveBeenCalledWith("tab-fresh");
  });

  it("holds the new pool's lock before creating it, so no other tab can take it for a closed one", async () => {
    reinstallSahpool.mockResolvedValue("sahpool");

    await rebuildDbFromMemory(anInput());

    expect(holdSessionLock.mock.invocationCallOrder[0]).toBeLessThan(
      reinstallSahpool.mock.invocationCallOrder[0],
    );
  });

  it("falls back to memory and records why when OPFS cannot be reinstalled", async () => {
    reinstallSahpool.mockResolvedValue("memory");
    sahpoolFailure.mockReturnValue({
      name: "NotAllowedError",
      message: "no access handle",
    });

    const mode = await rebuildDbFromMemory(anInput());

    expect(mode).toBe("memory");
    expect(holdSessionLock).toHaveBeenCalledWith("tab-fresh");
    expect(addToErrorLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "NotAllowedError" }),
      }),
    );
  });

  it("writes the whole model into a fresh db", async () => {
    reinstallSahpool.mockResolvedValue("sahpool");

    await rebuildDbFromMemory(anInput());

    expect(importProject).toHaveBeenCalledWith(
      expect.objectContaining({ newDb: true }),
    );
  });

  it("includes the collections, scripts and map themes, which every other importProject call site omits", async () => {
    reinstallSahpool.mockResolvedValue("sahpool");
    const input = {
      ...anInput(),
      selectionSets: [
        {
          id: "set-1",
          label: "Downtown loop",
          selection: USelection.fromIds([1], []),
          groupId: null,
        },
      ],
      bookmarks: [
        { id: "bookmark-1", label: "North reservoir", bbox: [-1, -2, 3, 4] },
      ] as Bookmark[],
      scripts: [
        {
          id: "script-1",
          name: "Pipe audit",
          source: "console.log(1);",
          apiVersion: 1,
          updatedAt: 0,
        },
      ],
      mapThemes: [
        {
          id: "theme-1",
          name: "Pressure",
          spec: toMapThemeSpec(defaultMapThemeSymbology),
        },
      ],
      activeMapThemeId: "theme-1",
    };

    await rebuildDbFromMemory(input);

    expect(importProject).toHaveBeenCalledWith(
      expect.objectContaining({
        selectionSets: input.selectionSets,
        bookmarks: input.bookmarks,
        scripts: input.scripts,
        mapThemes: input.mapThemes,
        activeMapThemeId: "theme-1",
      }),
    );
  });

  it("reports each phase so the dialog can follow along", async () => {
    reinstallSahpool.mockResolvedValue("sahpool");
    const phases: string[] = [];

    await rebuildDbFromMemory(anInput(), {
      onPhase: (phase) => phases.push(phase),
    });

    expect(phases).toEqual(["storage", "writing", "finalizing"]);
  });

  it("skips OPFS entirely once the caller has given up on it", async () => {
    const mode = await rebuildDbFromMemory(anInput(), {
      skipOpfs: true,
    });

    expect(mode).toBe("memory");
    expect(reinstallSahpool).not.toHaveBeenCalled();
    expect(configure).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "memory" }),
    );
    // Still writes the whole model — skipping OPFS is not skipping the rebuild.
    expect(importProject).toHaveBeenCalledWith(
      expect.objectContaining({ newDb: true }),
    );
  });

  it("propagates a failed write so the caller can go terminal", async () => {
    reinstallSahpool.mockResolvedValue("memory");
    importProject.mockRejectedValue(new Error("import blew up"));

    await expect(rebuildDbFromMemory(anInput())).rejects.toThrow(
      "import blew up",
    );
  });
});
