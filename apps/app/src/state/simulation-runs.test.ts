import { initialSimulationState } from "src/state/simulation";
import type { SimulationFinished } from "src/state/simulation";
import {
  type StoredSimulationRun,
  storedRunsNotShown,
  withoutStoredRuns,
} from "./simulation-runs";

const aStoredRun = (runId: string): StoredSimulationRun => ({
  status: "success",
  report: "",
  modelVersion: "model",
  settingsVersion: "settings",
  runLocation: { appId: "app", scenarioKey: "main", runId },
});

const showing = (runId: string): SimulationFinished => ({
  ...aStoredRun(runId),
  epsResultsReader: {} as SimulationFinished["epsResultsReader"],
});

const aBranch = ({
  shown,
  stored = {},
}: {
  shown?: string;
  stored?: Record<string, string>;
}) => ({
  simulation: shown ? showing(shown) : initialSimulationState,
  simulationRuns: new Map(
    Object.entries(stored).map(([adjustmentId, runId]) => [
      adjustmentId,
      aStoredRun(runId),
    ]),
  ),
});

describe("storedRunsNotShown", () => {
  it("lists the stored runs no branch is showing", () => {
    const runIds = storedRunsNotShown([
      aBranch({
        shown: "main-base",
        stored: { base: "main-base", a: "main-a" },
      }),
      aBranch({ shown: "scenario-a", stored: { a: "scenario-a" } }),
    ]).map(({ runId }) => runId);

    expect(runIds).toEqual(["main-a"]);
  });

  it("keeps a run another branch shows, even when it is stored elsewhere", () => {
    const runIds = storedRunsNotShown([
      aBranch({
        shown: "main-base",
        stored: { base: "main-base", a: "main-a" },
      }),
      aBranch({ shown: "main-a", stored: { a: "main-a" } }),
    ]).map(({ runId }) => runId);

    expect(runIds).toEqual([]);
  });

  it("lists a run stored by several branches once", () => {
    const runIds = storedRunsNotShown([
      aBranch({ stored: { a: "main-a" } }),
      aBranch({ stored: { a: "main-a" } }),
    ]).map(({ runId }) => runId);

    expect(runIds).toEqual(["main-a"]);
  });
});

describe("withoutStoredRuns", () => {
  it("drops the runs from every branch and leaves the rest", () => {
    const branches = new Map([
      ["main", aBranch({ stored: { base: "main-base", a: "main-a" } })],
      ["scenario", aBranch({ stored: { a: "main-a" } })],
    ]);

    const remaining = withoutStoredRuns(branches, new Set(["main-a"]));

    expect([...remaining.get("main")!.simulationRuns.keys()]).toEqual(["base"]);
    expect(remaining.get("scenario")!.simulationRuns.size).toEqual(0);
  });

  it("keeps a branch untouched when none of its runs are dropped", () => {
    const untouched = aBranch({ stored: { base: "main-base" } });

    const remaining = withoutStoredRuns(
      new Map([["main", untouched]]),
      new Set(["other"]),
    );

    expect(remaining.get("main")).toBe(untouched);
  });
});
