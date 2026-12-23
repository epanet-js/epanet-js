import { deletedRunIds } from "src/__helpers__/run-recording-storage";
import { initialSimulationState } from "src/state/simulation";
import type {
  SimulationFinished,
  SimulationRunLocation,
} from "src/state/simulation";
import {
  type StoredSimulationRun,
  emptySimulationRuns,
} from "src/state/simulation-runs";
import { deleteUnreferencedRuns } from "./stored-runs";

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

const locationOf = (runId: string): SimulationRunLocation => ({
  appId: "app",
  scenarioKey: "main",
  runId,
});

const aStoredRun = (runId: string): StoredSimulationRun => ({
  status: "success",
  report: "",
  modelVersion: "model",
  settingsVersion: "settings",
  runLocation: locationOf(runId),
});

const showing = (runId: string): SimulationFinished => ({
  ...aStoredRun(runId),
  epsResultsReader: {} as SimulationFinished["epsResultsReader"],
});

const aBranch = ({
  shown,
  stored = [],
}: {
  shown?: string;
  stored?: string[];
}) => ({
  simulation: shown ? showing(shown) : initialSimulationState,
  simulationRuns: new Map(stored.map((runId) => [runId, aStoredRun(runId)])),
});

describe("deleteUnreferencedRuns", () => {
  afterEach(() => {
    deletedRunIds.length = 0;
  });

  it("deletes a run no branch shows or stores", async () => {
    await deleteUnreferencedRuns(
      [aBranch({ shown: "kept", stored: ["kept"] })],
      [locationOf("dropped")],
    );

    expect(deletedRunIds).toEqual(["dropped"]);
  });

  it("keeps a run a branch still shows", async () => {
    await deleteUnreferencedRuns(
      [aBranch({ shown: "outdated-fallback" })],
      [locationOf("outdated-fallback")],
    );

    expect(deletedRunIds).toEqual([]);
  });

  it("keeps a run another branch still stores", async () => {
    await deleteUnreferencedRuns(
      [
        { simulation: null, simulationRuns: emptySimulationRuns() },
        aBranch({ stored: ["inherited"] }),
      ],
      [locationOf("inherited")],
    );

    expect(deletedRunIds).toEqual([]);
  });
});
