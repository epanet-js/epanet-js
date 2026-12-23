import type { Getter, Setter } from "jotai";
import { OPFSStorage, opfsUnavailableErrors } from "src/infra/storage";
import { handleError } from "src/infra/errors";
import type {
  SimulationFinished,
  SimulationRunLocation,
} from "src/state/simulation";
import {
  type SimulationHolder,
  type StoredSimulationRun,
  runLocationOf,
} from "src/state/simulation-runs";
import { branchStateAtom } from "src/state/branch-state";
import { forgetLostRunAtom } from "src/state/simulation-step";
import { EPSResultsReader } from "./epanet/eps-results-reader";

export const openStoredRun = async (
  run: StoredSimulationRun,
  onResultsMissingLater: () => void,
): Promise<{ opened: SimulationFinished; isMissing: boolean }> => {
  const { appId, scenarioKey, runId } = run.runLocation;
  const reader = new EPSResultsReader(
    new OPFSStorage(appId, scenarioKey, runId),
  );
  let isOpening = true;
  let isMissing = false;
  reader.onResultsMissing(() => {
    if (isOpening) isMissing = true;
    else onResultsMissingLater();
  });
  await reader.initialize();
  isOpening = false;
  return { opened: { ...run, epsResultsReader: reader }, isMissing };
};

export const deleteUnreferencedRuns = async (
  holders: Iterable<SimulationHolder>,
  candidates: Iterable<SimulationRunLocation | undefined>,
): Promise<void> => {
  const referenced = new Set<string>();
  for (const { simulation, simulationRuns } of holders) {
    const shown = runLocationOf(simulation);
    if (shown) referenced.add(shown.runId);
    for (const run of simulationRuns.values()) {
      referenced.add(run.runLocation.runId);
    }
  }
  const deletions: Promise<void>[] = [];
  for (const location of candidates) {
    if (!location || referenced.has(location.runId)) continue;
    referenced.add(location.runId);
    const { appId, scenarioKey, runId } = location;
    deletions.push(
      new OPFSStorage(appId, scenarioKey, runId).clearRun().catch((error) =>
        handleError(error, {
          as: "Simulation run cleanup failed",
          ignore: ["NotFoundError"],
          warn: opfsUnavailableErrors,
          onUnexpected: "capture",
        }),
      ),
    );
  }
  await Promise.all(deletions);
};

export const forgetLostRun = (
  get: Getter,
  set: Setter,
  location: SimulationRunLocation,
): { wasShown: boolean } => {
  const forgotten = set(forgetLostRunAtom, location.runId);
  void deleteUnreferencedRuns(get(branchStateAtom).values(), [location]);
  return forgotten;
};
